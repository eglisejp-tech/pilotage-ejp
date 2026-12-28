-- Calculs étendus (étape 4 bis, lot L1, X9 ; docs/decisions.md, T81 ; docs/conception/
-- vague-1-decisions.md, sections 2 et 5). Lecture seulement : aucune table, aucune écriture.
--
-- 1. private.comptages_eglise_calcul() : les comptages d'événements de toute l'église (K10a à
--    K10c) pour le calcul de Coordination qui les lit. Sans ligne, et sans erreur, pour les
--    lecteurs qui n'y ont pas droit (K11) : une vue lue par tous les ministères l'appelle.
-- 2. public.v_calcul lit aussi la différence, la somme, l'évolution, la somme des dimanches d'un
--    mois, le décalage en mois, la fin de mois et les comptages d'événements.

-- 1. Comptages de l'église pour un calcul
--
-- Security definer : le compte de Coordination ne lit pas les événements des autres ministères
-- sous la RLS, seulement leurs totaux. Mêmes lecteurs que private.evenements_eglise_mois().
create function private.comptages_eglise_calcul()
returns table (mois date, comptage text, nombre integer, depuis date)
language sql stable security definer set search_path = '' as $$
  with droit as (
    select 1
     where coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
       and (private.lit_tout()
            or exists (select 1 from public.ministere k
                        where k.code = 'coordination' and k.id = private.mon_ministere()))
  )
  select c.mois, n.comptage, n.nombre,
         (select date_trunc('month', min(x.saisi_le) at time zone 'Europe/Paris')::date from public.evenement_etat x)
    from droit
   cross join private.comptages_evenements_mois(null) as c
   cross join lateral (values ('prevus', c.prevus), ('realises', c.realises), ('annules', c.annules),
                              ('reportes', c.reportes), ('en_attente', c.en_attente),
                              ('sans_etat_final', c.passes_sans_etat_final)) as n(comptage, nombre)
$$;

revoke all on function private.comptages_eglise_calcul() from public, anon, authenticated, service_role;
grant execute on function private.comptages_eglise_calcul() to authenticated;

-- 2. v_calcul, réécrite depuis 20261009100000_indicateurs_vague_1.sql : mêmes colonnes d'abord,
-- même ordre, mêmes types ; cinq colonnes nouvelles à la fin.
--
-- Valeur d'un terme, pour une période du calcul, au mois visé (la période moins le décalage) :
-- - « période » : la saisie de la période ; une source « à ce jour » est prise en vigueur à la fin
--   de la période (« fin_de_mois » se lit de la même façon) ;
-- - « somme_dimanches_du_mois » : la somme des dimanches du mois, seulement s'ils sont tous
--   saisis ; sinon le terme manque, et le premier dimanche manquant est nommé ;
-- - comptage : les événements de l'église, 0 pour un mois sans événement. Coordination seulement :
--   le calcul d'un autre ministère qui compterait des événements n'a aucune ligne.
--
-- Résultat (haut et bas portent les deux nombres du calcul) :
-- - taux, moyenne : inchangés (Σ haut ÷ Σ bas, bas_nul, haut_depasse_bas) ;
-- - différence : haut (Σ des « plus ») moins bas (Σ des « moins »), signée ; deux heures donnent un
--   écart en minutes (en_minutes, private.retard_minutes, comme la ponctualité des cultes) ;
-- - somme : haut, sans bas ;
-- - évolution : haut (la période) moins bas (la période précédente), et ecart_pct, null si la
--   précédente vaut 0 ; précédente non saisie : « Non calculé » (precedent_non_saisi).
--
-- Sur l'année : taux et moyenne, Σ ÷ Σ ; différence et somme, la somme des périodes complètes ; un
-- écart d'heures, sa moyenne par période (une somme de minutes signées n'a pas de sens) ;
-- évolution du mois, l'écart avec la première période de l'année qui a une valeur (annee_depart,
-- annee_ecart_pct ; annee_haut et annee_bas : l'arrivée et le départ), sans complétude. Une
-- évolution du dimanche se compare au dimanche précédent seulement.
create or replace view public.v_calcul with (security_invoker = true) as
with p as (select * from private.mesures_periode()),
repere as (
  select private.aujourdhui() as jour, private.mon_ministere() as moi, private.lit_tout() as lit_tout,
         make_date(extract(year from private.aujourdhui())::integer, 1, 1) as janvier
),
calculs as (
  select i.id, i.ministere_id, i.calcul, i.nature, i.retire_le, i.part,
         m.cree_le as ministere_cree_le, m.desactive_le as ministere_desactive_le,
         coalesce(private.derniere_periode_finie(i.nature), r.jour) as fin,
         private.periode_de(i.nature, r.janvier) as debut,
         case i.nature when 'mois' then interval '1 month' else interval '7 days' end as pas,
         i.calcul = 'difference'
           and not exists (select 1 from public.indicateur_terme t
                             left join public.indicateur s on s.id = t.source_id
                            where t.calcul_id = i.id and s.unite is distinct from 'heure') as en_minutes,
         coalesce(r.lit_tout or i.ministere_id = r.moi, false) as voit
    from public.indicateur i
    join public.ministere m on m.id = i.ministere_id
   cross join repere r
   where i.calcul is not null
     and coalesce(i.retrait_motif, '') not in ('confidentialite', 'refuse')
     -- Un calcul à valider, ou dont une source est à valider, refusée ou retirée pour
     -- confidentialité, n'a aucune ligne : ses valeurs restent hors de tout total et de tout calcul
     -- (T30), et rien d'un retiré pour confidentialité ne se lit (Q11), pour tous les lecteurs.
     -- Les triggers refusent déjà une source sensible ou d'une autre fiche : la vue l'écarte aussi.
     and i.etat <> 'en_attente'
     and not exists (select 1 from public.indicateur_terme t
                       join public.indicateur s on s.id = t.source_id
                      where t.calcul_id = i.id
                        and (s.etat = 'en_attente' or s.retrait_motif in ('refuse', 'confidentialite')
                             or s.sensible or s.ministere_id is distinct from i.ministere_id))
     and (m.code is not distinct from 'coordination'
          or not exists (select 1 from public.indicateur_terme t
                          where t.calcul_id = i.id and t.comptage is not null))
),
k as (
  select e.mois, e.comptage, e.nombre, e.depuis
    from private.comptages_eglise_calcul() as e
   where exists (select 1 from public.indicateur_terme t join calculs c on c.id = t.calcul_id
                  where t.comptage is not null)
),
termes as (
  select c.id as calcul_id, t.ordre, t.role, t.source_id, t.comptage, t.agregat, t.decalage,
         s.nature as source_nature,
         -- Départ du terme : la période de l'ajout de sa source, reculée jusqu'à la plus ancienne
         -- période de l'année qu'elle a rattrapée, puis avancée de son décalage. Une somme de
         -- dimanches part du premier mois dont tous les dimanches sont attendus ; un comptage, du
         -- mois du premier événement enregistré.
         greatest(c.debut,
           (case
              when t.source_id is null then coalesce((select min(k.depuis) from k), c.debut)
              when t.agregat = 'somme_dimanches_du_mois' then
                (date_trunc('month', o.origine::timestamp)
                 + case when extract(day from o.origine) > 7 then interval '1 month' else interval '0' end)::date
              else private.periode_de(c.nature, o.origine)
            end::timestamp + make_interval(months => t.decalage))::date) as depart
    from calculs c
    join public.indicateur_terme t on t.calcul_id = c.id
    left join public.indicateur s on s.id = t.source_id
    left join lateral (
      select least(
               private.periode_de(s.nature, (s.cree_le at time zone 'Europe/Paris')::date),
               (select min(x.periode) from p as x
                 where x.indicateur_id = s.id and x.ministere_id = c.ministere_id
                   and (s.nature = c.nature or t.agregat <> 'periode')
                   and x.periode >= (c.debut::timestamp - make_interval(months => t.decalage))::date
                   and x.periode <= private.fin_periode(c.nature, c.fin))) as origine
    ) as o on true
),
periodes as (
  -- Une évolution lit aussi la période qui précède la dernière.
  select c.id as calcul_id, q.periode::date as periode
    from calculs c
   cross join lateral generate_series(
                least(c.debut::timestamp,
                      c.fin::timestamp - case when c.calcul = 'evolution' then c.pas else interval '0' end),
                c.fin::timestamp, c.pas) as q(periode)
   where c.nature <> 'a_ce_jour'
  union all
  select c.id, c.fin from calculs c where c.nature = 'a_ce_jour'
),
visees as (
  select q.calcul_id, q.periode, t.ordre, t.role, t.source_id, t.comptage, t.agregat, t.source_nature,
         c.ministere_id, c.nature,
         (q.periode::timestamp - make_interval(months => t.decalage))::date as visee
    from periodes q
    join calculs c on c.id = q.calcul_id
    join termes t on t.calcul_id = q.calcul_id
),
valeurs as (
  select v.calcul_id, v.periode, v.ordre, v.role, v.source_id,
         case
           when v.comptage is not null then coalesce((select k.nombre from k where k.mois = v.visee and k.comptage = v.comptage), 0)
           when v.agregat = 'somme_dimanches_du_mois' then d.valeur
           else u.valeur
         end::bigint as valeur,
         coalesce(d.manquant, v.visee) as manquant
    from visees v
    left join lateral (
      select x.valeur
        from p as x
       where v.agregat <> 'somme_dimanches_du_mois'
         and x.indicateur_id = v.source_id and x.ministere_id = v.ministere_id
         and case when v.source_nature = 'a_ce_jour' then x.periode <= private.fin_periode(v.nature, v.visee)
                  else x.periode = v.visee end
       order by x.periode desc
       limit 1
    ) as u on true
    left join lateral (
      select case when count(*) = count(x.valeur) then sum(x.valeur) end as valeur,
             min(j.dimanche::date) filter (where x.valeur is null) as manquant
        from generate_series(private.periode_de('dimanche', v.visee)::timestamp,
                             private.fin_periode('mois', v.visee)::timestamp, interval '7 days') as j(dimanche)
        left join p as x on x.indicateur_id = v.source_id and x.ministere_id = v.ministere_id
                        and x.periode = j.dimanche::date
       where v.agregat = 'somme_dimanches_du_mois'
    ) as d on true
),
sommes as (
  select v.calcul_id, v.periode,
         bool_and(v.valeur is not null) as complete,
         (sum(v.valeur) filter (where v.role in ('haut', 'plus', 'terme')))::bigint as haut,
         (sum(v.valeur) filter (where v.role in ('bas', 'moins')))::bigint as bas,
         (array_agg(v.source_id order by v.ordre) filter (where v.valeur is null))[1] as manque,
         (array_agg(v.manquant order by v.ordre) filter (where v.valeur is null))[1] as manquant
    from valeurs v
   group by v.calcul_id, v.periode
),
par_periode as (
  select s.*,
         case when not s.complete then null
              when c.en_minutes then private.retard_minutes(s.bas::smallint, s.haut::smallint)::bigint
              when c.calcul = 'difference' then s.haut - s.bas
              when c.calcul in ('somme', 'evolution') then s.haut
         end as nombre
    from sommes s
    join calculs c on c.id = s.calcul_id
),
annee as (
  select c.id as calcul_id,
         sum(pp.haut) filter (where pp.complete) as haut,
         sum(pp.bas) filter (where pp.complete) as bas,
         sum(pp.nombre) as total,
         avg(pp.nombre) as moyenne,
         min(pp.periode) filter (where pp.complete) as premiere,
         count(*) filter (where pp.complete)::integer as nb_periodes,
         count(*)::integer as nb_attendues
    from calculs c
    join par_periode pp on pp.calcul_id = c.id
   where c.nature <> 'a_ce_jour'
     and pp.periode >= c.debut
     and pp.periode >= (select max(t.depart) from termes t where t.calcul_id = c.id)
     and pp.periode <= c.fin
     and private.actif_le(c.ministere_cree_le, c.ministere_desactive_le, private.fin_periode(c.nature, pp.periode))
     and (c.retire_le is null or (c.retire_le at time zone 'Europe/Paris')::date > pp.periode)
   group by c.id
),
-- Une ligne par calcul : la dernière période, la précédente et le départ de l'année (évolution).
lignes as (
  select c.*, pp.complete is true as complete, pp.haut,
         case when c.calcul = 'evolution' then pr.nombre else pp.bas end as bas,
         pp.nombre, pp.manque, pp.manquant,
         pr.complete is true as precedente, pr.manque as precedente_manque,
         coalesce(pr.manquant, (c.fin::timestamp - c.pas)::date) as precedente_manquant,
         a.haut as a_haut, a.bas as a_bas, a.total, a.moyenne, a.nb_periodes, a.nb_attendues,
         case when pp.complete and a.premiere < c.fin then a.premiere end as premiere,
         case when pp.complete and a.premiere < c.fin then de.nombre end as depart_valeur
    from calculs c
    left join par_periode pp on pp.calcul_id = c.id and pp.periode = c.fin
    left join par_periode pr on c.calcul = 'evolution' and pr.calcul_id = c.id
                            and pr.periode = (c.fin::timestamp - c.pas)::date
    left join annee a on a.calcul_id = c.id
    left join par_periode de on c.calcul = 'evolution' and c.nature = 'mois' and de.calcul_id = c.id
                            and de.periode = a.premiere
)
select l.id as indicateur_id, l.ministere_id, l.calcul, l.fin as periode,
       case when l.voit then l.haut end as haut,
       case when l.voit then l.bas end as bas,
       case when l.voit and l.complete then
         case
           when l.calcul in ('difference', 'somme') then l.nombre::numeric
           when l.calcul = 'evolution' then case when l.precedente then (l.nombre - l.bas)::numeric end
           when l.bas > 0 and not (l.part and l.haut > l.bas) then
             case l.calcul when 'taux' then round(100.0 * l.haut / l.bas) else l.haut::numeric / l.bas end
         end
       end as resultat,
       case when l.voit and not l.en_minutes then
         case when l.calcul = 'evolution' then case when l.depart_valeur is not null then l.nombre end
              else l.a_haut::bigint end
       end as annee_haut,
       case when l.voit and not l.en_minutes then
         case when l.calcul = 'evolution' then l.depart_valeur else l.a_bas::bigint end
       end as annee_bas,
       case when l.voit then
         case
           when l.en_minutes then l.moyenne
           when l.calcul in ('difference', 'somme') then l.total::numeric
           when l.calcul = 'evolution' then (l.nombre - l.depart_valeur)::numeric
           when l.a_bas > 0 and not (l.part and l.a_haut > l.a_bas) then
             case l.calcul when 'taux' then round(100.0 * l.a_haut / l.a_bas) else l.a_haut::numeric / l.a_bas end
         end
       end as annee_resultat,
       case when l.voit and l.nature <> 'a_ce_jour' and l.calcul <> 'evolution' then coalesce(l.nb_periodes, 0) end
         as annee_nb_periodes,
       case when l.voit and l.nature <> 'a_ce_jour' and l.calcul <> 'evolution' then coalesce(l.nb_attendues, 0) end
         as annee_nb_attendues,
       case
         when not l.voit then null
         when not l.complete then 'source_non_saisie'
         when l.calcul = 'evolution' and not l.precedente then 'precedent_non_saisi'
         when l.calcul in ('taux', 'moyenne') and l.bas = 0 then 'bas_nul'
         when l.part and l.haut > l.bas then 'haut_depasse_bas'
       end as non_calcule_raison,
       case when l.voit then
         case when not l.complete then l.manque
              when l.calcul = 'evolution' and not l.precedente then l.precedente_manque end
       end as non_calcule_source_id,
       -- Évolution : écart en pour cent, arrondi à l'entier ; null si la période précédente vaut 0.
       case when l.voit and l.calcul = 'evolution' and l.complete and l.precedente and l.bas > 0
            then round(100.0 * (l.nombre - l.bas) / l.bas) end as ecart_pct,
       case when l.voit and l.depart_valeur is not null then l.premiere end as annee_depart,
       case when l.voit and l.depart_valeur > 0
            then round(100.0 * (l.nombre - l.depart_valeur) / l.depart_valeur) end as annee_ecart_pct,
       l.en_minutes,
       -- La saisie qui manque : le premier dimanche manquant d'une somme de dimanches, sinon la
       -- période visée par le terme (le mois décalé, ou la période précédente).
       case when l.voit then
         case when not l.complete then l.manquant
              when l.calcul = 'evolution' and not l.precedente then l.precedente_manquant end
       end as non_calcule_periode
  from lignes l;

revoke all on public.v_calcul from anon, authenticated, service_role;
grant select on public.v_calcul to authenticated;

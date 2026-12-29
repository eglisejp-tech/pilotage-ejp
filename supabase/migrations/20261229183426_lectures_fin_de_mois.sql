-- Fin de mois, série de l'église et sessions lues (étape 4 bis, lot L4, X12 à X14 ;
-- docs/decisions.md, T82 ; docs/conception/lot-l4-fin-de-mois.md). Lecture seulement : aucune
-- table, aucune écriture, aucune fonction nouvelle.
--
-- 1. public.v_stock_mois : valeur en vigueur à la fin de chaque mois d'un « à ce jour ».
-- 2. public.v_serie_eglise : total de l'église d'un commun « à ce jour », avec sa complétude.
-- 3. public.v_indicateur_suivi : quatre colonnes à la fin, les sessions lues dans les dimanches.
--
-- Dates à l'heure de Paris : private.derniere_periode_finie('mois') donne le dernier mois fini, et
-- mesure.date_ref porte déjà le jour de Paris d'un « à ce jour ».

-- 1. Valeur en fin de mois (X12)
--
-- Les 12 derniers mois finis, du plus ancien (rang 1) au plus récent. valeur : la dernière saisie
-- faite au plus tard le dernier jour du mois, comme l'agrégat « fin_de_mois » de v_calcul ; un mois
-- sans relevé reprend donc le précédent (un « à ce jour » se date du jour de sa saisie, un mois
-- oublié ne se rattrape pas). releve_le : le jour de cette saisie. complete : faux (cercle vide)
-- pour un relevé de plus de 30 jours à la fin du mois. Trou (null) avant la première saisie, et dès
-- que le ministère est désactivé ou l'indicateur retiré le dernier jour du mois.
--
-- Lignes : les « à ce jour » de la fiche, et les communs « à ce jour » pour chaque ministère.
-- Écartés : un calcul, un sensible, un ajout à valider (T30), un refusé, un retiré pour
-- confidentialité (Q11). Lecteurs : le ministère pour sa fiche, le berger, le conseil et EJP Tech ;
-- aucune ligne pour l'administration ni pour un autre ministère, communs compris.
create view public.v_stock_mois with (security_invoker = true) as
with p as materialized (select * from private.mesures_periode()),
repere as materialized (
  select private.derniere_periode_finie('mois') as dernier, private.mon_ministere() as moi,
         private.lit_tout() as lit_tout
),
mois as materialized (
  select x.periode, private.fin_periode('mois', x.periode) as fin, x.rang
    from (select (r.dernier::timestamp - make_interval(months => 12 - g.n))::date as periode, g.n as rang
            from repere r cross join generate_series(1, 12) as g(n)) as x
)
select i.id as indicateur_id, m.id as ministere_id, s.periode, s.rang::smallint as rang,
       v.valeur, v.periode as releve_le,
       coalesce(v.periode >= s.fin - 30, false) as complete
  from public.indicateur i
  join public.ministere m on m.id = i.ministere_id or i.ministere_id is null
 cross join repere r
 cross join mois s
  left join lateral (
    select x.valeur, x.periode
      from p as x
     where x.indicateur_id = i.id and x.ministere_id = m.id and x.periode <= s.fin
       and private.actif_le(m.cree_le, m.desactive_le, s.fin)
       and (i.retire_le is null or (i.retire_le at time zone 'Europe/Paris')::date > s.fin)
     order by x.periode desc
     limit 1
  ) as v on true
 where i.nature = 'a_ce_jour'
   and i.calcul is null
   and not i.sensible
   and i.etat <> 'en_attente'
   and coalesce(i.retrait_motif, '') not in ('confidentialite', 'refuse')
   and coalesce(r.lit_tout or m.id = r.moi, false);

-- 2. Série de l'église (X13)
--
-- Règle 3 à la fin de chaque mois : la somme des valeurs en vigueur des ministères actifs ce
-- jour-là (règle 13 : un ministère désactivé depuis reste dans les mois où il était actif), avec sa
-- complétude. total : null si aucun n'a saisi, jamais 0. Communs « à ce jour » seulement : un
-- chiffre du dimanche se lit dans v_total_dimanche. Des totaux, jamais un nom de ministère ; mêmes
-- lecteurs que la vue de l'église.
create view public.v_serie_eglise with (security_invoker = true) as
with p as materialized (select * from private.mesures_periode()),
mois as materialized (
  select x.periode, private.fin_periode('mois', x.periode) as fin, x.rang
    from (select (private.derniere_periode_finie('mois')::timestamp - make_interval(months => 12 - g.n))::date as periode,
                 g.n as rang
            from generate_series(1, 12) as g(n)) as x
)
select i.id as indicateur_id, i.code, s.periode, s.rang::smallint as rang,
       sum(v.valeur) as total,
       count(v.valeur)::integer as nb_saisis,
       count(m.id)::integer as nb_attendus
  from public.indicateur i
 cross join mois s
  left join public.ministere m on private.actif_le(m.cree_le, m.desactive_le, s.fin)
  left join lateral (
    select x.valeur
      from p as x
     where x.indicateur_id = i.id and x.ministere_id = m.id and x.periode <= s.fin
     order by x.periode desc
     limit 1
  ) as v on true
 where i.ministere_id is null
   and i.code is not null
   and i.nature = 'a_ce_jour'
   and i.calcul is null
   and not i.sensible
 group by i.id, i.code, s.periode, s.rang;

-- 3. Sessions lues dans les dimanches (X14, K54b)
--
-- v_indicateur_suivi, version de 20261009120000_lot_i_correctifs.sql : mêmes colonnes, même ordre,
-- mêmes types ; quatre colonnes nouvelles à la fin, null sans le drapeau libelle_sessions et pour
-- un lecteur qui ne lit pas les valeurs (l'administration) :
-- - sessions_mois : dimanches du dernier mois fini dont la valeur dépasse 0 ;
-- - sessions_mois_saisis, sessions_mois_attendus : ses dimanches saisis, sur ceux où le ministère
--   était actif et l'indicateur suivi, comme somme_nb_attendues (un dimanche non saisi n'est ni une session ni son absence) ;
-- - sessions_mois_en_cours : sessions du mois en cours, null tant qu'aucun dimanche n'est saisi.
create or replace view public.v_indicateur_suivi with (security_invoker = true) as
with p as (select * from private.mesures_periode()),
repere as (
  select private.aujourdhui() as jour, private.mois_courant() as mois,
         make_date(extract(year from private.aujourdhui())::integer, 1, 1) as janvier,
         private.derniere_periode_finie('mois') as mois_fini,
         private.mon_ministere() as moi, private.lit_tout() as lit_tout
)
select i.id as indicateur_id, i.ministere_id, i.libelle, i.definition, i.nature, i.unite, i.sensible,
       i.etat, i.origine, i.calcul,
       d.periode as derniere_periode,
       d.valeur as derniere_valeur,
       coalesce(d.moins_de_3, false) as derniere_moins_de_3,
       d.saisi_le as derniere_saisie_le,
       c.valeur as mois_en_cours_valeur,
       coalesce(c.moins_de_3, false) as mois_en_cours_moins_de_3,
       s.somme as somme_annee,
       false as somme_moins_de_3,
       s.depart as somme_depuis,
       s.nb_saisies as somme_nb_saisies,
       s.nb_attendues as somme_nb_attendues,
       coalesce(i.nature = 'a_ce_jour' and d.periode < r.jour - 30, false) as plus_de_30_jours,
       e.etat_valeur,
       case when i.etat = 'en_attente' then r.jour - (i.cree_le at time zone 'Europe/Paris')::date end as attente_jours,
       i.retire_le,
       z.sessions_mois,
       z.sessions_mois_saisis,
       z.sessions_mois_attendus,
       z.sessions_mois_en_cours
  from public.indicateur i
 cross join repere r
  left join public.ministere m on m.id = i.ministere_id
  left join lateral (
    select x.periode, x.valeur, x.moins_de_3, x.saisi_le
      from p as x
     where x.indicateur_id = i.id and x.ministere_id = i.ministere_id
       and (i.nature <> 'mois' or x.periode < r.mois)
     order by x.periode desc
     limit 1
  ) as d on true
  left join lateral (
    select x.valeur, x.moins_de_3
      from p as x
     where i.nature = 'mois' and x.indicateur_id = i.id and x.ministere_id = i.ministere_id
       and x.periode = r.mois
  ) as c on true
  left join lateral (
    select b.depart, t.somme, t.nb_saisies,
           (select count(*)::integer
              from generate_series(b.depart::timestamp, b.fin::timestamp,
                                   case i.nature when 'mois' then interval '1 month' else interval '7 days' end) as q(periode)
             where private.actif_le(m.cree_le, m.desactive_le, private.fin_periode(i.nature, q.periode::date))
               and (i.retire_le is null or (i.retire_le at time zone 'Europe/Paris')::date > q.periode::date)
           ) as nb_attendues
      from (
        select a.fin,
               greatest(a.debut, least(a.creation, coalesce(
                 (select min(x.periode) from p as x
                   where x.indicateur_id = i.id and x.ministere_id = i.ministere_id
                     and x.periode between a.debut and a.fin),
                 a.creation))) as depart
          from (select private.periode_de(i.nature, r.janvier) as debut,
                       private.derniere_periode_finie(i.nature) as fin,
                       private.periode_de(i.nature, (i.cree_le at time zone 'Europe/Paris')::date) as creation
               ) as a
      ) as b
     cross join lateral (
       select sum(x.valeur) as somme, count(*)::integer as nb_saisies
         from p as x
        where x.indicateur_id = i.id and x.ministere_id = i.ministere_id
          and x.periode between b.depart and b.fin
     ) as t
     where i.ministere_id is not null and i.calcul is null and i.nature in ('dimanche', 'mois')
       and not i.sans_somme and i.etat <> 'en_attente'
  ) as s on true
  left join lateral (
    select case
             when not exists (select 1 from p as x where x.indicateur_id = i.id and x.ministere_id = i.ministere_id)
               then 'jamais_saisi'
             when i.nature = 'a_ce_jour' then 'saisi'
             when f.fin < private.periode_de(i.nature, (i.cree_le at time zone 'Europe/Paris')::date)
                  or not private.actif_le(m.cree_le, m.desactive_le, private.fin_periode(i.nature, f.fin))
                  or (i.retire_le is not null and (i.retire_le at time zone 'Europe/Paris')::date <= f.fin)
                  or exists (select 1 from p as x
                              where x.indicateur_id = i.id and x.ministere_id = i.ministere_id and x.periode = f.fin)
               then 'saisi'
             else 'non_saisi'
           end as etat_valeur
      from (select private.derniere_periode_finie(i.nature) as fin) as f
     where i.ministere_id is not null and i.calcul is null
  ) as e on true
  left join lateral (
    select fini.sessions as sessions_mois, fini.saisis as sessions_mois_saisis,
           (select count(*)::integer
              from generate_series(private.periode_de('dimanche', r.mois_fini)::timestamp,
                                   private.fin_periode('mois', r.mois_fini)::timestamp, interval '7 days') as q(dimanche)
             where private.actif_le(m.cree_le, m.desactive_le, q.dimanche::date)
               and (i.retire_le is null or (i.retire_le at time zone 'Europe/Paris')::date > q.dimanche::date)
               and q.dimanche::date >= least(
                     private.periode_de('dimanche', (i.cree_le at time zone 'Europe/Paris')::date),
                     (select min(x.periode) from p as x
                       where x.indicateur_id = i.id and x.ministere_id = i.ministere_id))
           ) as sessions_mois_attendus,
           case when cours.saisis > 0 then cours.sessions end as sessions_mois_en_cours
      from (select count(*) filter (where x.valeur > 0)::integer as sessions, count(*)::integer as saisis
              from p as x
             where x.indicateur_id = i.id and x.ministere_id = i.ministere_id
               and x.periode between r.mois_fini and private.fin_periode('mois', r.mois_fini)) as fini
     cross join (select count(*) filter (where x.valeur > 0)::integer as sessions, count(*)::integer as saisis
                   from p as x
                  where x.indicateur_id = i.id and x.ministere_id = i.ministere_id
                    and x.periode >= r.mois) as cours
     where i.libelle_sessions and i.nature = 'dimanche' and i.calcul is null
       and i.ministere_id is not null and i.etat <> 'en_attente'
       and coalesce(r.lit_tout or i.ministere_id = r.moi, false)
  ) as z on true
 where coalesce(i.retrait_motif, '') not in ('confidentialite', 'refuse')
   and (i.etat <> 'retire'
        or exists (select 1 from p as x where x.indicateur_id = i.id)
        or exists (select 1 from public.indicateur_terme t
                     join p as x on x.indicateur_id = t.source_id
                    where t.calcul_id = i.id));

-- Droits : la lecture pour un compte connecté (aal2 et profil contrôlés par la RLS des tables et
-- par private.mesures_periode()), rien pour anon. v_indicateur_suivi garde les siens.
revoke all on public.v_stock_mois, public.v_serie_eglise from public, anon, authenticated, service_role;
grant select on public.v_stock_mois, public.v_serie_eglise to authenticated;

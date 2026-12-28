-- Remplacer un calcul en gardant sa structure (étape 4 bis, lot L1 ; docs/decisions.md, T81).
-- creer_calcul ne sait écrire qu'un taux ou une moyenne de deux chiffres : une différence, une
-- somme, une évolution, un taux à plus de deux chiffres, décalé ou fondé sur un comptage
-- d'événements ne pouvaient pas se remplacer sans perdre leur sens.
--
-- 1. public.remplacer_calcul(p_remplace_id, p_libelle, p_definition, p_sources), en security
--    invoker, d'une ligne, derrière private.remplacer_calcul en security definer :
--    private.exige_aal2(), EJP Tech seul (private.peut_configurer(), T60), sinon le refus commun.
-- 2. Le nouveau calcul reprend de l'ancien la sorte, le rythme, l'unité, la part, la place et, chiffre par
--    chiffre, le rôle, l'agrégat, le décalage et le comptage. Seuls changent le nom, la définition
--    et les indicateurs choisis : p_sources en donne un par terme, dans l'ordre des termes, null
--    pour un comptage d'événements (il reste celui de l'ancien calcul).
-- 3. Un chiffre se remplace par un chiffre du même ministère, actif, non sensible, du même rythme et
--    du même type de nombre (un compte et un grand compte vont ensemble) : l'unité reste juste.
-- 4. Mêmes contrôles du nom et de la définition, même plafond de la fiche et même ligne de journal
--    que creer_calcul, qui ne change pas. Les triggers des termes contrôlent aussi.
-- 5. private.comptages_eglise_calcul() (20261228135156_calculs_etendus.sql) : le départ des
--    comptages ignore les événements retirés, comme private.evenements_eglise_mois(). Même signature.
--
-- Aucune donnée personnelle ; aucune date du jour dans une contrainte ; aucun SQL dynamique.

-- 1. Écritures gardées par les incidents d'envoi : version de 20261213001916_nom_ministere.sql,
-- plus la fonction de ce lot.
create or replace function private.operations_incident() returns text[]
language sql immutable set search_path = '' as $$
  select array['accepter_conditions', 'ajouter_evenement', 'ajouter_suggestion', 'changer_statut_point',
               'choisir_modele_prevus', 'clore_signalement', 'corriger_indicateur', 'creer_calcul',
               'creer_indicateur', 'creer_indicateurs_prevus', 'creer_point', 'declarer_intervenant',
               'declarer_session', 'effacer_prenom', 'effacer_prenoms_anciens', 'marquer_relu',
               'marquer_traite', 'masquer_texte', 'modifier_mentions_point', 'modifier_session',
               'retirer_indicateur', 'retirer_mon_indicateur', 'saisir_chiffres_mois',
               'saisir_fij_statistiques', 'signaler_difficulte', 'supprimer_session', 'valider_indicateur',
               'prendre_en_charge_signalement', 'repondre_au_ministere', 'confirmer_signalement',
               'repondre_a_ejp_tech',
               'corriger_titre_evenement', 'modifier_mentions_evenement', 'retirer_evenement',
               'ajouter_evenements_serie', 'corriger_titre_serie', 'modifier_mentions_serie', 'retirer_serie',
               'corriger_nom_ministere', 'remplacer_calcul',
               'evenement_etat', 'fij_departement', 'mesure', 'participation', 'passage', 'reunion',
               'creer-compte', 'relancer-invitation', 'desactiver-compte', 'reactiver-compte',
               'reinitialiser-2fa', 'corriger-adresse', 'supprimer-ministere',
               'autre']
$$;

-- 2. Le geste

create function private.remplacer_calcul(p_remplace_id uuid, p_libelle text, p_definition text, p_sources uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_libelle text := btrim(regexp_replace(coalesce(p_libelle, ''), '\s+', ' ', 'g'));
  v_definition text := btrim(regexp_replace(coalesce(p_definition, ''), '\s+', ' ', 'g'));
  v_ancien public.indicateur%rowtype;
  v_source public.indicateur%rowtype;
  v_terme record;
  v_ministere_id uuid;
  v_nb integer;
  v_message text;
  v_pris text;
  v_id uuid;
begin
  perform private.exige_aal2();
  if not private.peut_configurer() then
    raise exception 'Cet élément n''existe pas ou vous n''y avez pas accès.' using errcode = '42501';
  end if;
  -- Le verrou du ministère d'abord, puis la lecture : comme creer_calcul et retirer_indicateur.
  select i.ministere_id into v_ministere_id from public.indicateur i
   where i.id = p_remplace_id and i.calcul is not null;
  if not found then
    raise exception 'Cet élément n''existe pas ou vous n''y avez pas accès.' using errcode = '42501';
  end if;
  perform private.verrouiller_ministere(v_ministere_id);
  select i.* into v_ancien from public.indicateur i
   where i.id = p_remplace_id and i.calcul is not null and i.etat in ('actif', 'en_attente')
     for update;
  if not found then
    raise exception 'Cet élément n''existe pas ou vous n''y avez pas accès.' using errcode = '42501';
  end if;

  select count(*) into v_nb from public.indicateur_terme t where t.calcul_id = p_remplace_id;
  if coalesce(array_ndims(p_sources), 0) <> 1 or array_lower(p_sources, 1) <> 1
     or cardinality(p_sources) <> v_nb then
    raise exception 'Ces deux chiffres ne se calculent pas ensemble.';
  end if;
  for v_terme in
    select (row_number() over (order by t.ordre))::integer as rang, t.comptage, s.nature, s.unite
      from public.indicateur_terme t
      left join public.indicateur s on s.id = t.source_id
     where t.calcul_id = p_remplace_id
     order by t.ordre
  loop
    if v_terme.comptage is not null then
      if p_sources[v_terme.rang] is not null then
        raise exception 'Ces deux chiffres ne se calculent pas ensemble.';
      end if;
      continue;
    end if;
    select i.* into v_source from public.indicateur i where i.id = p_sources[v_terme.rang];
    if not found then
      raise exception 'Cet élément n''existe pas ou vous n''y avez pas accès.' using errcode = '42501';
    end if;
    if v_source.ministere_id is distinct from v_ministere_id or v_source.calcul is not null then
      raise exception 'Ces deux chiffres ne se calculent pas ensemble.';
    end if;
    if v_source.sensible then
      raise exception 'Un indicateur sensible n''entre dans aucun calcul.';
    end if;
    if v_source.etat <> 'actif' then
      raise exception 'Un calcul se fait sur des indicateurs actifs.';
    end if;
    if v_source.nature <> v_terme.nature
       or replace(v_source.unite, 'grand_nombre', 'nombre') <> replace(v_terme.unite, 'grand_nombre', 'nombre') then
      raise exception 'Ces deux chiffres ne se calculent pas ensemble.';
    end if;
  end loop;

  if private.lignes_fiche(v_ministere_id, p_remplace_id) >= 30 then
    raise exception 'Cette fiche compte déjà 30 indicateurs. Retirez-en un pour en ajouter un autre.';
  end if;
  if char_length(v_libelle) not between 2 and 60 then
    raise exception 'Donnez un libellé de 2 à 60 caractères.';
  end if;
  if char_length(v_definition) not between 10 and 140 then
    raise exception 'Expliquez ce qu''on compte en 10 à 140 caractères.';
  end if;
  -- Comme creer_calcul : ni la famille « calcul » ni la famille « sensible » ne bloquent ce nom.
  v_message := private.texte_refuse(v_libelle, v_definition, v_ancien.nature, false, false);
  if v_message is not null then
    raise exception '%', v_message;
  end if;
  v_pris := private.libelle_pris(v_ministere_id, v_libelle, p_remplace_id);
  if v_pris is not null then
    raise exception 'Cette fiche a déjà « % ».', v_pris;
  end if;

  update public.indicateur set etat = 'retire', retrait_motif = 'remplace' where id = p_remplace_id;
  insert into public.indicateur (libelle, definition, nature, unite, calcul, part, ordre, ministere_id, etat, origine,
                                 remplace_id)
  values (v_libelle, v_definition, v_ancien.nature, v_ancien.unite, v_ancien.calcul, v_ancien.part, v_ancien.ordre,
          v_ministere_id, 'actif', 'eglise', p_remplace_id)
  returning id into v_id;
  insert into public.indicateur_terme (calcul_id, ordre, role, source_id, comptage, agregat, decalage)
  select v_id, a.ordre, a.role, p_sources[a.rang], a.comptage, a.agregat, a.decalage
    from (select t.*, (row_number() over (order by t.ordre))::integer as rang
            from public.indicateur_terme t where t.calcul_id = p_remplace_id) as a
   order by a.ordre;

  insert into public.journal (le, compte, ministere_id, action, cible, cible_id, detail)
  values (statement_timestamp(), (select auth.uid()), v_ministere_id, 'indicateur_cree', 'indicateur', v_id,
          jsonb_build_object('nature', v_ancien.nature, 'unite', v_ancien.unite, 'origine', 'eglise',
                             'remplace', p_remplace_id));
  return v_id;
end $$;

create function public.remplacer_calcul(p_remplace_id uuid, p_libelle text, p_definition text, p_sources uuid[])
returns uuid language sql security invoker set search_path = '' as $$
  select private.remplacer_calcul(p_remplace_id, p_libelle, p_definition, p_sources);
$$;

-- 3. Départ des comptages sans les événements retirés (les droits de la fonction restent)

create or replace function private.comptages_eglise_calcul()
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
         (select date_trunc('month', min(x.saisi_le) at time zone 'Europe/Paris')::date
            from public.evenement_etat x
           where not exists (select 1 from public.evenement_retrait z where z.evenement_id = x.evenement_id))
    from droit
   cross join private.comptages_evenements_mois(null) as c
   cross join lateral (values ('prevus', c.prevus), ('realises', c.realises), ('annules', c.annules),
                              ('reportes', c.reportes), ('en_attente', c.en_attente),
                              ('sans_etat_final', c.passes_sans_etat_final)) as n(comptage, nombre)
$$;

-- 4. Droits : authenticated seulement (la fonction refuse tout autre profil qu'EJP Tech en aal2),
-- rien pour anon ni service_role.

revoke all on function
  private.remplacer_calcul(uuid, text, text, uuid[]),
  public.remplacer_calcul(uuid, text, text, uuid[])
  from public, anon, authenticated, service_role;
grant execute on function
  private.remplacer_calcul(uuid, text, text, uuid[]),
  public.remplacer_calcul(uuid, text, text, uuid[])
  to authenticated;

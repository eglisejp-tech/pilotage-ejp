-- Corriger le nom d'un ministère (décision T80 de docs/decisions.md, 13 décembre 2026). Un
-- ministère créé avec une faute dans son nom (« Intégrations » pour « Intégration ») ne se
-- corrigeait pas : l'écran 13 ne savait que désactiver ou supprimer. Un geste nouveau, réservé à
-- EJP Tech.
--
-- 1. public.corriger_nom_ministere(p_ministere_id, p_nom), en security invoker, d'une ligne,
--    derrière private.corriger_nom_ministere en security definer : private.exige_aal2(), EJP Tech
--    seul (private.peut_configurer(), T60), sinon le refus commun (42501). Aucune Edge Function :
--    le nom n'est pas dans Auth, la clé secrète n'a rien à y faire (même modèle que
--    choisir_modele_prevus, T72).
-- 2. Mêmes contrôles qu'à la création (private.controler_creation_compte) : le nom sans ses
--    espaces de début et de fin, 1 à 50 caractères (le libellé « Ministère <nom> » tient dans 60),
--    libre (casse et espaces de bord ignorés, le ministère corrigé mis à part : changer seulement
--    la casse de son nom est permis). Sous le verrou des comptes (pilotage_ejp.comptes) : une
--    création en cours avec le même nom attend.
-- 3. FIJ et Coordination (code posé par les migrations) gardent leur nom : il se corrige par une
--    migration, pas à l'écran (Proposé, comme le refus de les supprimer, T74).
-- 4. Un ministère désactivé se corrige aussi : son nom reste lu dans l'historique et dans la
--    section « Désactivés ».
-- 5. Ce qui change : ministere.nom, et le libellé imposé des comptes du ministère
--    (« Ministère <nom> », posé à la création du compte par private.serveur_creer_compte), actifs
--    ou désactivés. Rien d'autre ne garde le nom : indicateurs, saisies, points, événements,
--    sessions et liste des prévus (T72, lien explicite) suivent l'identifiant du ministère. La
--    présélection d'une liste de prévus (private.modele_suggere) se relit sur le nouveau nom : ce
--    n'est jamais un choix.
-- 6. Journal : une ligne ministere_nom_corrige (cible : le ministère), détail {"avant", "apres"}.
--    Un nom de ministère n'est ni un texte libre ni une donnée personnelle (la ligne
--    ministere_supprime le garde déjà, T74). L'administration de l'église la lit, comme les autres
--    gestes de l'écran 13.
-- 7. Le même nom : rien n'est écrit (ni mise à jour, ni journal). Un deuxième envoi est sans
--    effet : pas de numéro anti-doublon (T76, lot B, réservé aux créations).
--
-- Aucune donnée personnelle ; aucune date du jour dans une contrainte ; aucun SQL dynamique.

-- 1. Journal : le code nouveau (liste de 20261026235900_evenements_corrections.sql, plus un).

alter table public.journal
  drop constraint journal_action_check,
  add constraint journal_action_check check (action in (
    -- Étapes 1 à 3
    'mesure_saisie', 'fij_saisie', 'participation_saisie', 'evenement_ajoute', 'evenement_modifie',
    'reunion_saisie', 'point_cree', 'point_statut', 'point_traite',
    'session_declaree', 'session_modifiee', 'session_supprimee',
    'ministere_cree', 'compte_cree', 'invitation_relancee', 'compte_desactive', 'compte_reactive',
    'double_auth_reinitialisee', 'texte_relu', 'texte_masque',
    -- Étape 4 : indicateurs (B3) et statistiques FIJ par département (B5)
    'indicateur_cree', 'indicateurs_prevus_crees', 'indicateur_corrige', 'indicateur_valide',
    'indicateur_refuse', 'indicateur_retire', 'fij_statistiques_saisies',
    -- Étape 4 : signalements (B7)
    'difficulte_signalee', 'signalement_clos',
    -- Étape 5 : mentions modifiables (T54)
    'point_mention_ajoutee', 'point_mention_retiree',
    -- Étape 8 : liste des indicateurs prévus d'un ministère (T72)
    'modele_prevus_choisi',
    -- Étape 8 : corrections de l'écran 13 (T74)
    'adresse_corrigee', 'ministere_supprime',
    -- Étape 8 : suivi des signalements (T77)
    'signalement_pris_en_charge', 'signalement_repondu', 'signalement_regle',
    'signalement_reponse_ministere',
    -- Étape 8 : corrections d'un événement (T78)
    'evenement_titre_corrige', 'evenement_mention_ajoutee', 'evenement_mention_retiree', 'evenement_retire',
    -- Étape 8 : nom d'un ministère corrigé (T80)
    'ministere_nom_corrige'));

-- L'administration de l'église lit ce geste, comme les autres gestes de l'écran 13 (version de
-- 20261025192715_comptes_corrections.sql, plus le code nouveau). Même signature.
create or replace function private.journal_lisible_administration(p_action text, p_detail jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    -- Chiffres : tous les envois, sauf une ligne ancienne qui porte la valeur d'un indicateur
    -- propre ou une ligne d'indicateur sensible.
    when p_action = 'mesure_saisie' then not exists (
      select 1
        from jsonb_array_elements(case when jsonb_typeof(p_detail -> 'lignes') = 'array'
                                       then p_detail -> 'lignes' else '[]'::jsonb end) as l(ligne)
        join public.indicateur i on i.id = (l.ligne ->> 'indicateur_id')::uuid
       where i.sensible or (i.ministere_id is not null and l.ligne ? 'valeur'))
    -- Comptes, ministères, sessions et présences, carte des FIJ, configuration des indicateurs,
    -- actions techniques.
    else p_action = any (array[
      'fij_saisie', 'participation_saisie',
      'session_declaree', 'session_modifiee', 'session_supprimee',
      'ministere_cree', 'compte_cree', 'invitation_relancee', 'compte_desactive', 'compte_reactive',
      'double_auth_reinitialisee', 'texte_relu', 'texte_masque',
      'indicateur_cree', 'indicateurs_prevus_crees', 'indicateur_corrige', 'indicateur_valide',
      'indicateur_refuse', 'indicateur_retire', 'modele_prevus_choisi',
      'adresse_corrigee', 'ministere_supprime', 'ministere_nom_corrige'])
  end
$$;

-- 2. Écritures gardées par les incidents d'envoi : version de 20261027141108_evenements_plages.sql,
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
               'corriger_nom_ministere',
               'evenement_etat', 'fij_departement', 'mesure', 'participation', 'passage', 'reunion',
               'creer-compte', 'relancer-invitation', 'desactiver-compte', 'reactiver-compte',
               'reinitialiser-2fa', 'corriger-adresse', 'supprimer-ministere',
               'autre']
$$;

-- 3. Le geste

create function private.corriger_nom_ministere(p_ministere_id uuid, p_nom text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ministere public.ministere;
  v_nom text := btrim(coalesce(p_nom, ''));
begin
  perform private.exige_aal2();
  if not private.peut_configurer() then
    raise exception 'Cet élément n''existe pas ou vous n''y avez pas accès.' using errcode = '42501';
  end if;
  -- 50 caractères au plus : le libellé « Ministère <nom> » tient dans 60 (comme à la création).
  if char_length(v_nom) not between 1 and 50 then
    raise exception 'Le nom d''un ministère compte de 1 à 50 caractères.';
  end if;
  -- Même verrou que les fonctions des comptes : une création avec ce nom attend la fin.
  perform pg_advisory_xact_lock(hashtext('pilotage_ejp.comptes'));
  select m.* into v_ministere from public.ministere m where m.id = p_ministere_id for update;
  if not found then
    raise exception 'Cet élément n''existe pas ou vous n''y avez pas accès.' using errcode = '42501';
  end if;
  -- FIJ et Coordination : posés par les migrations, lus par leur code (Proposé, T80).
  if v_ministere.code is not null then
    raise exception 'Le nom d''un ministère de la liste de référence ne se corrige pas ici.';
  end if;
  if v_ministere.nom = v_nom then
    return;                               -- déjà ce nom : rien n'est écrit
  end if;
  if exists (select 1 from public.ministere m
              where m.id <> p_ministere_id and lower(btrim(m.nom)) = lower(v_nom)) then
    raise exception 'Un ministère porte déjà ce nom.';
  end if;

  update public.ministere set nom = v_nom where id = p_ministere_id;
  -- Libellé imposé des comptes du ministère, désactivés compris (private.serveur_creer_compte).
  update public.compte set libelle = left('Ministère ' || v_nom, 60)
   where ministere_id = p_ministere_id and type = 'ministere';
  insert into public.journal (compte, ministere_id, action, cible, cible_id, detail)
  values ((select auth.uid()), p_ministere_id, 'ministere_nom_corrige', 'ministere', p_ministere_id,
          jsonb_build_object('avant', v_ministere.nom, 'apres', v_nom));
end $$;

create function public.corriger_nom_ministere(p_ministere_id uuid, p_nom text)
returns void language sql security invoker set search_path = '' as $$
  select private.corriger_nom_ministere(p_ministere_id, p_nom);
$$;

-- 4. Droits : authenticated seulement (la fonction refuse tout autre profil qu'EJP Tech en aal2),
-- rien pour anon ni service_role.

revoke all on function
  private.corriger_nom_ministere(uuid, text),
  public.corriger_nom_ministere(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function
  private.corriger_nom_ministere(uuid, text),
  public.corriger_nom_ministere(uuid, text)
  to authenticated;

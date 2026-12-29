-- « Présence au culte EJP » pour Intégration (décision T83 de docs/decisions.md ; point créé par le
-- ministère sur le site, demande écrite de la personne responsable du 29 décembre 2026).
--
-- K19a avait lu « présence au culte » comme l'équipe du ministère (« Équipe présente au culte ») et
-- prévoyait un compte du dimanche en plus si le sens était l'assemblée : c'est ce compte.
--
-- La migration refait le geste « Ajouter un indicateur » d'EJP Tech (private.creer_indicateur) sur
-- cette seule fiche : même origine, même ligne de journal, auteur « Système ». Le catalogue des
-- prévus ne change pas. La définition parle des enfants : c'est un total de l'assemblée, jamais un
-- chiffre sur eux, donc pas un domaine sensible.
--
-- La fiche se trouve par sa liste enregistrée (T72), sinon par son nom : en production, elle
-- s'affiche « Intégrations » (T80). Sans cette fiche (base neuve), rien n'est créé et l'avis le
-- dit. Un second appel, ou un indicateur du même nom déjà ajouté à la main, ne crée rien.

create function private.ajouter_presence_culte() returns integer
language plpgsql set search_path = '' as $$
declare
  v_libelle constant text := 'Présence au culte EJP';
  v_ministere_id uuid;
  v_id uuid;
begin
  lock table public.indicateur in share row exclusive mode;
  select m.id into v_ministere_id
    from public.ministere m
   where m.desactive_le is null
     and (private.modele_choisi(m.id) = 'integration'
          or private.normaliser(m.nom) in ('integration', 'integrations'))
   order by (private.modele_choisi(m.id) = 'integration') desc nulls last, m.cree_le, m.id
   limit 1;
  if v_ministere_id is null then
    raise notice 'Présence au culte EJP : aucune fiche Intégration, rien à ajouter.';
    return 0;
  end if;
  if private.libelle_pris(v_ministere_id, v_libelle, null) is not null then
    raise notice 'Présence au culte EJP : déjà sur la fiche, rien à ajouter.';
    return 0;
  end if;
  if private.lignes_fiche(v_ministere_id, null) >= 30 then
    raise exception 'Cette fiche compte déjà 30 indicateurs. Retirez-en un pour en ajouter un autre.';
  end if;

  insert into public.indicateur (libelle, definition, nature, unite, sensible, ministere_id, etat, origine)
  values (v_libelle,
          'Toutes les personnes présentes au culte EJP de ce dimanche, STARs et enfants compris. Une personne compte une fois.',
          'dimanche', 'nombre', false, v_ministere_id, 'actif', 'eglise')
  returning id into v_id;
  insert into public.journal (le, compte, ministere_id, action, cible, cible_id, detail)
  values (statement_timestamp(), (select auth.uid()), v_ministere_id, 'indicateur_cree', 'indicateur', v_id,
          jsonb_build_object('nature', 'dimanche', 'unite', 'nombre', 'origine', 'eglise', 'remplace', null));
  raise notice 'Présence au culte EJP : ajoutée à une fiche.';
  return 1;
end $$;

-- Aucun droit pour l'API : la fonction reste pour les tests, comme private.reprendre_modeles.
revoke all on function private.ajouter_presence_culte() from public, anon, authenticated, service_role;

select private.ajouter_presence_culte();

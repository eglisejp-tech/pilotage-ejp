-- « Présence au culte EJP » d'Intégration (T83, migration 20261229224529) : une fiche seulement,
-- trouvée par sa liste puis par son nom, une ligne d'indicateur et une ligne de journal
-- « Système », rien au second appel, rien sans fiche, aucun droit pour l'API, et une saisie du
-- dimanche acceptée. Les migrations passent avant le jeu d'exemple : la fonction n'y a rien créé.
begin;

create temp table ctx as
select tests.ministere('Intégration') as integration,
       tests.compte('EJP Tech, compte 1') as tech,
       tests.compte('Berger') as berger,
       (select c.user_id from public.compte c
         where c.ministere_id = tests.ministere('Intégration') and c.desactive_le is null) as saisie,
       (select count(*) from public.indicateur)::int as avant,
       (select count(*) from public.journal)::int as journal_avant;
grant select on ctx to authenticated, anon;

select plan(16);

select isnt((select integration from ctx), null, 'le jeu d''exemple a une fiche Intégration');
select is((select count(*)::int from public.indicateur where libelle = 'Présence au culte EJP'), 0,
  'sur une base neuve, la migration ne crée rien');

-- Aucun droit pour l'API
select tests.se_connecter((select tech from ctx), 'aal2');
select throws_ok('select private.ajouter_presence_culte()', '42501', null, 'EJP Tech ne peut pas appeler la fonction');
select tests.deconnecter();

-- Fiche trouvée par sa liste
select is(private.modele_choisi((select integration from ctx)), 'integration', 'la fiche suit la liste « integration »');
select is(private.ajouter_presence_culte(), 1, 'l''indicateur est ajouté à une fiche');
select results_eq($$
  select i.ministere_id, i.definition, i.nature, i.unite, i.sensible, i.calcul, i.etat, i.actif, i.origine, i.modele_code
    from public.indicateur i where i.libelle = 'Présence au culte EJP'
$$, $$
  select c.integration, 'Toutes les personnes présentes au culte EJP de ce dimanche, STARs et enfants compris. Une personne compte une fois.'::text,
         'dimanche'::text, 'nombre'::text, false, null::text, 'actif'::text, true, 'eglise'::text, null::text
    from ctx c
$$, 'un compte du dimanche, actif, sur la fiche d''Intégration seulement');
select results_eq($$
  select j.compte is null, j.ministere_id = c.integration, j.cible, j.detail
    from public.journal j join public.indicateur i on i.id = j.cible_id cross join ctx c
   where j.action = 'indicateur_cree' and i.libelle = 'Présence au culte EJP'
$$, $$ values (true, true, 'indicateur'::text,
  '{"nature": "dimanche", "unite": "nombre", "origine": "eglise", "remplace": null}'::jsonb) $$,
  'une ligne de journal « Système », sans texte');
select is(private.ajouter_presence_culte(), 0, 'un second appel n''ajoute rien');
select results_eq($$ select (select count(*) from public.indicateur)::int, (select count(*) from public.journal)::int $$,
  $$ select avant + 1, journal_avant + 1 from ctx $$, 'aucune autre ligne d''indicateur ni de journal');
select is(tests.compter((select berger from ctx), 'aal2',
    'select 1 from public.indicateur where libelle = ''Présence au culte EJP'''),
  1, 'le berger lit le nouvel indicateur');

-- Saisie : un dimanche, comme les autres chiffres du dimanche
select tests.se_connecter((select saisie from ctx), 'aal2');
select lives_ok($$
  insert into public.mesure (indicateur_id, ministere_id, date_ref, valeur)
  select i.id, c.integration, private.dimanche_reference(), 250
    from ctx c, public.indicateur i where i.libelle = 'Présence au culte EJP'
$$, 'le ministère enregistre une valeur du dimanche');
select tests.deconnecter();
select is((select m.valeur from public.mesure m join public.indicateur i on i.id = m.indicateur_id
            where i.libelle = 'Présence au culte EJP'), 250, 'la valeur est en base');

-- Fiche trouvée par son nom de production, sans liste : l'ancienne est désactivée
update public.ministere set desactive_le = now() where id = (select integration from ctx);
select is(private.ajouter_presence_culte(), 0, 'sans fiche active, rien n''est ajouté');
alter table ctx add column pluriel uuid;
update ctx set pluriel = tests.creer_ministere('Intégrations');
select is(private.modele_choisi((select pluriel from ctx)), null, 'la fiche « Intégrations » n''a pas de liste');
select is(private.ajouter_presence_culte(), 1, 'la fiche « Intégrations » se trouve par son nom');
select is((select count(*)::int from public.indicateur i, ctx c
            where i.ministere_id = c.pluriel and i.libelle = 'Présence au culte EJP'), 1, 'et reçoit l''indicateur');

select * from finish();
rollback;

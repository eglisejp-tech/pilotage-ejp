-- Corriger le nom d'un ministère (décision T80, migration 20261213001916_nom_ministere.sql).
--
-- 1. Matrice des droits (BRIEF, section 7), écrite en données et parcourue par
--    tests.verifier_matrice (000-outils.test.sql) : corriger_nom_ministere, EJP Tech seul, en
--    public comme en private ; la dérivation ajoute l'aal1 de chaque ligne acceptée et l'anonyme.
--    Aucune écriture directe du nom par un rôle de l'API.
-- 2. Le geste : nom vide, trop long, déjà pris (casse et espaces ignorés), ministère inconnu,
--    ministère de référence (FIJ, Coordination) ; la correction change le nom et le libellé des
--    comptes du ministère, désactivés compris, et rien d'autre ; le même nom n'écrit rien ; la
--    casse seule se corrige ; un ministère désactivé se corrige.
-- 3. Journal : une ligne ministere_nom_corrige par correction, {avant, apres}, au nom d'EJP Tech ;
--    l'administration, le berger, le conseil, EJP Tech et le ministère corrigé la lisent ; un
--    autre ministère et l'aal1, rien. v_journal dit le nom en vigueur.
-- 4. Rien ne dépend du nom : les indicateurs, les saisies et la liste des prévus choisie (T72)
--    restent au ministère.
begin;

create temp table ctx as
select tests.creer_ministere('Essai noms') as fautif,
       tests.creer_ministere('Essai nom pris') as pris,
       tests.creer_ministere('Essai nom ferme') as ferme,
       tests.ministere('FIJ') as fij,
       (select m.id from public.ministere m where m.code = 'coordination') as coordination,
       tests.compte('Berger') as berger,
       tests.compte('Conseil, compte 1') as conseil,
       tests.compte('Administration de l''église') as admin,
       tests.compte('EJP Tech, compte 1') as tech;
alter table ctx add column ministere uuid, add column ancien uuid, add column autre uuid;
-- Un ancien compte désactivé, puis le compte actif (un seul compte actif par ministère).
update ctx set ancien = tests.creer_compte('nom-ancien@exemple.test', 'ministere', fautif);
update public.compte set desactive_le = now() where user_id = (select ancien from ctx);
update ctx set ministere = tests.creer_compte('nom-fautif@exemple.test', 'ministere', fautif),
               autre = tests.creer_compte('nom-pris@exemple.test', 'ministere', pris);
-- Libellés imposés, comme private.serveur_creer_compte les pose.
update public.compte set libelle = 'Ministère Essai noms'
 where user_id in (select ministere from ctx union all select ancien from ctx);
update public.compte set libelle = 'Ministère Essai nom pris' where user_id = (select autre from ctx);
update public.ministere set desactive_le = now() where id = (select ferme from ctx);
grant select on ctx to authenticated, anon;

-- Une liste de prévus choisie et un indicateur : ils suivent le ministère, pas son nom.
insert into private.indicateur_prevu (code, modele, libelle, definition, nature, ordre) values
  ('essai_nom_a1', 'essai nom a', 'Essai nom a un', 'Prévu d''essai de la correction du nom.', 'mois', 1);
select tests.se_connecter((select tech from ctx), 'aal2');
select public.choisir_modele_prevus((select fautif from ctx), 'essai nom a');
select public.creer_indicateurs_prevus((select fautif from ctx), 'essai nom a');
select tests.deconnecter();

-- 1. Matrice en aal2. Attendus dans l'ordre des profils : ministère, berger, conseil,
-- administration, EJP Tech.
create temp view matrice_nom (profil, objet, action, aal, attendu, requete) as
  select p.profil, m.objet, m.action, 'aal2', m.attendu[p.rang], m.requete
    from (values (1, 'ministère'), (2, 'berger'), (3, 'conseil'), (4, 'administration'), (5, 'EJP Tech'))
         as p(rang, profil)
   cross join (values
     ('corriger_nom_ministere', 'appeler', array['42501', '42501', '42501', '42501', 'ok'],
      'select public.corriger_nom_ministere((select fautif from ctx), ''Essai nom'')'),
     -- La partie private ouverte à authenticated fait les mêmes contrôles en direct.
     ('private.corriger_nom_ministere', 'appeler', array['42501', '42501', '42501', '42501', 'ok'],
      'select private.corriger_nom_ministere((select fautif from ctx), ''Essai nom'')'),
     -- Le nom ne s'écrit jamais par la table.
     ('ministere', 'modifier', array['42501', '42501', '42501', '42501', '42501'],
      'update public.ministere set nom = ''Essai nom'' where id = (select fautif from ctx)'),
     ('compte', 'modifier', array['42501', '42501', '42501', '42501', '42501'],
      'update public.compte set libelle = ''Ministère Essai nom'' where ministere_id = (select fautif from ctx)')
   ) as m(objet, action, attendu, requete);
create temp view profil_nom (profil, compte) as
  select 'ministère', c.ministere from ctx c union all select 'berger', c.berger from ctx c
  union all select 'conseil', c.conseil from ctx c union all select 'administration', c.admin from ctx c
  union all select 'EJP Tech', c.tech from ctx c;
grant select on matrice_nom, profil_nom to authenticated, anon;

select plan(27
  + tests.nombre_essais('select profil, objet, action, aal, attendu, requete from matrice_nom',
                        'select profil, compte from profil_nom', true));

select * from tests.verifier_matrice(
  'select profil, objet, action, aal, attendu, requete from matrice_nom',
  'select profil, compte from profil_nom',
  true);

select ok(not has_function_privilege('anon', 'public.corriger_nom_ministere(uuid, text)', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.corriger_nom_ministere(uuid, text)', 'EXECUTE')
          and not has_function_privilege('anon', 'private.corriger_nom_ministere(uuid, text)', 'EXECUTE')
          and not has_function_privilege('service_role', 'private.corriger_nom_ministere(uuid, text)', 'EXECUTE'),
  'corriger_nom_ministere : rien pour anon ni pour service_role');

-- 2. Le geste (EJP Tech, aal2)
select tests.se_connecter((select tech from ctx), 'aal2');
select throws_ok($$ select public.corriger_nom_ministere((select fautif from ctx), '   ') $$,
  'P0001', 'Le nom d''un ministère compte de 1 à 50 caractères.', 'un nom vide est refusé');
select throws_ok($$ select public.corriger_nom_ministere((select fautif from ctx), null) $$,
  'P0001', 'Le nom d''un ministère compte de 1 à 50 caractères.', 'un nom absent est refusé');
select throws_ok($$ select public.corriger_nom_ministere((select fautif from ctx), repeat('a', 51)) $$,
  'P0001', 'Le nom d''un ministère compte de 1 à 50 caractères.', '51 caractères sont refusés');
select throws_ok($$ select public.corriger_nom_ministere((select fautif from ctx), '  ESSAI nom PRIS ') $$,
  'P0001', 'Un ministère porte déjà ce nom.', 'un nom déjà pris est refusé, casse et espaces ignorés');
select throws_ok($$ select public.corriger_nom_ministere(gen_random_uuid(), 'Essai nom') $$,
  '42501', 'Cet élément n''existe pas ou vous n''y avez pas accès.', 'un ministère inconnu est refusé');
select throws_ok($$ select public.corriger_nom_ministere(null, 'Essai nom') $$,
  '42501', 'Cet élément n''existe pas ou vous n''y avez pas accès.', 'un ministère absent est refusé');
select throws_ok($$ select public.corriger_nom_ministere((select fij from ctx), 'Essai nom') $$,
  'P0001', 'Le nom d''un ministère de la liste de référence ne se corrige pas ici.',
  'FIJ garde son nom (Proposé)');
select throws_ok($$ select public.corriger_nom_ministere((select coordination from ctx), 'Essai nom') $$,
  'P0001', 'Le nom d''un ministère de la liste de référence ne se corrige pas ici.',
  'Coordination garde son nom (Proposé)');
select lives_ok($$ select public.corriger_nom_ministere((select fautif from ctx), 'Essai noms') $$,
  'le même nom passe, sans rien écrire');
select lives_ok($$ select public.corriger_nom_ministere((select fautif from ctx), '  Essai nom  ') $$,
  'EJP Tech corrige le nom, espaces de bord retirés');
select lives_ok($$ select public.corriger_nom_ministere((select fautif from ctx), 'Essai nom') $$,
  'le nom corrigé une seconde fois passe, sans rien écrire');
select lives_ok($$ select public.corriger_nom_ministere((select fautif from ctx), 'Essai Nom') $$,
  'la casse seule se corrige');
select lives_ok($$ select public.corriger_nom_ministere((select fautif from ctx), repeat('é', 50)) $$,
  '50 caractères passent');
select lives_ok($$ select public.corriger_nom_ministere((select fautif from ctx), 'Essai nom') $$,
  'retour au nom voulu');
select lives_ok($$ select public.corriger_nom_ministere((select ferme from ctx), 'Essai nom fermé') $$,
  'un ministère désactivé se corrige');
select tests.deconnecter();

select is((select m.nom from public.ministere m where m.id = (select fautif from ctx)), 'Essai nom',
  'le ministère porte le nom corrigé');
select results_eq($$ select c.libelle, c.desactive_le is not null from public.compte c
                      where c.ministere_id = (select fautif from ctx) order by 2 $$,
  $$ values ('Ministère Essai nom'::text, false), ('Ministère Essai nom'::text, true) $$,
  'le libellé des comptes du ministère suit, désactivés compris');
select is((select c.libelle from public.compte c where c.user_id = (select autre from ctx)),
  'Ministère Essai nom pris', 'le compte d''un autre ministère ne change pas');
select is((select m.nom from public.ministere m where m.id = (select ferme from ctx)), 'Essai nom fermé',
  'le ministère désactivé porte le nom corrigé, et reste désactivé')
  from public.ministere m where m.id = (select ferme from ctx) and m.desactive_le is not null;

-- 3. Journal
select results_eq($$ select j.compte, j.cible, j.cible_id, j.detail from public.journal j
                      where j.action = 'ministere_nom_corrige' and j.ministere_id = (select fautif from ctx)
                      order by j.id $$,
  $$ select tech, 'ministere'::text, fautif, d.detail
       from ctx, (values (1, '{"avant": "Essai noms", "apres": "Essai nom"}'::jsonb),
                         (2, '{"avant": "Essai nom", "apres": "Essai Nom"}'::jsonb),
                         (3, jsonb_build_object('avant', 'Essai Nom', 'apres', repeat('é', 50))),
                         (4, jsonb_build_object('avant', repeat('é', 50), 'apres', 'Essai nom'))) as d(rang, detail)
      order by d.rang $$,
  'une ligne de journal par correction écrite, {avant, apres}, au nom d''EJP Tech');
select is(tests.lire((select admin from ctx), 'aal2',
    format('select ministere_nom, cible_texte from public.v_journal
             where action = ''ministere_nom_corrige'' and ministere_id = %L limit 1', (select fautif from ctx))),
  '[{"cible_texte": "Essai nom", "ministere_nom": "Essai nom"}]'::jsonb,
  'l''administration lit la ligne ; v_journal dit le nom en vigueur');
select is(array[
    tests.compter((select berger from ctx), 'aal2', format('select 1 from public.v_journal where action = ''ministere_nom_corrige'' and ministere_id = %L', (select fautif from ctx))),
    tests.compter((select conseil from ctx), 'aal2', format('select 1 from public.v_journal where action = ''ministere_nom_corrige'' and ministere_id = %L', (select fautif from ctx))),
    tests.compter((select tech from ctx), 'aal2', format('select 1 from public.v_journal where action = ''ministere_nom_corrige'' and ministere_id = %L', (select fautif from ctx))),
    tests.compter((select ministere from ctx), 'aal2', format('select 1 from public.v_journal where action = ''ministere_nom_corrige'' and ministere_id = %L', (select fautif from ctx)))],
  array[4, 4, 4, 4], 'le berger, le conseil, EJP Tech et le ministère corrigé lisent ses lignes');
select is(array[
    tests.compter((select autre from ctx), 'aal2', format('select 1 from public.v_journal where action = ''ministere_nom_corrige'' and ministere_id = %L', (select fautif from ctx))),
    tests.compter((select tech from ctx), 'aal1', format('select 1 from public.v_journal where action = ''ministere_nom_corrige'' and ministere_id = %L', (select fautif from ctx)))],
  array[0, 0], 'un autre ministère et l''aal1 ne lisent rien');

-- 4. Rien ne dépend du nom
select is(tests.lire((select tech from ctx), 'aal2',
    format('select modele from public.v_ministere_modele where ministere_id = %L', (select fautif from ctx))),
  '[{"modele": "essai nom a"}]'::jsonb, 'la liste des prévus choisie reste au ministère');
select is((select count(*)::integer from public.indicateur i
            where i.ministere_id = (select fautif from ctx) and i.modele_code = 'essai_nom_a1'), 1,
  'ses indicateurs restent au ministère');
select is((select count(*)::integer from public.journal j
            where j.action = 'ministere_nom_corrige' and j.ministere_id = (select ferme from ctx)), 1,
  'la correction d''un ministère désactivé est au journal');

select * from finish();
rollback;

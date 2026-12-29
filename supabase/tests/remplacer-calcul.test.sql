-- Remplacer un calcul en gardant sa structure (lot L1, T81 ; 20261228140802_remplacer_calcul.sql).
--
-- 1. Matrice des droits : remplacer_calcul, EJP Tech seul, en public comme en private ; la
--    dérivation ajoute l'aal1 de chaque ligne acceptée et l'anonyme.
-- 2. Refus : nombre de chiffres, comptage touché, autre ministère, sensible, retiré, rythme, type de
--    nombre, doublon de chiffre, nom pris, calcul déjà remplacé.
-- 3. Le remplaçant garde la sorte, le rythme, l'unité, la part et la structure des termes.
begin;

create temp table ctx as
select tests.creer_ministere('Essai remplacer') as m,
       tests.creer_ministere('Essai remplacer autre') as autre_m,
       tests.compte('Berger') as berger,
       tests.compte('Conseil, compte 1') as conseil,
       tests.compte('Administration de l''église') as admin,
       tests.compte('EJP Tech, compte 1') as tech;
alter table ctx add column ministere uuid;
update ctx set ministere = tests.creer_compte('essai-remplacer@exemple.test', 'ministere', m);

create function pg_temp.ind(p_libelle text, p_nature text, p_unite text default 'nombre', p_calcul text default null,
                            p_part boolean default false, p_sensible boolean default false, p_autre boolean default false)
returns uuid language sql as $$
  insert into public.indicateur (libelle, definition, nature, unite, ministere_id, etat, origine, calcul, part, sensible, ordre)
  select p_libelle, 'Définition d''essai du remplacement.', p_nature, p_unite,
         case when p_autre then autre_m else m end, 'actif', 'eglise', p_calcul, p_part, p_sensible, 13
    from ctx
  returning id
$$;

create temp table ind as
select pg_temp.ind('Essai R un', 'mois') as un,
       pg_temp.ind('Essai R deux', 'mois', 'grand_nombre') as deux,
       pg_temp.ind('Essai R trois', 'mois') as trois,
       pg_temp.ind('Essai R euros', 'mois', 'euros') as euros,
       pg_temp.ind('Essai R dimanche', 'dimanche') as dim,
       pg_temp.ind('Essai R dimanche bis', 'dimanche') as dim2,
       pg_temp.ind('Essai R sensible', 'mois', 'nombre', null, false, true) as sensible,
       pg_temp.ind('Essai R autre', 'mois', 'nombre', null, false, false, true) as ailleurs,
       pg_temp.ind('Essai R différence', 'mois', 'nombre', 'difference') as difference,
       pg_temp.ind('Essai R évolution', 'mois', 'nombre', 'evolution') as evolution,
       pg_temp.ind('Essai R part', 'mois', 'nombre', 'taux', true) as part;
insert into public.indicateur_terme (calcul_id, ordre, role, source_id, comptage, agregat, decalage)
select i.difference, 1, 'plus', i.un, null, 'periode', 0 from ind i
union all select i.difference, 2, 'moins', i.deux, null, 'periode', 0 from ind i
union all select i.evolution, 1, 'terme', i.un, null, 'periode', 0 from ind i
union all select i.part, 1, 'haut', i.un, null, 'periode', 0 from ind i
union all select i.part, 2, 'bas', i.dim, null, 'somme_dimanches_du_mois', 1 from ind i
union all select i.part, 3, 'bas', null, 'realises', 'periode', 0 from ind i;
set constraints all immediate;
set constraints all deferred;
grant select on ctx, ind to authenticated, anon;

create temp view matrice_calcul (profil, objet, action, aal, attendu, requete) as
  select p.profil, m.objet, m.action, 'aal2', m.attendu[p.rang], m.requete
    from (values (1, 'ministère'), (2, 'berger'), (3, 'conseil'), (4, 'administration'), (5, 'EJP Tech'))
         as p(rang, profil)
   cross join (values
     ('remplacer_calcul', 'appeler', array['42501', '42501', '42501', '42501', 'ok'],
      'select public.remplacer_calcul((select evolution from ind), ''Essai R matrice'', ''Définition d''''essai de la matrice.'', array[(select trois from ind)])'),
     ('private.remplacer_calcul', 'appeler', array['42501', '42501', '42501', '42501', 'ok'],
      'select private.remplacer_calcul((select evolution from ind), ''Essai R matrice'', ''Définition d''''essai de la matrice.'', array[(select trois from ind)])')
   ) as m(objet, action, attendu, requete);
create temp view profil_calcul (profil, compte) as
  select 'ministère', c.ministere from ctx c union all select 'berger', c.berger from ctx c
  union all select 'conseil', c.conseil from ctx c union all select 'administration', c.admin from ctx c
  union all select 'EJP Tech', c.tech from ctx c;
grant select on matrice_calcul, profil_calcul to authenticated, anon;

select plan(22
  + tests.nombre_essais('select profil, objet, action, aal, attendu, requete from matrice_calcul',
                        'select profil, compte from profil_calcul', true));

select * from tests.verifier_matrice(
  'select profil, objet, action, aal, attendu, requete from matrice_calcul',
  'select profil, compte from profil_calcul',
  true);

select ok(not has_function_privilege('anon', 'public.remplacer_calcul(uuid, text, text, uuid[])', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.remplacer_calcul(uuid, text, text, uuid[])', 'EXECUTE')
          and not has_function_privilege('anon', 'private.remplacer_calcul(uuid, text, text, uuid[])', 'EXECUTE')
          and not has_function_privilege('service_role', 'private.remplacer_calcul(uuid, text, text, uuid[])', 'EXECUTE'),
  'remplacer_calcul : rien pour anon ni pour service_role');

-- 2. Refus
create function pg_temp.remplacer(p_calcul uuid, p_sources uuid[], p_libelle text default 'Essai R nouveau')
returns uuid language sql as $$
  select public.remplacer_calcul(p_calcul, p_libelle, 'Définition d''essai du remplaçant.', p_sources)
$$;
grant execute on function pg_temp.remplacer(uuid, uuid[], text) to authenticated;
select tests.se_connecter((select tech from ctx), 'aal2');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind)]) $$,
  'P0001', 'Ces deux chiffres ne se calculent pas ensemble.', 'un chiffre de moins que l''ancien calcul est refusé');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), null) $$,
  'P0001', 'Ces deux chiffres ne se calculent pas ensemble.', 'aucun chiffre est refusé');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[array[(select un from ind), (select trois from ind)]]) $$,
  'P0001', 'Ces deux chiffres ne se calculent pas ensemble.', 'un tableau à deux dimensions est refusé');
select throws_ok($$ select pg_temp.remplacer((select difference from ind),
    ('[0:1]={' || (select un from ind) || ',' || (select trois from ind) || '}')::uuid[]) $$,
  'P0001', 'Ces deux chiffres ne se calculent pas ensemble.', 'un tableau qui ne commence pas à 1 est refusé');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind), null]) $$,
  '42501', 'Cet élément n''existe pas ou vous n''y avez pas accès.', 'un chiffre manquant est refusé');
select throws_ok($$ select pg_temp.remplacer((select part from ind), array[(select un from ind), (select dim from ind), (select trois from ind)]) $$,
  'P0001', 'Ces deux chiffres ne se calculent pas ensemble.', 'un comptage d''événements ne se remplace pas par un chiffre');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind), (select ailleurs from ind)]) $$,
  'P0001', 'Ces deux chiffres ne se calculent pas ensemble.', 'un chiffre d''un autre ministère est refusé');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind), (select sensible from ind)]) $$,
  'P0001', 'Un indicateur sensible n''entre dans aucun calcul.', 'un chiffre sensible est refusé');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind), (select dim from ind)]) $$,
  'P0001', 'Ces deux chiffres ne se calculent pas ensemble.', 'un autre rythme est refusé');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind), (select euros from ind)]) $$,
  'P0001', 'Ces deux chiffres ne se calculent pas ensemble.', 'un autre type de nombre est refusé');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind), (select evolution from ind)]) $$,
  'P0001', 'Ces deux chiffres ne se calculent pas ensemble.', 'un calcul ne sert pas de chiffre');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind), (select un from ind)]) $$,
  'P0001', 'Un calcul se fait sur des chiffres distincts.', 'deux fois le même chiffre est refusé');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind), (select trois from ind)], 'Essai R part') $$,
  'P0001', 'Cette fiche a déjà « Essai R part ».', 'un nom déjà pris est refusé');
select throws_ok($$ select pg_temp.remplacer((select un from ind), array[(select trois from ind)]) $$,
  '42501', 'Cet élément n''existe pas ou vous n''y avez pas accès.', 'un indicateur saisi n''est pas un calcul');

-- 3. Le geste
select lives_ok($$ select pg_temp.remplacer((select difference from ind), array[(select trois from ind), (select deux from ind)], 'Essai R différence') $$,
  'une différence se remplace, avec le même nom');
select lives_ok($$ select pg_temp.remplacer((select part from ind), array[(select trois from ind), (select dim2 from ind), null], 'Essai R part neuve') $$,
  'une part décalée avec un comptage se remplace');
select throws_ok($$ select pg_temp.remplacer((select difference from ind), array[(select un from ind), (select deux from ind)]) $$,
  '42501', 'Cet élément n''existe pas ou vous n''y avez pas accès.', 'un calcul déjà remplacé ne se remplace plus');
select tests.deconnecter();
select lives_ok('set constraints all immediate', 'les termes et les remplacements sont complets');

select results_eq($$
  select a.retrait_motif, n.calcul, n.nature, n.unite, n.part, n.etat, n.origine, n.ordre::int
    from public.indicateur a join public.indicateur n on n.remplace_id = a.id
   where a.id in ((select difference from ind), (select part from ind)) order by n.calcul
$$, $$ values ('remplace'::text, 'difference'::text, 'mois'::text, 'nombre'::text, false, 'actif'::text, 'eglise'::text, 13),
              ('remplace', 'taux', 'mois', 'nombre', true, 'actif', 'eglise', 13) $$,
  'le remplaçant garde la sorte, le rythme, l''unité, la part et la place');
select results_eq($$
  select t.ordre::int, t.role, t.source_id, t.comptage, t.agregat, t.decalage::int
    from public.indicateur_terme t join public.indicateur n on n.id = t.calcul_id
   where n.remplace_id = (select part from ind) order by t.ordre
$$, $$ select 1, 'haut'::text, i.trois, null::text, 'periode'::text, 0 from ind i
       union all select 2, 'bas', i.dim2, null, 'somme_dimanches_du_mois', 1 from ind i
       union all select 3, 'bas', null, 'realises', 'periode', 0 from ind i $$,
  'chaque terme garde son rôle, son agrégat, son décalage et son comptage');
select is((select count(*)::int from public.journal j join public.indicateur n on n.id = j.cible_id
            where j.action = 'indicateur_cree' and n.remplace_id in ((select difference from ind), (select part from ind))
              and j.compte = (select tech from ctx) and not (j.detail ? 'libelle')),
  2, 'une ligne de journal par remplacement, sans le nom');

select * from finish();
rollback;

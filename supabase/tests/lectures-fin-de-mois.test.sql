-- Fin de mois, série de l'église et sessions lues (étape 4 bis, lot L4, X12 à X14 ;
-- docs/decisions.md, T82) : v_stock_mois, v_serie_eglise et les colonnes de sessions de
-- v_indicateur_suivi, puis la matrice des droits des deux vues (tests.verifier_matrice).
--
-- Les dates partent du mois courant (heure de Paris) : m1 est le dernier mois fini, au rang 12. La
-- série de l'église se compare à elle-même avant et après les saisies d'essai : le test ne dépend
-- pas du jeu d'exemple.
begin;

create temp table ctx as
select tests.compte('Berger') as berger,
       tests.compte('Administration de l''église') as admin,
       private.mois_courant() as mc,
       private.dimanche_reference() as ref,
       (private.mois_courant() - interval '1 month')::date as m1,
       (private.mois_courant() - interval '2 months')::date as m2,
       (private.mois_courant() - interval '3 months')::date as m3,
       (private.mois_courant() - interval '4 months')::date as m4;
grant select on ctx to authenticated, anon;

-- Série de l'église avant les ministères d'essai.
create temp table avant as
select x.*
  from jsonb_to_recordset(tests.lire((select berger from ctx), 'aal2',
         $$ select code, rang, total, nb_saisis, nb_attendus from public.v_serie_eglise $$))
       as x(code text, rang integer, total bigint, nb_saisis integer, nb_attendus integer);
grant select on avant to authenticated;

-- Deux ministères créés il y a deux ans ; le second est désactivé le 15 du dernier mois fini.
select tests.creer_ministere('Essai fin de mois');
select tests.creer_ministere('Essai parti');
update public.ministere set cree_le = now() - interval '2 years' where nom in ('Essai fin de mois', 'Essai parti');
select tests.creer_compte('essai-fin-de-mois@exemple.test', 'ministere', tests.ministere('Essai fin de mois'));

alter table ctx add column m uuid, add column parti uuid, add column moi uuid;
update ctx set m = tests.ministere('Essai fin de mois'), parti = tests.ministere('Essai parti'),
               moi = (select c.user_id from public.compte c where c.ministere_id = tests.ministere('Essai fin de mois'));

create function pg_temp.ind(p_libelle text, p_nature text default 'a_ce_jour', p_etat text default 'actif',
                            p_sessions boolean default false, p_calcul text default null,
                            p_cree timestamptz default now() - interval '2 years')
returns uuid language sql as $$
  insert into public.indicateur (libelle, definition, nature, ministere_id, cree_le, texte_le, etat, origine,
                                 libelle_sessions, calcul)
  select p_libelle, 'Définition d''essai du lot L4.', p_nature, ctx.m, p_cree,
         p_cree, p_etat, case p_etat when 'en_attente' then 'ministere' else 'eglise' end,
         p_sessions, p_calcul
    from ctx
  returning id
$$;
create function pg_temp.saisir(p_indicateur uuid, p_ministere uuid, p_date date, p_valeur integer,
                               p_le timestamptz default now() - interval '1 hour')
returns void language sql as $$
  insert into public.mesure (indicateur_id, ministere_id, date_ref, valeur, saisi_le, saisi_par)
  select p_indicateur, p_ministere, p_date, p_valeur, p_le, (select moi from ctx)
$$;

create temp table ind as
select pg_temp.ind('Essai F stock') as stock,
       pg_temp.ind('Essai F ancien relevé') as ancien,
       pg_temp.ind('Essai F retiré') as retire,
       pg_temp.ind('Essai F refusé', p_etat => 'en_attente') as refuse,
       pg_temp.ind('Essai F à valider', p_etat => 'en_attente') as attente,
       pg_temp.ind('Essai F évolution', 'mois', p_calcul => 'evolution') as evo,
       pg_temp.ind('Essai F séances', 'dimanche', p_sessions => true) as seances,
       pg_temp.ind('Essai F séances récentes', 'dimanche', p_sessions => true,
                   p_cree => ((select m1 + 14 from ctx)::timestamp at time zone 'Europe/Paris')) as recentes,
       pg_temp.ind('Essai F dimanche simple', 'dimanche') as simple,
       (select i.id from public.indicateur i where i.code = 'actifs') as actifs;
insert into public.indicateur_terme (calcul_id, ordre, role, source_id, agregat)
select evo, 1, 'terme', stock, 'fin_de_mois' from ind;
grant select on ind to authenticated, anon;

-- stock : 10 puis 12 en m3 ; 20 le dernier jour de m2 ; 30 le 1er de m1 ; 99 dans le mois en cours.
select pg_temp.saisir(stock, m, m3 + 3, 10), pg_temp.saisir(stock, m, m3 + 9, 11, now() - interval '3 hours'),
       pg_temp.saisir(stock, m, m3 + 9, 12, now() - interval '2 hours'),
       pg_temp.saisir(stock, m, m1 - 1, 20), pg_temp.saisir(stock, m, m1, 30), pg_temp.saisir(stock, m, mc, 99)
  from ind, ctx;
select pg_temp.saisir(ancien, m, m3, 5), pg_temp.saisir(retire, m, m3, 7),
       pg_temp.saisir(refuse, m, m3, 8), pg_temp.saisir(attente, m, m3, 9) from ind, ctx;
update public.indicateur set etat = 'retire', retrait_motif = 'plus_suivi',
       retire_le = ((select m1 + 10 from ctx)::timestamp at time zone 'Europe/Paris')
 where id = (select retire from ind);
update public.indicateur set etat = 'retire', retrait_motif = 'refuse' where id = (select refuse from ind);

-- STARs actifs : 10 en m2, 15 le dernier jour de m1, 77 dans le mois en cours ; 20 en m3 pour le
-- ministère parti.
select pg_temp.saisir(actifs, m, m2 + 4, 10), pg_temp.saisir(actifs, m, mc - 1, 15), pg_temp.saisir(actifs, m, mc, 77),
       pg_temp.saisir(actifs, parti, m3 + 4, 20) from ind, ctx;
update public.ministere set desactive_le = ((select m1 + 14 from ctx)::timestamp at time zone 'Europe/Paris')
 where id = (select parti from ctx);

-- Séances du dernier mois fini : un dimanche à 0, deux au-dessus, les autres non saisis. Mois en
-- cours : le dimanche de référence, s'il en fait partie.
select pg_temp.saisir(i.id, ctx.m, private.periode_de('dimanche', ctx.m1) + 7 * v.n, v.valeur)
  from ctx, (select seances as id from ind union all select simple from ind) as i, (values (0, 0), (1, 5), (2, 6)) as v(n, valeur);
select pg_temp.saisir(ind.recentes, ctx.m, private.periode_de('dimanche', ctx.m1 + 14) + 7, 3) from ind, ctx;
select pg_temp.saisir(ind.seances, ctx.m, ctx.ref, 4) from ind, ctx where ctx.ref >= ctx.mc;

create temp table profil (ordre integer primary key, nom text not null unique, compte uuid, sorte text not null);
insert into profil (ordre, nom, compte, sorte)
select 1, 'ministère porteur', moi, 'porteur' from ctx
union all select 2, 'ministère Communication', tests.compte('Ministère Communication'), 'autre'
union all select 3, 'ministère Coordination', tests.compte('Ministère Coordination'), 'autre'
union all select 4, 'berger', tests.compte('Berger'), 'lecteur'
union all select 5, 'conseil', tests.compte('Conseil, compte 1'), 'lecteur'
union all select 6, 'administration', tests.compte('Administration de l''église'), 'admin'
union all select 7, 'EJP Tech', tests.compte('EJP Tech, compte 1'), 'lecteur';

-- v_stock_mois : cinq « à ce jour » lisibles (stock, ancien, retiré, et les deux communs), 12 mois.
create temp table objet (rang integer primary key, objet text not null, requete text not null,
                         porteur text not null, autre text not null, lecteur text not null, admin text not null);
insert into objet values
  (1, 'v_stock_mois', 'select 1 from public.v_stock_mois where ministere_id = (select m from ctx)', '60', '0', '60', '0'),
  (2, 'v_stock_mois (ministère parti)', 'select 1 from public.v_stock_mois where ministere_id = (select parti from ctx)',
   '0', '0', '24', '0'),
  (3, 'v_serie_eglise', 'select 1 from public.v_serie_eglise', '24', '24', '24', '24'),
  (4, 'v_serie_eglise (total du dernier mois)',
   'select 1 from public.v_serie_eglise where code = ''actifs'' and rang = 12 and total >= 15', '1', '1', '1', '1'),
  (5, 'v_indicateur_suivi (sessions)',
   'select 1 from public.v_indicateur_suivi where indicateur_id = (select seances from ind) and sessions_mois = 2',
   '1', '0', '1', '0');
create temp table matrice as
select row_number() over (order by o.rang, p.ordre) as rang, p.nom as profil, o.objet, 'lire'::text as action,
       'aal2'::text as aal,
       case p.sorte when 'porteur' then o.porteur when 'autre' then o.autre when 'lecteur' then o.lecteur else o.admin end as attendu,
       o.requete
  from objet o cross join profil p;

select plan(22 +tests.nombre_essais($$ select profil, objet, action, aal, attendu, requete from matrice order by rang $$,
                                     $$ select nom, compte from profil $$, true));

select lives_ok($$ set constraints all immediate $$, 'les données d''essai respectent les contraintes');
set constraints all deferred;

-- 1. Colonnes
select results_eq($$
  select a.attname::text collate "default", format_type(a.atttypid, a.atttypmod) collate "default"
    from pg_attribute a where a.attrelid = 'public.v_stock_mois'::regclass and a.attnum > 0 order by a.attnum
$$, $$ values ('indicateur_id', 'uuid'), ('ministere_id', 'uuid'), ('periode', 'date'), ('rang', 'smallint'),
              ('valeur', 'integer'), ('releve_le', 'date'), ('complete', 'boolean') $$, 'v_stock_mois : colonnes et types');
select results_eq($$
  select a.attname::text collate "default", format_type(a.atttypid, a.atttypmod) collate "default"
    from pg_attribute a where a.attrelid = 'public.v_serie_eglise'::regclass and a.attnum > 0 order by a.attnum
$$, $$ values ('indicateur_id', 'uuid'), ('code', 'text'), ('periode', 'date'), ('rang', 'smallint'),
              ('total', 'bigint'), ('nb_saisis', 'integer'), ('nb_attendus', 'integer') $$, 'v_serie_eglise : colonnes et types');

-- 2. v_stock_mois, lue par le berger
select tests.se_connecter((select berger from ctx), 'aal2');
select results_eq($$
  select rang::int, periode, valeur, releve_le, complete from public.v_stock_mois
   where indicateur_id = (select stock from ind) and rang >= 9 order by rang
$$, $$ select 9, m4, null::int, null::date, false from ctx
       union all select 10, m3, 12, m3 + 9, true from ctx
       union all select 11, m2, 20, m1 - 1, true from ctx
       union all select 12, m1, 30, m1, (mc - 1) - m1 <= 30 from ctx order by 1 $$,
  'trou avant la première saisie, correction du même jour, dernier jour du mois, 1er du mois suivant ; le mois en cours n''est pas lu');
select is((select count(*)::int from public.v_stock_mois where indicateur_id = (select stock from ind) and valeur is null), 9,
  'neuf mois sans saisie : neuf trous, jamais 0');
select results_eq($$
  select rang::int, valeur, complete from public.v_stock_mois
   where indicateur_id = (select ancien from ind) and rang >= 10 order by rang
$$, $$ values (10, 5, true), (11, 5, false), (12, 5, false) $$,
  'mois sans nouveau relevé : la dernière valeur, cercle vide au-delà de 30 jours');
select results_eq($$
  select rang::int, valeur from public.v_stock_mois where indicateur_id = (select retire from ind) and rang >= 10 order by rang
$$, $$ values (10, 7), (11, 7), (12, null::int) $$, 'indicateur retiré : trou dès le mois de son retrait');
select is_empty($$
  select 1 from public.v_stock_mois where indicateur_id in ((select refuse from ind), (select attente from ind))
$$, 'un ajout refusé ou à valider n''a pas de courbe (T30)');
select is_empty($$
  select 1 from public.v_stock_mois s join public.indicateur i on i.id = s.indicateur_id
   where i.sensible or i.calcul is not null or i.nature <> 'a_ce_jour'
$$, 'ni sensible, ni calcul, ni chiffre du dimanche ou du mois');
select results_eq($$
  select c.haut::int, c.bas::int from public.v_calcul c where c.indicateur_id = (select evo from ind)
$$, $$
  select max(s.valeur) filter (where s.rang = 12), max(s.valeur) filter (where s.rang = 11)
    from public.v_stock_mois s where s.indicateur_id = (select stock from ind)
$$, 'même lecture que « fin de mois » dans v_calcul');
select results_eq($$
  select rang::int, valeur from public.v_stock_mois
   where indicateur_id = (select actifs from ind) and ministere_id = (select parti from ctx) and rang >= 10 order by rang
$$, $$ values (10, 20), (11, 20), (12, null::int) $$, 'ministère désactivé : trou dès le mois de son départ');

-- 3. v_serie_eglise : la différence avec la série d'avant les essais
select results_eq($$
  select s.rang::int, coalesce(s.total, 0) - coalesce(a.total, 0), s.nb_saisis - a.nb_saisis, s.nb_attendus - a.nb_attendus
    from public.v_serie_eglise s join avant a on a.code = s.code and a.rang = s.rang
   where s.code = 'actifs' and s.rang >= 9 order by s.rang
$$, $$ values (9, 0::bigint, 0, 2), (10, 20::bigint, 1, 2), (11, 30::bigint, 2, 2), (12, 15::bigint, 1, 1) $$,
  'total et complétude mois par mois ; un ministère parti reste dans les mois où il était actif');
select results_eq($$
  select distinct s.nb_saisis - a.nb_saisis, coalesce(s.total, 0) - coalesce(a.total, 0)
    from public.v_serie_eglise s join avant a on a.code = s.code and a.rang = s.rang where s.code = 'en_fij'
$$, $$ values (0, 0::bigint) $$, 'un ministère qui n''a pas saisi manque à la complétude, sans changer le total');
select is_empty($$ select 1 from public.v_serie_eglise where (total is null) <> (nb_saisis = 0) $$,
  'aucune saisie : total null, jamais 0');
select results_eq($$ select distinct code from public.v_serie_eglise order by code $$,
  $$ values ('actifs'), ('en_fij') $$, 'les communs « à ce jour » seulement');

-- 4. Sessions lues
select results_eq($$
  select sessions_mois, sessions_mois_saisis, sessions_mois_attendus, sessions_mois_en_cours
    from public.v_indicateur_suivi where indicateur_id = (select seances from ind)
$$, $$
  select 2, 3, (select count(*)::int from generate_series(m1::timestamp, (mc - 1)::timestamp, interval '1 day') as j
                 where extract(isodow from j) = 7), case when ref >= mc then 1 end from ctx
$$, 'sessions : dimanches au-dessus de 0, un 0 est saisi sans être une session, un dimanche manquant se voit');
select results_eq($$
  select sessions_mois, sessions_mois_saisis, sessions_mois_attendus
    from public.v_indicateur_suivi where indicateur_id = (select recentes from ind)
$$, $$
  select 1, 1, (select count(*)::int from generate_series((m1 + 14)::timestamp, (mc - 1)::timestamp, interval '1 day') as j
                 where extract(isodow from j) = 7) from ctx
$$, 'indicateur ajouté en cours de mois : les dimanches d''avant son ajout ne sont pas attendus');
select results_eq($$
  select sessions_mois, sessions_mois_saisis, sessions_mois_attendus, sessions_mois_en_cours
    from public.v_indicateur_suivi where indicateur_id = (select simple from ind)
$$, $$ values (null::int, null::int, null::int, null::int) $$, 'sans le drapeau : aucune session');
select tests.se_connecter((select admin from ctx), 'aal2');
select results_eq($$
  select sessions_mois, sessions_mois_saisis from public.v_indicateur_suivi where indicateur_id = (select seances from ind)
$$, $$ values (null::int, null::int) $$, 'administration : la ligne, sans les sessions');
select tests.deconnecter();

-- 5. Dates à l'heure de Paris, droits
select ok(position('current_date' in lower(pg_get_viewdef('public.v_stock_mois'::regclass))) = 0
          and position('current_date' in lower(pg_get_viewdef('public.v_serie_eglise'::regclass))) = 0,
  'aucune lecture n''utilise current_date');
select * from tests.verifier_matrice(
  $$ select profil, objet, action, aal, attendu, requete from matrice order by rang $$,
  $$ select nom, compte from profil $$, true);

update public.compte set desactive_le = now() where user_id = (select moi from ctx);
select is(tests.compter((select moi from ctx), 'aal2', 'select 1 from public.v_stock_mois'), 0,
  'compte inactif : aucune fin de mois');
select is(tests.compter((select moi from ctx), 'aal2', 'select 1 from public.v_serie_eglise'), 0,
  'compte inactif : aucune série de l''église');

select * from finish();
rollback;

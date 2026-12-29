-- Calculs étendus de v_calcul (étape 4 bis, lot L1, X9 ; docs/decisions.md, T81) : différence,
-- écart d'heures en minutes, somme, évolution, somme des dimanches du mois, décalage, fin de mois
-- et comptages d'événements ; raisons du « Non calculé » et période qui manque ; lecteurs.
--
-- Les dates partent du mois courant et du dimanche de référence (heure de Paris). Les attendus de
-- l'année se calculent selon les mois d'essai qui tombent dans l'année en cours : le test reste
-- juste en janvier et en février.
begin;

select plan(27);

select tests.creer_ministere('Essai étendus');
update public.ministere set cree_le = now() - interval '2 years' where nom = 'Essai étendus';
select tests.creer_compte('essai-etendus@exemple.test', 'ministere', tests.ministere('Essai étendus'));

create temp table ctx as
select tests.ministere('Essai étendus') as m,
       tests.ministere('Coordination') as coo_m,
       (select c.user_id from public.compte c where c.ministere_id = tests.ministere('Essai étendus')) as moi,
       tests.compte('Berger') as berger,
       tests.compte('Administration de l''église') as admin,
       tests.compte('Ministère Coordination') as coo,
       private.dimanche_reference() as ref,
       (private.mois_courant() - interval '1 month')::date as m1,
       (private.mois_courant() - interval '2 months')::date as m2,
       (private.mois_courant() - interval '3 months')::date as m3,
       make_date(extract(year from private.aujourdhui())::integer, 1, 1) as janvier;
grant select on ctx to authenticated;

create function pg_temp.ind(p_libelle text, p_nature text, p_unite text default 'nombre', p_calcul text default null,
                            p_ministere uuid default null)
returns uuid language sql as $$
  insert into public.indicateur (libelle, definition, nature, unite, ministere_id, cree_le, texte_le, etat, origine, calcul)
  select p_libelle, 'Définition d''essai du lot L1.', p_nature, p_unite, coalesce(p_ministere, ctx.m),
         now() - interval '2 years', now() - interval '2 years', 'actif', 'eglise', p_calcul
    from ctx
  returning id
$$;
create function pg_temp.saisir(p_indicateur uuid, p_date date, p_valeur integer) returns void language sql as $$
  insert into public.mesure (indicateur_id, ministere_id, date_ref, valeur, saisi_le, saisi_par)
  select p_indicateur, i.ministere_id, p_date, p_valeur, now() - interval '1 hour', (select moi from ctx)
    from public.indicateur i where i.id = p_indicateur
$$;
create function pg_temp.terme(p_calcul uuid, p_ordre integer, p_role text, p_source uuid,
                              p_agregat text default 'periode', p_decalage integer default 0, p_comptage text default null)
returns void language sql as $$
  insert into public.indicateur_terme (calcul_id, ordre, role, source_id, comptage, agregat, decalage)
  values (p_calcul, p_ordre, p_role, p_source, p_comptage, p_agregat, p_decalage)
$$;

-- Sources
create temp table ind as
select pg_temp.ind('Essai E a', 'mois') as a,
       pg_temp.ind('Essai E b', 'mois') as b,
       pg_temp.ind('Essai E nul puis un', 'mois') as z,
       pg_temp.ind('Essai E un mois', 'mois') as seul,
       pg_temp.ind('Essai E dimanche', 'dimanche') as dim,
       pg_temp.ind('Essai E début', 'dimanche', 'heure') as debut,
       pg_temp.ind('Essai E prévue', 'a_ce_jour', 'heure') as prevue,
       pg_temp.ind('Essai E stock', 'a_ce_jour') as stock;
-- Calculs
alter table ind add column diff uuid, add column retard uuid, add column somme uuid, add column evo uuid,
  add column evo_z uuid, add column evo_seul uuid, add column evo_dim uuid, add column evo_stock uuid,
  add column t_mois uuid, add column t_avant uuid, add column comptage uuid;
update ind set
  diff = pg_temp.ind('Essai E différence', 'mois', p_calcul => 'difference'),
  retard = pg_temp.ind('Essai E retard', 'dimanche', p_calcul => 'difference'),
  somme = pg_temp.ind('Essai E somme', 'mois', p_calcul => 'somme'),
  evo = pg_temp.ind('Essai E évolution', 'mois', p_calcul => 'evolution'),
  evo_z = pg_temp.ind('Essai E évolution de zéro', 'mois', p_calcul => 'evolution'),
  evo_seul = pg_temp.ind('Essai E évolution sans départ', 'mois', p_calcul => 'evolution'),
  evo_dim = pg_temp.ind('Essai E évolution du dimanche', 'dimanche', p_calcul => 'evolution'),
  evo_stock = pg_temp.ind('Essai E évolution du stock', 'mois', p_calcul => 'evolution'),
  t_mois = pg_temp.ind('Essai E taux des dimanches', 'mois', p_calcul => 'taux'),
  t_avant = pg_temp.ind('Essai E taux des dimanches d''avant', 'mois', p_calcul => 'taux'),
  comptage = pg_temp.ind('Essai E comptage', 'mois', p_calcul => 'taux');
select pg_temp.terme(diff, 1, 'plus', a), pg_temp.terme(diff, 2, 'moins', b),
       pg_temp.terme(retard, 1, 'plus', debut), pg_temp.terme(retard, 2, 'moins', prevue),
       pg_temp.terme(somme, 1, 'terme', a), pg_temp.terme(somme, 2, 'terme', b), pg_temp.terme(somme, 3, 'terme', z),
       pg_temp.terme(evo, 1, 'terme', a),
       pg_temp.terme(evo_z, 1, 'terme', z),
       pg_temp.terme(evo_seul, 1, 'terme', seul),
       pg_temp.terme(evo_dim, 1, 'terme', dim),
       pg_temp.terme(evo_stock, 1, 'terme', stock, 'fin_de_mois'),
       pg_temp.terme(t_mois, 1, 'haut', a), pg_temp.terme(t_mois, 2, 'bas', dim, 'somme_dimanches_du_mois'),
       pg_temp.terme(t_avant, 1, 'haut', a), pg_temp.terme(t_avant, 2, 'bas', dim, 'somme_dimanches_du_mois', 1),
       pg_temp.terme(comptage, 1, 'haut', null, p_comptage => 'realises'),
       pg_temp.terme(comptage, 2, 'bas', null, p_comptage => 'prevus')
  from ind;
grant select on ind to authenticated;

-- Saisies. a : 6, 8, 12 (m3, m2, m1) ; b : 5 en m1, 10 en m2 ; z : 0 puis 3 ; seul : m1.
select pg_temp.saisir(a, m3, 6), pg_temp.saisir(a, m2, 8), pg_temp.saisir(a, m1, 12),
       pg_temp.saisir(b, m2, 10), pg_temp.saisir(b, m1, 5),
       pg_temp.saisir(z, m2, 0), pg_temp.saisir(z, m1, 3),
       pg_temp.saisir(seul, m1, 4) from ind, ctx;
-- Dimanches : 5 chaque dimanche de m1 ; en m2, 4 chaque dimanche sauf les deux premiers. Puis les
-- deux derniers dimanches (corrections, ou saisies du mois en cours) : 7 puis 9.
select pg_temp.saisir((select dim from ind), d::date, 5)
  from ctx, generate_series(private.periode_de('dimanche', m1)::timestamp, private.fin_periode('mois', m1)::timestamp, '7 days') d
 where d::date < ref - 7;
select pg_temp.saisir((select dim from ind), d::date, 4)
  from ctx, generate_series(private.periode_de('dimanche', m2)::timestamp + interval '14 days',
                            private.fin_periode('mois', m2)::timestamp, '7 days') d;
select pg_temp.saisir(dim, ref - 7, 7), pg_temp.saisir(dim, ref, 9) from ind, ctx;
-- Culte : prévu à 10 h (600), début à 10 h 07 puis 9 h 57.
select pg_temp.saisir(prevue, ref - 30, 600), pg_temp.saisir(debut, ref - 7, 607), pg_temp.saisir(debut, ref, 597) from ind, ctx;
-- Stock « à ce jour » : 100 pendant m2, 130 pendant m1, 500 dans le mois en cours (pas lu).
select pg_temp.saisir(stock, m2 + 4, 100), pg_temp.saisir(stock, m1 + 20, 130),
       pg_temp.saisir(stock, private.mois_courant(), 500) from ind, ctx;

select lives_ok($$ set constraints all immediate $$, 'tous les calculs d''essai ont leurs termes');
set constraints all deferred;

select tests.se_connecter((select berger from ctx), 'aal2');

-- 1. Différence et somme
select results_eq($$
  select haut::int, bas::int, resultat, en_minutes, non_calcule_raison from public.v_calcul where indicateur_id = (select diff from ind)
$$, $$ values (12, 5, 7::numeric, false, null::text) $$, 'différence : 12 moins 5 = 7');
select results_eq($$
  select annee_resultat, annee_nb_periodes from public.v_calcul where indicateur_id = (select diff from ind)
$$, $$ select case when m1 >= janvier then 7 + case when m2 >= janvier then -2 else 0 end end::numeric,
              (m1 >= janvier)::int + (m2 >= janvier)::int from ctx $$,
  'différence sur l''année : la somme des mois complets, un mois négatif compris');
select results_eq($$
  select haut::int, bas, resultat, non_calcule_raison from public.v_calcul where indicateur_id = (select somme from ind)
$$, $$ values (20, null::bigint, 20::numeric, null::text) $$, 'somme de trois termes : 12 + 5 + 3 = 20');

-- 2. Écart d'heures
select results_eq($$
  select resultat, en_minutes, annee_haut, annee_bas from public.v_calcul where indicateur_id = (select retard from ind)
$$, $$ values (-3::numeric, true, null::bigint, null::bigint) $$, 'culte commencé 3 minutes en avance : -3, en minutes');
select is((select round(annee_resultat) from public.v_calcul where indicateur_id = (select retard from ind)),
  (select case when ref - 7 >= janvier then 2 when ref >= janvier then -3 end::numeric from ctx),
  'sur l''année : la moyenne des écarts (+7 et -3 : 2 minutes), pas leur somme');

-- 3. Évolution
select results_eq($$
  select haut::int, bas::int, resultat, ecart_pct from public.v_calcul where indicateur_id = (select evo from ind)
$$, $$ values (12, 8, 4::numeric, 50::numeric) $$, 'évolution : 12 après 8, soit +4 et +50 %');
select results_eq($$
  select annee_depart, annee_resultat, annee_ecart_pct, annee_nb_periodes from public.v_calcul
   where indicateur_id = (select evo from ind)
$$, $$ select case when m3 >= janvier then m3 when m2 >= janvier then m2 end,
              case when m3 >= janvier then 6 when m2 >= janvier then 4 end::numeric,
              case when m3 >= janvier then 100 when m2 >= janvier then 50 end::numeric, null::int from ctx $$,
  'depuis la première période de l''année qui a une valeur, avec son nom');
select results_eq($$
  select resultat, ecart_pct, non_calcule_raison from public.v_calcul where indicateur_id = (select evo_z from ind)
$$, $$ values (3::numeric, null::numeric, null::text) $$, 'période précédente à 0 : l''écart en nombre, sans pourcentage');
select results_eq($$
  select haut::int, resultat, non_calcule_raison, non_calcule_source_id, non_calcule_periode
    from public.v_calcul where indicateur_id = (select evo_seul from ind)
$$, $$ select 4, null::numeric, 'precedent_non_saisi'::text, seul, m2 from ind, ctx $$,
  'période précédente non saisie : « Non calculé », avec le mois qui manque');
select results_eq($$
  select periode, haut::int, bas::int, resultat, annee_depart, annee_resultat from public.v_calcul
   where indicateur_id = (select evo_dim from ind)
$$, $$ select ref, 9, 7, 2::numeric, null::date, null::numeric from ctx $$,
  'évolution du dimanche : l''écart au dimanche précédent seulement');
select results_eq($$
  select haut::int, bas::int, resultat, ecart_pct from public.v_calcul where indicateur_id = (select evo_stock from ind)
$$, $$ values (130, 100, 30::numeric, 30::numeric) $$, 'fin de mois : la valeur en vigueur le dernier jour de chaque mois');

-- 4. Somme des dimanches du mois et décalage
select results_eq($$
  select haut::int, bas::int, non_calcule_raison from public.v_calcul where indicateur_id = (select t_mois from ind)
$$, $$ select 12, (select sum(case when d::date = ref then 9 when d::date = ref - 7 then 7 else 5 end)::int
                     from generate_series(private.periode_de('dimanche', m1)::timestamp,
                                          private.fin_periode('mois', m1)::timestamp, '7 days') d), null::text from ctx $$,
  'bas : la somme de tous les dimanches du mois');
select results_eq($$
  select bas, resultat, non_calcule_raison, non_calcule_source_id, non_calcule_periode
    from public.v_calcul where indicateur_id = (select t_avant from ind)
$$, $$ select null::bigint, null::numeric, 'source_non_saisie'::text, dim, private.periode_de('dimanche', m2) from ind, ctx $$,
  'un dimanche manque au mois d''avant : « Non calculé », avec le premier dimanche manquant');

-- 5. Comptages d'événements : Coordination seulement
select is((select count(*)::int from public.v_calcul where indicateur_id = (select comptage from ind)), 0,
  'un autre ministère n''a pas de calcul sur les événements de l''église');
select ok((select count(*) from private.comptages_eglise_calcul()) > 0, 'le berger lit les comptages de l''église');
select is(
  (select c.haut::int from public.v_calcul c join public.indicateur i on i.id = c.indicateur_id
    where i.modele_code = 'coordination_taux_de_realisation_des_evenements' and i.ministere_id = (select coo_m from ctx)),
  coalesce((select e.realises from public.evenements_eglise_mois() e where e.mois = (select m1 from ctx)), 0),
  'taux de réalisation : le haut est le nombre d''événements réalisés de l''église');
select is(
  (select c.bas::int from public.v_calcul c join public.indicateur i on i.id = c.indicateur_id
    where i.modele_code = 'coordination_taux_de_realisation_des_evenements' and i.ministere_id = (select coo_m from ctx)),
  coalesce((select e.realises + e.annules + e.passes_sans_etat_final from public.evenements_eglise_mois() e
             where e.mois = (select m1 from ctx)), 0),
  'taux de réalisation : le bas ajoute les annulés et les passés sans état final');
select tests.deconnecter();

-- 6. Lecteurs
select tests.se_connecter((select coo from ctx), 'aal2');
select ok((select count(*) from private.comptages_eglise_calcul()) > 0, 'Coordination lit les comptages de l''église');
select is((select count(*)::int from public.v_calcul where ministere_id = (select m from ctx)), 0,
  'Coordination ne lit pas les calculs d''un autre ministère');
select tests.se_connecter((select moi from ctx), 'aal2');
select is((select count(*)::int from private.comptages_eglise_calcul()), 0,
  'un autre ministère ne lit aucun comptage de l''église, sans erreur');
select is((select resultat from public.v_calcul where indicateur_id = (select evo from ind)), 4::numeric,
  'le ministère lit ses propres calculs étendus');
select tests.se_connecter((select admin from ctx), 'aal2');
select results_eq($$
  select count(*)::int, count(haut)::int + count(bas)::int + count(resultat)::int + count(annee_resultat)::int
         + count(ecart_pct)::int + count(annee_ecart_pct)::int + count(annee_depart)::int
         + count(non_calcule_raison)::int + count(non_calcule_periode)::int
    from public.v_calcul where ministere_id = (select m from ctx)
$$, $$ values (10, 0) $$, 'administration : les lignes, sans valeur, sans raison et sans départ');
select tests.se_connecter((select berger from ctx), 'aal1');
select is((select count(*)::int from private.comptages_eglise_calcul()) + (select count(*)::int from public.v_calcul), 0,
  'sans second facteur : rien');
select tests.deconnecter();

-- 7. Le départ des comptages ignore un événement retiré (20261228140802_remplacer_calcul.sql)
insert into public.evenement (ministere_id, titre, saisi_le, saisi_par)
select c.m, 'Essai E ancien', timestamptz '2025-06-01 10:00:00+00', c.moi from ctx c;
insert into public.evenement_etat (evenement_id, date, statut, saisi_le, saisi_par)
select e.id, private.aujourdhui() + 40, 'valide', timestamptz '2025-06-01 10:00:00+00', c.moi
  from public.evenement e cross join ctx c where e.titre = 'Essai E ancien' and e.ministere_id = c.m;
select tests.se_connecter((select berger from ctx), 'aal2');
select is((select min(depuis) from private.comptages_eglise_calcul()), date '2025-06-01',
  'les comptages partent du plus ancien événement');
select tests.se_connecter((select moi from ctx), 'aal2');
select lives_ok($$ select public.retirer_evenement(e.id) from public.evenement e where e.titre = 'Essai E ancien' $$,
  'le ministère retire cet événement');
select tests.se_connecter((select berger from ctx), 'aal2');
select ok((select min(depuis) from private.comptages_eglise_calcul()) > date '2025-06-01',
  'un événement retiré ne recule plus le départ des comptages');
select tests.deconnecter();

select * from finish();
rollback;

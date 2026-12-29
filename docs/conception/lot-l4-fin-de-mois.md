# Lot L4 : fin de mois, série de l'église, sessions lues (X12 à X14)

Plan du 29 décembre 2026, validé le même jour par la personne responsable avec les quatre
recommandations (section 7 ; `docs/decisions.md`, T82). Sources :
`docs/plan-etape-4.md` (lot L4), `docs/conception/vague-1-decisions.md` (K7b, K15, K52a, K54b, X12 à
X14), `BRIEF.md` (règles 3, 12 et 13, matrice de la section 7), `docs/decisions.md` (P39, T81).

## 1. Ce que l'utilisateur verra

1. **Fiche d'un ministère** : chaque chiffre « à ce jour » (abonnés, badges actifs, inscrits, STARs
   actifs) gagne une petite courbe des 12 derniers mois finis. Aujourd'hui, sa case est vide.
2. **Fiche de MDS** : la ligne « STARs actifs de l'église » gagne la courbe du total de l'église, avec
   un cercle vide pour chaque mois où un ministère manque.
3. **Fiche de Prodiges Junior** : sous « Enfants présents », le nombre de sessions réalisées dans le
   mois, lu dans les saisies du dimanche.

Rien de nouveau à saisir, aucune table nouvelle. L3 (12 graphiques) lira ces séries.

## 2. Base : une migration `lectures_fin_de_mois`

Lecture seulement. Horodatage réel, après `20261228140802_remplacer_calcul.sql`.

### `v_stock_mois` (X12)

- Colonnes : `indicateur_id`, `ministere_id`, `periode` (1er du mois), `rang` (1 à 12), `valeur`,
  `releve_le` (jour de la saisie reprise), `complete`.
- Valeur : la dernière saisie faite au plus tard le dernier jour du mois, heure de Paris. C'est la
  lecture « fin de mois » de `v_calcul` : un test compare les deux.
- Lignes : les « à ce jour » propres à la fiche, et les communs « à ce jour » (`actifs`, `en_fij`) pour
  chaque ministère. Écartés : calcul, sensible, à valider, refusé, retiré pour confidentialité.
- Après un retrait ou une désactivation : trou.
- Lecteurs : le ministère pour sa fiche, le berger, le conseil et EJP Tech. Rien pour
  l'administration de l'église, un autre ministère, un compte inactif ni hors aal2.

### `v_serie_eglise` (X13)

- Colonnes : `indicateur_id`, `code`, `periode`, `rang`, `total`, `nb_saisis`, `nb_attendus`.
- Communs « à ce jour » seulement : `service` se lit par dimanche (`v_total_dimanche`), un total de
  fin de mois n'y a pas de sens.
- Attendus : les ministères actifs le dernier jour du mois. Un ministère désactivé depuis reste dans
  les mois où il était actif (règle 13). Aucune saisie : total `null`, jamais 0.
- Lecteurs : ceux de la vue de l'église (les cinq profils). Des totaux, jamais le nom d'un ministère.

### `v_indicateur_suivi` (X14)

- Quatre colonnes à la fin, les autres inchangées : `sessions_mois`, `sessions_mois_saisis` et
  `sessions_mois_attendus` (dernier mois fini), `sessions_mois_en_cours`. `null` si l'indicateur n'a pas `libelle_sessions`, et pour
  l'administration.
- Session : un dimanche du mois dont la valeur dépasse 0. Un dimanche saisi à 0 n'en est pas une ;
  un dimanche non saisi n'est pas compté, et la phrase dit combien de dimanches sont saisis.

Vues en `security_invoker`, GRANT à `authenticated` seul, rien pour `anon`.

## 3. Front

- `src/lib/base/indicateurs.ts` et `src/data/` : types, `lireStocksMois`, `lireSerieEglise`.
- `useFiche.ts` : la lecture des stocks va dans la fiche de chaque ministère ; celle de l'église
  seulement si la fiche a une ligne de référence (MDS).
- `construireFiche.ts` : courbes des « à ce jour », de « STARs actifs » et de la référence de
  l'église ; phrase des sessions. Le composant `Courbe` ne change pas.
- Équivalent texte : « En fin de mois, 12 derniers mois : sans saisie, 14, 18, ... », puis les mois incomplets ou
  repris d'un ancien relevé.
- Données d'exemple de la fiche, et jeu d'exemple `supabase/seed/40-indicateurs.sql` si besoin.

## 4. Tests

- pgTAP, nouveau `lectures-fin-de-mois.test.sql` : trou avant la première saisie ; saisie du dernier
  jour du mois et du 1er du mois suivant (la base date déjà un « à ce jour » à l'heure de Paris) ; deux saisies le même mois ; reprise d'un
  ancien relevé ; retrait et désactivation ; égalité avec `v_calcul` ; complétude mois par mois ;
  sessions avec un 0, un dimanche manquant, un indicateur ajouté en cours de mois.
- pgTAP, matrice des droits : cinq profils, autre ministère, compte inactif, aal1, `anon`.
  `structure.test.sql` : deux vues en plus.
- Vitest : construction des lignes, équivalent texte, fiche sans donnée. Parcours : fiche d'un
  ministère, de MDS et de Prodiges Junior en 1440, 834 et 390 px.
- `/verifier`, relectures `rls-auditor` et `ui-reviewer`, CI verte.

## 5. Ordre du travail

1. Migration et tests pgTAP, envoi de la branche, CI.
2. En parallèle : types, lectures et construction de la fiche, sur des données d'exemple.
3. Écran, captures, deux relectures, corrections.
4. Documents : BRIEF (sections 6 et 7), `decisions.md` (T82), `LISEZMOI.md`, libellés à valider.
5. Avec un accord écrit : export, migration, puis site. La migration passe **avant** le site, qui lit
   des colonnes nouvelles.

## 6. Risques

- **Peu d'historique** : les courbes partent des premières saisies. Avec un seul mois, il n'y aura
  qu'un point.
- **Un mois oublié ne se rattrape pas** : la base date un « à ce jour » du jour de sa saisie. D'où la
  réponse 1.
- **`v_indicateur_suivi` est réécrite** : c'est la vue centrale de la fiche. Ses colonnes actuelles
  gardent leur ordre et leur type, et les tests existants doivent passer sans changement.

## 7. Questions et réponses

1. **Mois sans nouveau relevé** : la dernière valeur connue est reprise, avec un cercle vide si elle a
   plus de 30 jours à la fin du mois.
2. **« STARs présents en FIJ »** : la courbe du pourcentage en fin de mois, sur la fiche.
3. **Écran « Cette semaine » du berger et du conseil** : inchangé. La courbe de l'église reste sur la
   fiche de MDS (la maquette 01 n'en montre pas à « STARs actifs »).
4. **Texte des sessions** : « Sessions réalisées en novembre : 4 (5 dimanches saisis sur 5) », puis
   « Décembre en cours : 3 sessions ».

## 8. Hors du lot

Les 12 graphiques (L3), la courbe du pourcentage FIJ de l'église, une saisie rétroactive des
« à ce jour », la création d'une différence, d'une somme ou d'une évolution à l'écran.

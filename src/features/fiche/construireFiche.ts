// Construction de la fiche d'un ministère (maquettes 04 et 12, lot E2) à partir des lignes lues
// dans la base (ou des lignes d'exemple de l'aperçu). Fonctions pures : aucune lecture, aucune
// date du navigateur. Le jour de Paris et le dimanche de référence viennent de `v_semaine`.
//
// Rien n'est recompté : les vues donnent les sommes de l'année, leur complétude et les calculs.
// Un sensible se lit exact par son ministère, le berger, le conseil et EJP Tech (P52) : ni
// « moins de 3 » ni répartition masquée. Seul le pourcentage FIJ d'un ministère se calcule ici,
// de ses deux dernières valeurs (BRIEF, règle 4 ; `pourcentageFij`).

import type { IndicateurCommun } from '@/data/eglise'
import type { MinistereFiche, PointsFiche, SensibleFiche } from '@/data/fiche'
import type { MinistereListe } from '@/data/ministeres'
import type { AuteurTraitement } from '@/data/pointsListe'
import type { LigneTable, LigneVue, NatureIndicateur, UniteIndicateur } from '@/lib/base'
import type {
  AidesLigne,
  CaseRepartition,
  CourbeFiche,
  DetailSensible,
  DonneesFiche,
  EcartFiche,
  LigneCommune,
  LigneIndicateurFiche,
  LigneRetiree,
  PointCourbeFiche,
  PointFiche,
  PrecisionFiche,
  ProfilFiche,
  RepartitionMois,
  SectionFiche,
  SommeFiche,
  TexteLibre,
  ValeurFiche,
} from '@/features/fiche/modeleFiche'
import {
  partAVerifier,
  sansPrefixeNonCalcule,
  TEXTE_MASQUE,
  TEXTES_FICHE,
  titrePrecision,
} from '@/features/fiche/textesFiche'
import {
  moisEnCoursSansSaisie,
  pasDeRepartition,
  TEXTES_VIDES_INDICATEURS,
  texteAjoutAValider,
} from '@/features/indicateurs/textesVides'
import { libelleCompletude, completude } from '@/lib/metier/completude'
import {
  ajouterJours,
  formaterJourCourt,
  formaterJourSemaineTitre,
  jourDeParis,
  joursEntre,
  nomDuMois,
} from '@/lib/metier/dates'
import type { DateIso } from '@/lib/metier/dates'
import { ecartMinistere } from '@/lib/metier/ecarts'
import type { Comparaison } from '@/lib/metier/ecarts'
import { fraicheur, joursDepuis, libelleMiseAJour } from '@/lib/metier/fraicheur'
import {
  detailCalcul,
  formaterEcartMinutes,
  formaterEcartPourcentage,
  formaterResultatCalcul,
  libelleCompletudePeriodes,
  regrouperParRythme,
  retires as retiresRanges,
  texteNonCalcule,
  lier,
} from '@/lib/metier/indicateurs'
import {
  ajouterMois,
  libelleDepuisMois,
  libelleMois,
  libelleMoisEnCours,
  moisDe,
} from '@/lib/metier/periodes'
import { phraseDeLaFiche } from '@/lib/metier/phrases'
import { estOuvert, libelleEcheance, trierOuverts, trierTraites } from '@/lib/metier/points'
import { formaterPourcentage, pourcentageFij } from '@/lib/metier/pourcentage'
import { accorder, nombre } from '@/lib/metier/texte'
import { formaterValeur } from '@/lib/metier/unites'

/** Toutes les lignes que la fiche lit (une par requête de `src/data/`). */
export interface LecturesFiche {
  semaine: Pick<LigneVue<'v_semaine'>, 'aujourdhui' | 'dimanche'>
  ministere: MinistereFiche
  /** `v_tableau_ministeres.derniere_saisie` du ministère ; null : aucune saisie. */
  derniereSaisie: string | null
  communs: IndicateurCommun[]
  libellesCommuns: LigneVue<'v_commun_fiche'>[]
  mesuresCommuns: LigneVue<'v_mesure_periode'>[]
  totauxDimanche: LigneVue<'v_total_dimanche'>[]
  totauxACeJour: LigneVue<'v_total_a_ce_jour'>[]
  suivi: LigneVue<'v_indicateur_suivi'>[]
  calculs: LigneVue<'v_calcul'>[]
  series: LigneVue<'v_indicateur_serie'>[]
  /** Fins de mois des « à ce jour » du ministère, chiffres communs compris. */
  stocks: LigneVue<'v_stock_mois'>[]
  /** Totaux de l'église en fin de mois ; vide sans ligne de référence « à ce jour ». */
  serieEglise: LigneVue<'v_serie_eglise'>[]
  sensibles: SensibleFiche[]
  categories: LigneTable<'categorie_sensible'>[]
  repartitions: LigneVue<'v_ventilation_sensible'>[]
  precisions: LigneVue<'v_precision_sensible'>[]
  points: PointsFiche
  ministeres: MinistereListe[]
}

/** Qui lit la fiche : le ministère lit ses valeurs exactes et voit ses boutons de saisie. */
export interface LecteurFiche {
  profil: ProfilFiche
}

/** Nombre de jours pendant lesquels un point traité reste sur la fiche (BRIEF, section 9). */
export const JOURS_POINTS_TRAITES = 7

const SANS_SAISIE_COURBE = 'sans saisie'

// Textes libres

function texteLibre(texte: string): TexteLibre {
  return { texte, masque: texte === TEXTE_MASQUE }
}

function texteLibreOuNull(texte: string | null): TexteLibre | null {
  return texte === null || texte.trim() === '' ? null : texteLibre(texte)
}

// Courbes

/** Écriture d'une courbe dans son équivalent texte : ses valeurs, puis ses cercles vides. */
interface EcritureCourbe {
  valeur: (valeur: number, rang: number) => string
  incomplets: (combien: number) => string
}

const ECRITURE_SOMMES: EcritureCourbe = {
  valeur: nombre,
  incomplets: (combien) =>
    combien === 1 ? 'Une période est incomplète.' : `${nombre(combien)} périodes sont incomplètes.`,
}

function descriptionCourbe(
  debut: string,
  points: readonly PointCourbeFiche[],
  ecriture: EcritureCourbe,
): string {
  const valeurs = points
    .map(({ valeur }, rang) =>
      valeur === null ? SANS_SAISIE_COURBE : ecriture.valeur(valeur, rang),
    )
    .join(', ')
  const incomplets = points.filter((point) => point.incomplet === true).length
  const suite = incomplets === 0 ? '' : ` ${ecriture.incomplets(incomplets)}`
  return `${debut} : ${valeurs}.${suite}`
}

/** Null : aucun point saisi sur toute la période. */
function courbeDe(
  debut: string,
  points: PointCourbeFiche[],
  ecriture: EcritureCourbe = ECRITURE_SOMMES,
): CourbeFiche | null {
  if (points.every((point) => point.valeur === null)) return null
  return {
    points: points.map(({ valeur, incomplet }) =>
      incomplet === true ? { valeur, incomplet } : { valeur },
    ),
    description: descriptionCourbe(debut, points, ecriture),
  }
}

type Stock = LigneVue<'v_stock_mois'>

const DEBUT_FIN_DE_MOIS = 'En fin de mois, 12 derniers mois'

/** Un « à ce jour » en fin de mois : le cercle vide dit un relevé repris de plus de 30 jours. */
function ecritureStock(valeur: (valeur: number) => string): EcritureCourbe {
  return {
    valeur,
    incomplets: (combien) =>
      `${nombre(combien)} mois ${accorder(combien, 'reprend', 'reprennent')} un relevé de plus de 30 jours.`,
  }
}

/** Les 12 fins de mois d'un « à ce jour », du plus ancien au plus récent (`v_stock_mois`). */
function stocksDe(stocks: readonly Stock[] | undefined, indicateurId: string | undefined): Stock[] {
  return (stocks ?? [])
    .filter((stock) => stock.indicateur_id === indicateurId)
    .sort((a, b) => a.rang - b.rang)
}

function courbeStock(stocks: readonly Stock[], unite: UniteIndicateur): CourbeFiche | null {
  return courbeDe(
    DEBUT_FIN_DE_MOIS,
    stocks.map(({ valeur, complete }) => ({ valeur, incomplet: valeur !== null && !complete })),
    ecritureStock((valeur) => formaterValeur(valeur, unite)),
  )
}

/** Pourcentage FIJ du ministère à la fin de chaque mois : un trou s'il manque une des deux valeurs. */
function courbePourcentageFij(
  actifs: readonly Stock[],
  enFij: readonly Stock[],
): CourbeFiche | null {
  return courbeDe(
    DEBUT_FIN_DE_MOIS,
    actifs.map((actif) => {
      const present = enFij.find((stock) => stock.periode === actif.periode)
      const valeur = pourcentageFij(present?.valeur ?? null, actif.valeur)
      const complet = actif.complete && present?.complete === true
      return { valeur, incomplet: valeur !== null && !complet }
    }),
    ecritureStock(formaterPourcentage),
  )
}

// Valeurs

const VIDE: ValeurFiche = { etat: 'vide' }

function valeurDe(valeur: number | null, unite: UniteIndicateur): ValeurFiche {
  if (valeur === null) return VIDE
  return { etat: 'saisie', texte: formaterValeur(valeur, unite), unite: null }
}

/** Écart de la fiche (et de « Ma semaine ») à la période précédente : dimanche ou session. */
export function ecartFiche(
  valeur: number | null,
  precedente: number | null,
  datePrecedente: DateIso,
  comparaison: Comparaison = 'dimanche',
): EcartFiche | null {
  const ecart = ecartMinistere(valeur, precedente, datePrecedente, comparaison)
  if (ecart === null) return null
  const sens =
    ecart.ecart === null
      ? 'non_saisi'
      : ecart.ecart > 0
        ? 'hausse'
        : ecart.ecart < 0
          ? 'baisse'
          : 'stable'
  return { texte: ecart.texte, sens, description: ecart.etiquette }
}

// Chiffres communs

/**
 * Ce que lisent les trois chiffres communs du ministère (« Ma fiche » et « Ma semaine »). « Ma
 * semaine » ne lit pas `stocks` : ses deux chiffres « à ce jour » y restent sans courbe.
 */
export type LecturesCommunsMinistere = Pick<
  LecturesFiche,
  'semaine' | 'communs' | 'libellesCommuns' | 'mesuresCommuns'
> &
  Partial<Pick<LecturesFiche, 'stocks'>>

interface ContexteCommuns {
  lectures: LecturesCommunsMinistere
}

interface Contexte extends ContexteCommuns {
  lectures: LecturesFiche
  lecteur: LecteurFiche
  /** Le lecteur lit-il les valeurs exactes de la fiche ? Le ministère seul. */
  exact: boolean
  /** 1er du mois en cours (heure de Paris). */
  moisCourant: DateIso
}

function idCommun(lectures: LecturesCommunsMinistere, code: string): string | undefined {
  return lectures.communs.find((commun) => commun.code === code)?.id
}

/** Valeurs du ministère pour un commun, de la plus ancienne à la plus récente. */
function mesuresDuCommun(
  lectures: LecturesCommunsMinistere,
  code: string,
): LigneVue<'v_mesure_periode'>[] {
  const id = idCommun(lectures, code)
  return lectures.mesuresCommuns
    .filter((mesure) => mesure.indicateur_id === id && mesure.valeur !== null)
    .sort((a, b) => (a.periode < b.periode ? -1 : a.periode > b.periode ? 1 : 0))
}

function libelleDemande(
  lectures: LecturesCommunsMinistere,
  code: 'service' | 'actifs' | 'en_fij',
): string {
  const demande = lectures.libellesCommuns.find(
    (ligne) => ligne.commun_code === code && !ligne.reference_eglise,
  )
  return demande?.libelle ?? TEXTES_FICHE.communs[code]
}

function ligneService(contexte: ContexteCommuns): LigneCommune {
  const { lectures } = contexte
  const reference = lectures.semaine.dimanche
  const mesures = mesuresDuCommun(lectures, 'service').filter((m) => m.periode <= reference)
  const parDimanche = new Map(mesures.map((mesure) => [mesure.periode, mesure.valeur]))
  const derniere = mesures.at(-1)
  const points = Array.from({ length: 10 }, (_, rang) => ({
    valeur: parDimanche.get(ajouterJours(reference, -7 * (9 - rang))) ?? null,
  }))
  const base = {
    cle: 'service',
    libelle: libelleDemande(lectures, 'service'),
    detailSignale: false,
  }
  if (derniere === undefined || derniere.valeur === null) {
    return { ...base, valeur: VIDE, ecart: null, courbe: null, detail: null }
  }
  const precedent = ajouterJours(derniere.periode, -7)
  return {
    ...base,
    valeur: { etat: 'saisie', texte: nombre(derniere.valeur), unite: null },
    ecart: ecartFiche(derniere.valeur, parDimanche.get(precedent) ?? null, precedent),
    courbe: courbeDe('10 derniers dimanches', points),
    detail: formaterJourSemaineTitre(derniere.periode),
  }
}

/** Dernière valeur « à ce jour » d'un commun, ou undefined. */
function derniereACeJour(lectures: LecturesCommunsMinistere, code: string) {
  return mesuresDuCommun(lectures, code).at(-1)
}

/**
 * « Saisi le 3 sept. », avec « il y a plus de 30 jours » en orange. Un indicateur propre le lit de
 * `v_indicateur_suivi.plus_de_30_jours` (`plusDe30`) ; un chiffre commun « à ce jour », qui n'a
 * pas cette colonne, le calcule de son jour de saisie.
 */
function detailSaisiLe(
  periode: DateIso,
  aujourdhui: DateIso,
  plusDe30: boolean = joursEntre(periode, aujourdhui) > 30,
): { texte: string; signale: boolean } {
  const texte = `Saisi le ${formaterJourCourt(periode)}`
  return plusDe30
    ? { texte: `${texte}, ${TEXTES_FICHE.plusDe30Jours}`, signale: true }
    : { texte, signale: false }
}

function ligneActifs(contexte: ContexteCommuns): LigneCommune {
  const { lectures } = contexte
  const derniere = derniereACeJour(lectures, 'actifs')
  const base = {
    cle: 'actifs',
    libelle: libelleDemande(lectures, 'actifs'),
    ecart: null,
    courbe: courbeStock(stocksDe(lectures.stocks, idCommun(lectures, 'actifs')), 'nombre'),
  }
  if (derniere === undefined || derniere.valeur === null) {
    return { ...base, valeur: VIDE, detail: null, detailSignale: false }
  }
  const detail = detailSaisiLe(derniere.periode, lectures.semaine.aujourdhui)
  return {
    ...base,
    valeur: { etat: 'saisie', texte: nombre(derniere.valeur), unite: null },
    detail: detail.texte,
    detailSignale: detail.signale,
  }
}

function ligneEnFij(contexte: ContexteCommuns): LigneCommune {
  const { lectures } = contexte
  const actifs = derniereACeJour(lectures, 'actifs')?.valeur ?? null
  const enFij = derniereACeJour(lectures, 'en_fij')?.valeur ?? null
  const base = {
    cle: 'en_fij',
    libelle: libelleDemande(lectures, 'en_fij'),
    ecart: null,
    courbe: courbePourcentageFij(
      stocksDe(lectures.stocks, idCommun(lectures, 'actifs')),
      stocksDe(lectures.stocks, idCommun(lectures, 'en_fij')),
    ),
    detailSignale: false,
  }
  if (actifs === null || enFij === null) return { ...base, valeur: VIDE, detail: null }
  const detail = TEXTES_FICHE.detailPourcentageFij(nombre(enFij), nombre(actifs))
  const pourcentage = pourcentageFij(enFij, actifs)
  return {
    ...base,
    valeur:
      pourcentage === null
        ? { etat: 'non_calcule', texte: TEXTES_VIDES_INDICATEURS.nonCalcule }
        : { etat: 'saisie', texte: nombre(pourcentage), unite: '%' },
    detail,
  }
}

/** Lignes de référence de l'église pour MDS (K52a) : totaux et complétude de l'église. */
function ligneReference(contexte: Contexte, ligne: LigneVue<'v_commun_fiche'>): LigneCommune {
  const { lectures } = contexte
  const base = { cle: `reference-${ligne.commun_code}`, libelle: ligne.libelle, ecart: null }
  if (ligne.commun_code === 'service') {
    const id = idCommun(lectures, 'service')
    const reference = lectures.semaine.dimanche
    const totaux = lectures.totauxDimanche
      .filter((total) => total.indicateur_id === id)
      .sort((a, b) => (a.dimanche < b.dimanche ? -1 : 1))
    const duDimanche = totaux.find((total) => total.dimanche === reference)
    const points = totaux.slice(-10).map((total) => ({
      valeur: total.total,
      incomplet: !completude(total.nb_saisis, total.nb_attendus).complet,
    }))
    if (duDimanche === undefined) {
      return { ...base, valeur: VIDE, courbe: null, detail: null, detailSignale: false }
    }
    return {
      ...base,
      valeur:
        duDimanche.total === null
          ? VIDE
          : { etat: 'saisie', texte: nombre(duDimanche.total), unite: null },
      courbe: courbeDe('10 derniers dimanches', points),
      detail: `${formaterJourSemaineTitre(reference)}, ${libelleCompletude(duDimanche.nb_saisis, duDimanche.nb_attendus)}`,
      detailSignale: !completude(duDimanche.nb_saisis, duDimanche.nb_attendus).complet,
    }
  }
  const total = lectures.totauxACeJour.find((ligneTotal) => ligneTotal.code === ligne.commun_code)
  if (total === undefined) {
    return { ...base, valeur: VIDE, courbe: null, detail: null, detailSignale: false }
  }
  const serie = lectures.serieEglise
    .filter((mois) => mois.code === ligne.commun_code)
    .sort((a, b) => a.rang - b.rang)
  const points = serie.map((mois) => ({
    valeur: mois.total,
    incomplet: mois.total !== null && !completude(mois.nb_saisis, mois.nb_attendus).complet,
  }))
  // Tout total agrégé porte sa complétude, dans l'équivalent texte aussi : « 60 (6 sur 8) ».
  const ecriture: EcritureCourbe = {
    valeur: (valeur, rang) => {
      const mois = serie[rang]
      return mois === undefined
        ? nombre(valeur)
        : `${nombre(valeur)} (${libelleCompletude(mois.nb_saisis, mois.nb_attendus)})`
    },
    incomplets: (combien) =>
      `${nombre(combien)} mois ${accorder(combien, 'est incomplet', 'sont incomplets')}.`,
  }
  return {
    ...base,
    valeur: { etat: 'saisie', texte: nombre(total.total), unite: null },
    courbe: courbeDe(DEBUT_FIN_DE_MOIS, points, ecriture),
    detail: libelleCompletude(total.nb_saisis, total.nb_actifs),
    detailSignale: !completude(total.nb_saisis, total.nb_actifs).complet,
  }
}

/**
 * Les trois chiffres du ministère (STARs au service avec écart et courbe, STARs actifs, STARs
 * présents en FIJ calculé), tels que « Ma fiche » les écrit : « Ma semaine » les reprend sans les
 * recompter.
 */
export function lignesCommunesDuMinistere(lectures: LecturesCommunsMinistere): LigneCommune[] {
  const contexte: ContexteCommuns = { lectures }
  return [ligneService(contexte), ligneActifs(contexte), ligneEnFij(contexte)]
}

function lignesCommunes(contexte: Contexte): LigneCommune[] {
  const references = contexte.lectures.libellesCommuns
    .filter((ligne) => ligne.reference_eglise)
    .sort((a, b) => a.ordre - b.ordre)
    .map((ligne) => ligneReference(contexte, ligne))
  return [ligneService(contexte), ligneActifs(contexte), ligneEnFij(contexte), ...references]
}

// Indicateurs propres

type LigneSuivi = LigneVue<'v_indicateur_suivi'>

function detailPeriode(
  ligne: LigneSuivi,
  periode: DateIso,
  aujourdhui: DateIso,
): { texte: string; signale: boolean } {
  if (ligne.nature === 'dimanche') {
    return { texte: formaterJourSemaineTitre(periode), signale: false }
  }
  if (ligne.nature === 'mois') return { texte: libelleMois(moisDe(periode)), signale: false }
  return detailSaisiLe(periode, aujourdhui, ligne.plus_de_30_jours)
}

function courbeIndicateur(contexte: Contexte, ligne: LigneSuivi): CourbeFiche | null {
  if (ligne.nature === 'a_ce_jour') {
    return courbeStock(stocksDe(contexte.lectures.stocks, ligne.indicateur_id), ligne.unite)
  }
  const serie = contexte.lectures.series
    .filter((point) => point.indicateur_id === ligne.indicateur_id)
    .sort((a, b) => a.rang - b.rang)
  if (serie.length === 0) return null
  const debut = ligne.nature === 'mois' ? '12 derniers mois' : '10 derniers dimanches'
  return courbeDe(
    debut,
    serie.map((point) => ({ valeur: point.valeur, incomplet: !point.complete })),
  )
}

function libelleDepart(nature: NatureIndicateur, depuis: DateIso): string {
  return nature === 'mois'
    ? libelleDepuisMois(moisDe(depuis))
    : `Depuis le ${formaterJourCourt(depuis)}`
}

/** Somme de l'année, exacte pour tous les lecteurs de la fiche, sensible compris (P52). */
function sommeIndicateur(ligne: LigneSuivi): SommeFiche | null {
  if (ligne.somme_depuis === null) return null
  const depuis = libelleDepart(ligne.nature, ligne.somme_depuis)
  const completudeTexte =
    ligne.somme_nb_saisies === null || ligne.somme_nb_attendues === null
      ? null
      : libelleCompletudePeriodes(ligne.somme_nb_saisies, ligne.somme_nb_attendues, ligne.nature)
  const texte =
    ligne.somme_annee === null
      ? `${depuis} : ${TEXTES_VIDES_INDICATEURS.sommeSansSaisie.toLowerCase()}`
      : `${depuis} : ${formaterValeur(ligne.somme_annee, ligne.unite)}`
  return { texte, completude: completudeTexte }
}

function moisSensibles(contexte: Contexte, ligne: LigneSuivi): DateIso[] {
  const mois: DateIso[] = []
  if (ligne.derniere_periode !== null) mois.push(ligne.derniere_periode)
  const moisEnCoursSaisi = ligne.mois_en_cours_valeur !== null
  if (moisEnCoursSaisi && !mois.includes(contexte.moisCourant)) mois.push(contexte.moisCourant)
  return mois
}

function titreMois(contexte: Contexte, mois: DateIso): string {
  return mois === contexte.moisCourant
    ? libelleMoisEnCours(moisDe(mois))
    : libelleMois(moisDe(mois))
}

/** « Malaise : 4 » : valeur exacte (P52). */
function caseRepartition(ligne: LigneVue<'v_ventilation_sensible'>): CaseRepartition[] {
  return ligne.valeur === null ? [] : [{ libelle: ligne.libelle, texte: nombre(ligne.valeur) }]
}

function repartitionDuMois(contexte: Contexte, ligne: LigneSuivi, mois: DateIso): RepartitionMois {
  const titre = titreMois(contexte, mois)
  const cases = contexte.lectures.repartitions
    .filter((rep) => rep.indicateur_id === ligne.indicateur_id && rep.periode === mois)
    .sort((a, b) => a.ordre - b.ordre)
  const lisibles = cases.flatMap(caseRepartition)
  if (lisibles.length === 0) {
    return { mois, titre, etat: 'aucune', texte: pasDeRepartition(moisDe(mois)) }
  }
  return { mois, titre, etat: 'cases', cases: lisibles }
}

function aDesCategories(contexte: Contexte, indicateurId: string): boolean {
  const modele = contexte.lectures.sensibles.find((s) => s.id === indicateurId)?.modele_code
  if (modele === null || modele === undefined) {
    // Sans code de catalogue, une répartition déjà lue dit qu'il y a des catégories.
    return contexte.lectures.repartitions.some((rep) => rep.indicateur_id === indicateurId)
  }
  // Une répartition ne s'écrit que si la liste en cours compte de 3 à 6 catégories (B8) ; une
  // répartition déjà écrite reste lisible, même si la liste a changé depuis.
  const enCours = contexte.lectures.categories.filter(
    (categorie) => categorie.prevu_code === modele && categorie.retiree_le === null,
  ).length
  return (
    (enCours >= 3 && enCours <= 6) ||
    contexte.lectures.repartitions.some((rep) => rep.indicateur_id === indicateurId)
  )
}

function detailSensible(contexte: Contexte, ligne: LigneSuivi): DetailSensible {
  const mois = moisSensibles(contexte, ligne)
  const precisions: PrecisionFiche[] = mois.flatMap((m) => {
    const precision = contexte.lectures.precisions.find(
      (p) => p.indicateur_id === ligne.indicateur_id && p.mois === m,
    )
    return precision === undefined
      ? []
      : [{ mois: m, titre: titrePrecision(moisDe(m)), texte: texteLibre(precision.texte) }]
  })
  // Aucun mois à montrer (jamais saisi) : pas de ligne « Répartition par catégorie » sur un bloc
  // vide (T36). `[]` ne se distingue pas de « rien à afficher » pour un composant, `null` si.
  const repartitions =
    mois.length > 0 && aDesCategories(contexte, ligne.indicateur_id)
      ? mois.map((m) => repartitionDuMois(contexte, ligne, m))
      : null
  return { precisions, repartitions }
}

/** « Octobre en cours : 6 », « Octobre en cours : pas encore de saisie ». */
export function texteMoisEnCours(
  mois: string,
  valeur: number | null,
  unite: UniteIndicateur,
): string {
  if (valeur === null) return moisEnCoursSansSaisie(mois)
  return `${libelleMoisEnCours(mois)} : ${formaterValeur(valeur, unite)}`
}

/**
 * Sessions lues dans les dimanches saisis (X14, T82) : le dernier mois fini avec sa complétude,
 * puis le mois en cours. Rien sans le drapeau de l'indicateur, ni avant sa première saisie.
 */
function sessionsLues(contexte: Contexte, ligne: LigneSuivi): string[] {
  const { sessions_mois, sessions_mois_saisis, sessions_mois_attendus } = ligne
  if (ligne.derniere_periode === null || sessions_mois_saisis === null) return []
  const enCours = moisDe(contexte.moisCourant)
  const phrases: string[] = []
  if (sessions_mois !== null && sessions_mois_attendus !== null && sessions_mois_attendus > 0) {
    phrases.push(
      TEXTES_FICHE.sessionsRealisees(
        nomDuMois(Number(ajouterMois(enCours, -1).slice(5, 7))),
        sessions_mois,
        sessions_mois_saisis,
        sessions_mois_attendus,
      ),
    )
  }
  const sessions = ligne.sessions_mois_en_cours
  phrases.push(
    sessions === null
      ? moisEnCoursSansSaisie(enCours)
      : `${libelleMoisEnCours(enCours)} : ${nombre(sessions)} ${accorder(sessions, 'session', 'sessions')}`,
  )
  return phrases
}

function ligneSaisie(contexte: Contexte, ligne: LigneSuivi): LigneIndicateurFiche {
  const aujourdhui = contexte.lectures.semaine.aujourdhui
  const detail =
    ligne.derniere_periode === null
      ? null
      : detailPeriode(ligne, ligne.derniere_periode, aujourdhui)
  return {
    id: ligne.indicateur_id,
    libelle: ligne.libelle,
    aValider:
      ligne.etat === 'en_attente'
        ? contexte.exact
          ? texteAjoutAValider('ministere', ligne.attente_jours)
          : TEXTES_FICHE.aValiderLecteur
        : null,
    calcul: false,
    jamaisSaisi: ligne.derniere_periode === null && ligne.mois_en_cours_valeur === null,
    valeur: ligne.derniere_periode === null ? VIDE : valeurDe(ligne.derniere_valeur, ligne.unite),
    courbe: courbeIndicateur(contexte, ligne),
    detail: detail?.texte ?? null,
    detailSignale: detail?.signale ?? false,
    somme: sommeIndicateur(ligne),
    moisEnCours:
      ligne.nature === 'mois'
        ? {
            texte: texteMoisEnCours(
              moisDe(contexte.moisCourant),
              ligne.mois_en_cours_valeur,
              ligne.unite,
            ),
          }
        : null,
    sessions: sessionsLues(contexte, ligne),
    sensible: ligne.sensible ? detailSensible(contexte, ligne) : null,
    aides: {},
  }
}

function quandCalcul(nature: NatureIndicateur, periode: DateIso): string {
  if (nature === 'mois') return libelleMois(moisDe(periode))
  if (nature === 'dimanche') return formaterJourSemaineTitre(periode)
  return `Le ${formaterJourCourt(periode)}`
}

/** Résultat écrit d'un calcul autre qu'un taux : un écart d'heures se lit en minutes (L1). */
function resultatEcrit(
  calcul: LigneVue<'v_calcul'>,
  resultat: number,
  unite: UniteIndicateur,
): string {
  return calcul.en_minutes
    ? formaterEcartMinutes(resultat)
    : formaterResultatCalcul(calcul.calcul, resultat, unite)
}

/** Les deux nombres du calcul, entre parenthèses ; rien pour une somme ou un écart d'heures. */
function termesEcrits(calcul: LigneVue<'v_calcul'>, unite: UniteIndicateur): string {
  const { haut, bas } = calcul
  if (haut === null || bas === null || unite === 'heure' || calcul.en_minutes) return ''
  if (calcul.calcul === 'taux') return ` (${lier(nombre(haut), 'sur', nombre(bas))})`
  if (calcul.calcul === 'moyenne') return ` (${lier(nombre(haut), 'pour', nombre(bas))})`
  return detailCalcul(calcul.calcul, haut, bas, unite, calcul.ecart_pct)
}

const NON_CALCULE_A_VERIFIER = 'Non calculé, à vérifier'

function ligneCalcul(
  contexte: Contexte,
  ligne: LigneSuivi,
  calcul: LigneVue<'v_calcul'>,
): LigneIndicateurFiche {
  const raison = calcul.non_calcule_raison
  const quand = quandCalcul(ligne.nature, calcul.periode)
  let valeur: ValeurFiche
  let detail: string
  if (calcul.resultat !== null) {
    valeur =
      calcul.calcul === 'taux'
        ? { etat: 'saisie', texte: nombre(Math.round(calcul.resultat)), unite: '%' }
        : {
            etat: 'saisie',
            texte: resultatEcrit(calcul, calcul.resultat, ligne.unite),
            unite: null,
          }
    detail = `${quand}${termesEcrits(calcul, ligne.unite)}`
  } else if (raison === 'haut_depasse_bas') {
    valeur = { etat: 'non_calcule', texte: NON_CALCULE_A_VERIFIER }
    detail =
      calcul.haut !== null && calcul.bas !== null
        ? partAVerifier(quand, nombre(calcul.haut), nombre(calcul.bas))
        : `${quand}.`
  } else {
    valeur = { etat: 'non_calcule', texte: TEXTES_VIDES_INDICATEURS.nonCalcule }
    const source = contexte.lectures.suivi.find(
      (s) => s.indicateur_id === calcul.non_calcule_source_id,
    )
    // La valeur dit déjà « Non calculé » : le détail ne le répète pas.
    detail = sansPrefixeNonCalcule(
      texteNonCalcule({
        raison,
        nature: ligne.nature,
        periode: calcul.periode,
        manque:
          calcul.non_calcule_periode === null
            ? null
            : {
                periode: calcul.non_calcule_periode,
                nature: source?.nature === 'dimanche' ? 'dimanche' : ligne.nature,
              },
        libelleSource: source?.libelle ?? null,
        aujourdhui: contexte.lectures.semaine.aujourdhui,
      }),
      `${quand}.`,
    )
  }
  return {
    id: ligne.indicateur_id,
    libelle: ligne.libelle,
    aValider: null,
    calcul: true,
    jamaisSaisi: false,
    valeur,
    courbe: null,
    detail,
    detailSignale: false,
    somme: sommeCalcul(ligne.nature, ligne.unite, calcul),
    moisEnCours: null,
    sessions: [],
    sensible: null,
    aides: {},
  }
}

function sommeCalcul(
  nature: NatureIndicateur,
  unite: UniteIndicateur,
  calcul: LigneVue<'v_calcul'>,
): SommeFiche | null {
  // Une évolution se compare à la première période de l'année qui a une valeur : elle nomme ce
  // départ, et n'a pas de complétude (deux périodes seulement, toutes deux saisies).
  if (calcul.calcul === 'evolution') {
    if (calcul.annee_depart === null || calcul.annee_resultat === null) return null
    const depuis = libelleDepuisMois(moisDe(calcul.annee_depart))
    const ecart = resultatEcrit(calcul, calcul.annee_resultat, unite)
    const pourcentage =
      calcul.annee_ecart_pct === null
        ? ''
        : ` (${formaterEcartPourcentage(calcul.annee_ecart_pct)})`
    return { texte: `${depuis} : ${ecart}${pourcentage}`, completude: null }
  }
  if (calcul.annee_nb_periodes === null || calcul.annee_nb_attendues === null) return null
  const completudeTexte = libelleCompletudePeriodes(
    calcul.annee_nb_periodes,
    calcul.annee_nb_attendues,
    nature,
  )
  if (calcul.annee_resultat !== null) {
    const valeur =
      calcul.calcul === 'taux'
        ? formaterPourcentage(Math.round(calcul.annee_resultat))
        : resultatEcrit(calcul, calcul.annee_resultat, unite)
    const titre = calcul.en_minutes ? "En moyenne sur l'année" : "Sur l'année"
    return { texte: `${titre} : ${valeur}`, completude: completudeTexte }
  }
  if (
    calcul.calcul === 'taux' &&
    calcul.annee_haut !== null &&
    calcul.annee_bas !== null &&
    calcul.annee_bas > 0 &&
    calcul.annee_haut > calcul.annee_bas
  ) {
    return {
      texte: `Sur l'année : ${NON_CALCULE_A_VERIFIER.toLowerCase()}`,
      completude: completudeTexte,
    }
  }
  return null
}

function lignesDeSection(
  contexte: Contexte,
  lignes: readonly LigneSuivi[],
): LigneIndicateurFiche[] {
  return lignes.flatMap((ligne) => {
    if (ligne.calcul === null) return [ligneSaisie(contexte, ligne)]
    // Un calcul absent de `v_calcul` (à valider, source refusée, comptage hors Coordination) n'a ni
    // résultat ni raison à dire : il n'a pas de ligne.
    const calcul = contexte.lectures.calculs.find((c) => c.indicateur_id === ligne.indicateur_id)
    return calcul === undefined ? [] : [ligneCalcul(contexte, ligne, calcul)]
  })
}

/**
 * Place chaque aide sur la première ligne qui la concerne (aides-contextuelles.md). Un calcul n'a
 * plus de bulle : son détail visible suffit (T66, t202).
 */
function placerAides(lignes: LigneIndicateurFiche[]): void {
  let somme = false
  for (const ligne of lignes) {
    const aides: AidesLigne = {}
    if (!somme && ligne.somme?.completude) {
      aides.somme = true
      somme = true
    }
    ligne.aides = aides
  }
}

function sectionsDeLaFiche(contexte: Contexte): {
  sections: SectionFiche[]
  retires: LigneRetiree[]
} {
  const propres = contexte.lectures.suivi.filter(
    (ligne) => ligne.ministere_id === contexte.lectures.ministere.id,
  )
  const sections = regrouperParRythme(propres)
    .map((section) => ({
      nature: section.nature,
      titre: section.titre,
      lignes: lignesDeSection(contexte, section.indicateurs),
    }))
    .filter((section) => section.lignes.length > 0)
  placerAides(sections.flatMap((section) => section.lignes))
  const retires = retiresRanges(propres).map((ligne) => ({
    id: ligne.indicateur_id,
    libelle: ligne.libelle,
    detail:
      ligne.retire_le === null
        ? 'Retiré'
        : `Retiré le ${formaterJourCourt(jourDeParis(ligne.retire_le))}`,
  }))
  return { sections, retires }
}

// Phrase

function phrase(contexte: Contexte) {
  const { lectures } = contexte
  const reference = lectures.semaine.dimanche
  const service = mesuresDuCommun(lectures, 'service').filter((m) => m.periode <= reference)
  const duDimanche = service.find((mesure) => mesure.periode === reference)
  const derniere = service.at(-1)
  const nbEnAttente = lectures.points.points.filter(
    (point) => point.ministere_id === lectures.ministere.id && point.statut === 'attente_decision',
  ).length
  return phraseDeLaFiche({
    dimanche: reference,
    service: duDimanche?.valeur ?? null,
    derniereSaisieService:
      derniere === undefined || derniere.valeur === null
        ? null
        : { valeur: derniere.valeur, dimanche: derniere.periode },
    actifs: derniereACeJour(lectures, 'actifs')?.valeur ?? null,
    enFij: derniereACeJour(lectures, 'en_fij')?.valeur ?? null,
    nbPointsEnAttenteDeDecision: nbEnAttente,
  })
}

/** Fiche prête à afficher. */
export function construireFiche(lectures: LecturesFiche, lecteur: LecteurFiche): DonneesFiche {
  const contexte: Contexte = {
    lectures,
    lecteur,
    exact: lecteur.profil === 'ministere',
    moisCourant: `${moisDe(lectures.semaine.aujourdhui)}-01`,
  }
  const communs = lignesCommunes(contexte)
  const { sections, retires } = sectionsDeLaFiche(contexte)
  const lignes = sections.flatMap((section) => section.lignes)
  const { jours, etat } = fraicheur(lectures.derniereSaisie, lectures.semaine.aujourdhui)
  const ministere = contexte.exact
  const lignesDuMois = lignes.filter((ligne) => !ligne.calcul && ligne.moisEnCours !== null)
  // Un indicateur du mois jamais saisi, ni pour un mois fini ni pour le mois en cours : sinon la
  // ligne dirait « Octobre en cours : 6 » et « attend sa première saisie » à la fois.
  return {
    ministere: {
      id: lectures.ministere.id,
      nom: lectures.ministere.nom,
      code: lectures.ministere.code,
    },
    profil: lecteur.profil,
    phrase: phrase(contexte),
    // « Mis à jour il y a 3 jours », « Mis à jour aujourd'hui », ou « Aucune saisie » (règle 6).
    fraicheur: { libelle: libelleMiseAJour(jours), etat },
    communs,
    sections,
    retires,
    sansIndicateurPropre: sections.length === 0,
    actionSaisirMois: ministere && lignesDuMois.some((ligne) => ligne.jamaisSaisi),
    aDesIndicateursDuMois: ministere && lignesDuMois.length > 0,
    aideCourbe:
      communs.some((ligne) => ligne.courbe !== null) || lignes.some((l) => l.courbe !== null),
  }
}

// Points

function nomsMinisteres(ministeres: readonly MinistereListe[]): Map<string, string> {
  return new Map(
    ministeres.map((m) => [m.id, m.desactive_le === null ? m.nom : `${m.nom} (désactivé)`]),
  )
}

/**
 * Points de la fiche (BRIEF, section 9) : les points ouverts créés par le ministère ou qui le
 * mentionnent (priorité, puis échéance, puis création), puis ceux traités depuis 7 jours au plus.
 */
export function construirePointsFiche(
  lectures: LecturesFiche,
  lecteur: LecteurFiche,
): PointFiche[] {
  const aujourdhui = lectures.semaine.aujourdhui
  const noms = nomsMinisteres(lectures.ministeres)
  const nom = (id: string) => noms.get(id) ?? 'Ministère inconnu'
  const { points, mentions, auteurs } = lectures.points
  const auteur = auteurDuTraitement(auteurs, nom)
  const traitesRecents = trierTraites(points).filter((point) => {
    if (point.traite_le === null) return false
    const jours = joursDepuis(point.traite_le, aujourdhui)
    return jours !== null && jours <= JOURS_POINTS_TRAITES
  })
  const ouverts = trierOuverts(points.filter(estOuvert))
  return [...ouverts, ...traitesRecents].map((point) => {
    const echeance = estOuvert(point) ? libelleEcheance(point.echeance, aujourdhui) : null
    const mentionsDuPoint = mentions.filter((mention) => mention.point_id === point.id)
    return {
      id: point.id,
      statut: point.statut,
      ministereId: point.ministere_id,
      mentionIds: mentionsDuPoint.map((mention) => mention.ministere_id),
      priorite: point.priorite,
      ministere: nom(point.ministere_id),
      echeance:
        echeance === null || point.echeance === null
          ? null
          : { texte: `échéance ${formaterJourCourt(point.echeance)}`, depassee: echeance.depassee },
      titre: texteLibre(point.titre),
      description: texteLibreOuNull(point.description),
      attendu: texteLibreOuNull(point.action_attendue),
      mentions: mentions
        .filter((mention) => mention.point_id === point.id)
        .map((mention) => nom(mention.ministere_id)),
      mentionnePar:
        lecteur.profil === 'ministere' && point.ministere_id !== lectures.ministere.id
          ? nom(point.ministere_id)
          : null,
      traite:
        point.traite_le === null
          ? null
          : {
              texte: TEXTES_FICHE.points.traiteLe(
                formaterJourCourt(jourDeParis(point.traite_le)),
                auteur(point.traite_par),
              ),
              commentaire: texteLibreOuNull(point.traite_commentaire),
            },
    }
  })
}

/**
 * Qui a marqué un point traité : le nom de son ministère, sinon le libellé de son compte
 * (« Berger ») ; null si le compte n'est pas lisible (« Traité le 3 oct. »). Même règle que
 * l'écran 05 (`construirePoints`).
 */
export function auteurDuTraitement(
  auteurs: readonly AuteurTraitement[],
  nom: (id: string) => string,
): (id: string | null) => string | null {
  const comptes = new Map(auteurs.map((compte) => [compte.user_id, compte]))
  return (id) => {
    const compte = id === null ? undefined : comptes.get(id)
    if (compte === undefined) return null
    return compte.ministere_id === null ? compte.libelle : nom(compte.ministere_id)
  }
}

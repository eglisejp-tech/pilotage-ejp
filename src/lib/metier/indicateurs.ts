// Métier des indicateurs (plan de l'étape 4, E1 ; docs/conception/configuration-indicateurs.md,
// R6, 3.4 et 7.5) : ordre des lignes d'une fiche, qui se saisit, libellé d'un calcul, texte du
// « Non calculé ». Rien ici ne recalcule un total : les vues de la base font les sommes, les
// taux et la complétude (`v_indicateur_suivi`, `v_calcul`), ce module les met en forme.
//
// Aucune fonction ne lit la date du navigateur : « aujourd'hui » est le jour de Paris de
// `v_semaine.aujourdhui`, passé en paramètre (BRIEF section 3, règle 11).

import type {
  CalculIndicateur,
  EtatIndicateur,
  LigneVue,
  NatureIndicateur,
  RaisonNonCalcule,
  UniteIndicateur,
} from '@/lib/base'
import { formaterJourCourt, formaterJourSemaine, nomDuMois } from './dates'
import type { DateIso } from './dates'
import { dernierMoisPermis, estMois, premierMoisPermis } from './periodes'
import { formaterMinutes } from './ponctualite'
import { formaterPourcentage, NON_CALCULE } from './pourcentage'
import {
  accorder,
  comparerNoms,
  ESPACE_INSECABLE,
  nombre,
  sansEspaceFine,
  terminerPhrase,
} from './texte'
import { formaterHeureEnMinutes, formaterValeur, MOINS_DE_3 } from './unites'

/** Rythmes dans l'ordre de la fiche (R6) : chaque dimanche, chaque mois, puis « à ce jour ». */
export const RYTHMES: readonly NatureIndicateur[] = ['dimanche', 'mois', 'a_ce_jour']

const LIBELLES_RYTHME: Readonly<Record<NatureIndicateur, string>> = {
  dimanche: 'Chaque dimanche',
  mois: 'Chaque mois',
  a_ce_jour: 'À ce jour',
}

/** Titre de section d'un rythme : « Chaque dimanche », « Chaque mois », « À ce jour ». */
export function libelleRythme(nature: NatureIndicateur): string {
  return LIBELLES_RYTHME[nature]
}

/** Ce qu'il faut savoir d'un indicateur pour le ranger. */
export interface IndicateurRangeable {
  nature: NatureIndicateur
  libelle: string
}

/** Comparaison de la fiche (R6) : par rythme, puis par ordre alphabétique français du libellé. */
export function comparerIndicateurs(a: IndicateurRangeable, b: IndicateurRangeable): number {
  const parRythme = RYTHMES.indexOf(a.nature) - RYTHMES.indexOf(b.nature)
  return parRythme !== 0 ? parRythme : comparerNoms(a.libelle, b.libelle)
}

/** Copie rangée par rythme puis par ordre alphabétique : les lignes d'un dispositif se suivent. */
export function trierIndicateurs<T extends IndicateurRangeable>(indicateurs: readonly T[]): T[] {
  return [...indicateurs].sort(comparerIndicateurs)
}

export interface SectionRythme<T> {
  nature: NatureIndicateur
  /** « Chaque dimanche », « Chaque mois », « À ce jour ». */
  titre: string
  indicateurs: T[]
}

/**
 * Sections de la fiche pour les indicateurs qui ne sont pas retirés, dans l'ordre des rythmes, sans
 * section vide, chacune rangée (R6). Les retirés vont à part, dans le bloc « Retirés » replié de la
 * fiche : `retires` les rend.
 */
export function regrouperParRythme<T extends IndicateurRangeable & { etat?: EtatIndicateur }>(
  indicateurs: readonly T[],
): SectionRythme<T>[] {
  const rangees = trierIndicateurs(indicateurs.filter((indicateur) => indicateur.etat !== 'retire'))
  return RYTHMES.flatMap((nature) => {
    const section = rangees.filter((indicateur) => indicateur.nature === nature)
    return section.length === 0
      ? []
      : [{ nature, titre: libelleRythme(nature), indicateurs: section }]
  })
}

/** Indicateurs retirés, rangés comme la fiche (rythme puis ordre alphabétique) : bloc « Retirés ». */
export function retires<T extends IndicateurRangeable & { etat: EtatIndicateur }>(
  indicateurs: readonly T[],
): T[] {
  return trierIndicateurs(indicateurs.filter((indicateur) => indicateur.etat === 'retire'))
}

/** Un calcul se déclare, il ne se saisit jamais. */
export function estCalcul(indicateur: { calcul: CalculIndicateur | null }): boolean {
  return indicateur.calcul !== null
}

/** Ajout qui attend la validation d'EJP Tech : il se saisit déjà, hors des totaux. */
export function estAValider(etat: EtatIndicateur): boolean {
  return etat === 'en_attente'
}

/**
 * Un indicateur reçoit-il une saisie ? Actif ou à valider, jamais un calcul ni un retiré (la
 * base le refuse aussi : trigger `controler_mesure` et politique d'ajout de `mesure`).
 */
export function estSaisissable(indicateur: {
  calcul: CalculIndicateur | null
  etat: EtatIndicateur
}): boolean {
  return indicateur.calcul === null && indicateur.etat !== 'retire'
}

export type RefusMois = 'invalide' | 'futur' | 'trop_ancien'

/**
 * Pourquoi un mois ne se saisit pas aujourd'hui, ou `null` s'il se saisit : ni futur (le mois en
 * cours est permis, pour tout indicateur, sensible compris : décision du 6 octobre 2026), ni avant
 * le 1er janvier de l'année précédente. Le jour de saisie est le 1er du mois, posé par la base.
 */
export function refusDeMois(mois: string, aujourdhui: DateIso): RefusMois | null {
  if (!estMois(mois)) return 'invalide'
  if (mois > dernierMoisPermis(aujourdhui)) return 'futur'
  if (mois < premierMoisPermis(aujourdhui)) return 'trop_ancien'
  return null
}

/**
 * Valeur d'une période pour l'écran : « moins de 3 » pour un sensible masqué par la base, la
 * valeur écrite avec son unité sinon, `null` pour une absence (jamais un 0 pour une absence : la
 * ligne dit « Pas encore de saisie »).
 */
export function libelleValeurMesure(
  valeur: number | null,
  moinsDe3: boolean,
  unite: UniteIndicateur,
): string | null {
  if (moinsDe3) return MOINS_DE_3
  return valeur === null ? null : formaterValeur(valeur, unite)
}

/** Complétude d'une somme de l'année : « 9 mois sur 9 », « 40 dimanches sur 40 ». */
export function libelleCompletudePeriodes(
  saisies: number,
  attendues: number,
  nature: NatureIndicateur,
): string {
  const [singulier, pluriel] =
    nature === 'mois'
      ? ['mois', 'mois']
      : nature === 'dimanche'
        ? ['dimanche', 'dimanches']
        : ['valeur', 'valeurs']
  return `${nombre(saisies)} ${accorder(saisies, singulier, pluriel)} sur ${nombre(attendues)}`
}

/**
 * Période d'un calcul dans une phrase : « septembre », « le dimanche 27 sept. », « le 27 sept. ».
 * Un mois d'une autre année que celle du jour de Paris (`aujourdhui`) porte son année :
 * « décembre 2026 » lu en janvier 2027.
 */
function quandPeriode(periode: DateIso, nature: NatureIndicateur, aujourdhui?: DateIso): string {
  if (nature === 'mois') {
    const nom = nomDuMois(Number(periode.slice(5, 7)))
    return aujourdhui !== undefined && periode.slice(0, 4) !== aujourdhui.slice(0, 4)
      ? `${nom} ${periode.slice(0, 4)}`
      : nom
  }
  return nature === 'dimanche'
    ? `le ${formaterJourSemaine(periode)}`
    : `le ${formaterJourCourt(periode)}`
}

const formatDecimal = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

/**
 * Résultat d'un calcul écrit : un taux en pour cent entier (« 80 % »), une moyenne à une décimale
 * avec l'unité de son haut (« 23,4 € », « 1,5 jour », « 20 h 30 »). Une somme et une différence
 * gardent l'unité de leurs chiffres (« 120 € », « −35 € ») ; une évolution porte toujours son
 * signe (« +120 », « −8 »). Un écart d'heures s'écrit avec `formaterEcartMinutes`.
 */
export function formaterResultatCalcul(
  calcul: CalculIndicateur,
  resultat: number,
  unite: UniteIndicateur,
): string {
  if (calcul === 'taux') return formaterPourcentage(Math.round(resultat))
  if (calcul === 'somme' || calcul === 'difference') return formaterValeur(resultat, unite)
  if (calcul === 'evolution') return avecSigne(resultat, formaterValeur(resultat, unite))
  // La moyenne de valeurs valides reste entre 0 et 1439 ; la borne protège la fiche d'une donnée
  // hors limites, qui ferait lever `formaterHeureEnMinutes`.
  if (unite === 'heure') return formaterHeureEnMinutes(Math.min(1439, Math.round(resultat)))
  // L'accord porte sur la valeur écrite : 1,96 s'écrit « 2,0 jours ».
  const arrondi = Math.round(resultat * 10) / 10
  const decimal = sansEspaceFine(formatDecimal.format(arrondi))
  if (unite === 'euros') return `${decimal}${ESPACE_INSECABLE}€`
  if (unite === 'jours') return `${decimal} ${accorder(arrondi, 'jour', 'jours')}`
  return decimal
}

function avecSigne(valeur: number, texte: string): string {
  return valeur > 0 ? `+${texte}` : texte
}

/** Écart d'une évolution en pour cent : « +50 % », « −8 % », « 0 % ». */
export function formaterEcartPourcentage(ecart: number): string {
  return avecSigne(ecart, `${nombre(ecart)}${ESPACE_INSECABLE}%`)
}

/** Écart entre deux heures : « 7 min de retard », « 3 min d'avance », « À l'heure ». Proposé (T81). */
export function formaterEcartMinutes(minutes: number): string {
  const arrondi = Math.round(minutes)
  if (arrondi === 0) return "À l'heure"
  return arrondi > 0
    ? `${formaterMinutes(arrondi)} de retard`
    : `${formaterMinutes(-arrondi)} d'avance`
}

/** Ce que le texte du « Non calculé » doit savoir. */
export interface EntreeNonCalcule {
  raison: RaisonNonCalcule | null
  nature: NatureIndicateur
  /** Dernière période finie du calcul (`v_calcul.periode`). */
  periode: DateIso
  /**
   * La saisie qui manque, si ce n'est pas celle de la période du calcul : un dimanche du mois, un
   * mois d'avant (`v_calcul.non_calcule_periode`).
   */
  manque?: { periode: DateIso; nature: NatureIndicateur } | null
  /** Libellé de la source qui manque (`v_calcul.non_calcule_source_id`), s'il est connu. */
  libelleSource?: string | null
  /** Jour de Paris (`v_semaine.aujourdhui`) : un mois d'une autre année porte son année. */
  aujourdhui?: DateIso
}

/**
 * Texte du « Non calculé » : la raison est dite dans la ligne (plan E2, B2). La source est citée
 * entre guillemets : le texte reste juste quel que soit le genre, le nombre ou la majuscule de son
 * libellé (nom propre compris), sans accord à écrire.
 * « Non calculé : aucune saisie de « Demandes reçues » pour septembre. »
 * « Non calculé : « Demandes reçues » vaut 0 pour septembre. »
 *
 * Point ouvert pour la coordination : le plan donne seulement « Non calculé : demandes reçues de
 * septembre non saisies. » ; cette forme sans accord le remplace tant qu'elle n'a pas tranché.
 */
export function texteNonCalcule(entree: EntreeNonCalcule): string {
  const quand = quandPeriode(entree.periode, entree.nature, entree.aujourdhui)
  const source = entree.libelleSource ? `« ${entree.libelleSource} »` : null
  if (entree.raison === 'source_non_saisie' || entree.raison === 'precedent_non_saisi') {
    const manquante = entree.manque
      ? quandPeriode(entree.manque.periode, entree.manque.nature, entree.aujourdhui)
      : quand
    return source
      ? terminerPhrase(`${NON_CALCULE} : aucune saisie de ${source} pour ${manquante}`)
      : terminerPhrase(`${NON_CALCULE} : une saisie de ${manquante} manque`)
  }
  if (entree.raison === 'bas_nul') {
    return source
      ? terminerPhrase(`${NON_CALCULE} : ${source} vaut 0 pour ${quand}`)
      : terminerPhrase(`${NON_CALCULE} : le total de comparaison vaut 0 pour ${quand}`)
  }
  return `${NON_CALCULE}.`
}

/** Une ligne de `v_calcul` et ce qu'il faut en plus pour l'écrire. */
export interface EntreeCalcul {
  libelle: string
  nature: NatureIndicateur
  /** Unité du haut : celle d'une moyenne et des valeurs entre parenthèses. */
  unite: UniteIndicateur
  ligne: Pick<
    LigneVue<'v_calcul'>,
    | 'calcul'
    | 'periode'
    | 'haut'
    | 'bas'
    | 'resultat'
    | 'annee_resultat'
    | 'annee_nb_periodes'
    | 'annee_nb_attendues'
    | 'non_calcule_raison'
  >
  /** Départ de la somme de l'année, déjà écrit (« Depuis janvier ») ; sinon « Sur l'année ». */
  depuis?: string | null
  /** Libellé de la source qui manque, pour le « Non calculé ». */
  libelleSource?: string | null
  /** Jour de Paris (`v_semaine.aujourdhui`) : un mois d'une autre année porte son année. */
  aujourdhui?: DateIso
}

/**
 * Ligne d'un calcul (BRIEF règle 4, configuration-indicateurs.md 3.4) :
 * « Taux de résolution : 80 % en septembre (16 sur 20). Depuis janvier : 78 % (9 mois sur 9). »
 * Un calcul sans résultat rend seulement le texte du « Non calculé » : le libellé de la ligne est
 * déjà affiché à côté. La somme de l'année est un rapport de sommes, jamais une moyenne de taux.
 */
export function phraseCalcul(entree: EntreeCalcul): string {
  const { ligne, libelle, nature, unite } = entree
  if (ligne.resultat === null) {
    return texteNonCalcule({
      raison: ligne.non_calcule_raison,
      nature,
      periode: ligne.periode,
      libelleSource: entree.libelleSource,
      aujourdhui: entree.aujourdhui,
    })
  }
  const valeur = formaterResultatCalcul(ligne.calcul, ligne.resultat, unite)
  const quand = quandPeriode(ligne.periode, nature, entree.aujourdhui)
  const quandPhrase = nature === 'mois' ? `en ${quand}` : quand
  const detail =
    ligne.haut !== null && ligne.bas !== null
      ? detailCalcul(ligne.calcul, ligne.haut, ligne.bas, unite)
      : ''
  const periode = terminerPhrase(`${libelle} : ${valeur} ${quandPhrase}${detail}`)
  if (
    ligne.annee_resultat === null ||
    ligne.annee_nb_periodes === null ||
    ligne.annee_nb_attendues === null
  ) {
    return periode
  }
  const annee = formaterResultatCalcul(ligne.calcul, ligne.annee_resultat, unite)
  const completude = libelleCompletudePeriodes(
    ligne.annee_nb_periodes,
    ligne.annee_nb_attendues,
    nature,
  )
  return `${periode} ${entree.depuis ?? "Sur l'année"} : ${annee} (${completude}).`
}

/**
 * Détail entre parenthèses (avec son espace d'attaque), ou rien. Une unité d'heure n'a pas de
 * détail : le haut est une somme de minutes, que `formaterValeur` refuse au-delà de 23 h 59 et que
 * personne ne lirait. La date du bas « à ce jour » de plus de 30 jours n'est pas écrite : `v_calcul`
 * ne l'expose pas (point ouvert, B2).
 */
export function detailCalcul(
  calcul: CalculIndicateur,
  haut: number,
  bas: number,
  unite: UniteIndicateur,
  ecartPct: number | null = null,
): string {
  if (unite === 'heure' || calcul === 'somme') return ''
  if (calcul === 'difference') {
    return ` (${lier(formaterValeur(haut, unite), 'moins', formaterValeur(bas, unite))})`
  }
  if (calcul === 'evolution') {
    const pourcentage = ecartPct === null ? '' : `, ${formaterEcartPourcentage(ecartPct)}`
    return ` (${lier(formaterValeur(haut, unite), 'contre', formaterValeur(bas, unite))}${pourcentage})`
  }
  const lienDuHaut = calcul === 'taux' ? 'sur' : 'pour'
  const hautEcrit = calcul === 'taux' ? nombre(haut) : formaterValeur(haut, unite)
  return ` (${lier(hautEcrit, lienDuHaut, nombre(bas))})`
}

/** Deux nombres et leur lien, qui restent sur la même ligne : « 16 sur 20 ». */
export function lier(haut: string, lien: string, bas: string): string {
  return `${haut}${ESPACE_INSECABLE}${lien}${ESPACE_INSECABLE}${bas}`
}

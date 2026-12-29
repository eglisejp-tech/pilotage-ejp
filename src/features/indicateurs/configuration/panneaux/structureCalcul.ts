// Structure d'un calcul qu'on remplace (lot L1, T81) : le panneau garde la sorte, le rythme, les
// décalages et les comptages d'événements ; seuls changent le nom, la définition et les indicateurs
// choisis. Fonctions pures ; la base (`remplacer_calcul`) reste l'autorité.

import type { LigneTerme } from '@/data/indicateursEcriture'
import type { SourceCalcul } from '@/features/indicateurs/configuration/panneaux/apercu'
import {
  formaterEcartMinutes,
  formaterEcartPourcentage,
  formaterResultatCalcul,
} from '@/lib/metier/indicateurs'
import type { CalculIndicateur, ComptageTerme, RoleTerme, UniteIndicateur } from '@/lib/base'
import { nombre } from '@/lib/metier/texte'
import { formaterValeur } from '@/lib/metier/unites'

/**
 * Vrai si le calcul se remplace en gardant sa structure : une différence, une somme, une évolution,
 * ou un taux et une moyenne que « Chiffre du haut, chiffre du bas » ne suffit pas à décrire (plus de
 * deux chiffres, un décalage, un comptage d'événements). Un taux simple garde son formulaire, où la
 * façon d'afficher se choisit.
 */
export function gardeStructure(calcul: CalculIndicateur, termes: readonly LigneTerme[]): boolean {
  if (calcul !== 'taux' && calcul !== 'moyenne') return true
  return termes.length > 2 || termes.some((terme) => terme.comptage !== null || terme.decalage > 0)
}

const ROLES: Record<Exclude<RoleTerme, 'terme'>, string> = {
  haut: 'Chiffre du haut',
  bas: 'Chiffre du bas',
  plus: 'Chiffre de départ',
  moins: 'Chiffre à retirer',
}

const COMPTAGES: Record<ComptageTerme, string> = {
  prevus: 'Événements prévus',
  realises: 'Événements réalisés',
  annules: 'Événements annulés',
  reportes: 'Événements reportés',
  en_attente: 'Événements à venir',
  sans_etat_final: 'Événements sans état final',
}

function lecture(terme: LigneTerme): string | undefined {
  const phrases: string[] = []
  if (terme.agregat === 'somme_dimanches_du_mois') phrases.push('La somme des dimanches du mois.')
  if (terme.agregat === 'fin_de_mois') phrases.push('La valeur à la fin du mois.')
  if (terme.decalage > 0) phrases.push(`Lu ${nombre(terme.decalage)} mois plus tôt.`)
  return phrases.length === 0 ? undefined : phrases.join(' ')
}

/** Un chiffre du calcul, tel que le panneau le montre. */
export interface ChampTerme {
  ordre: number
  /** « Chiffre à retirer », « Chiffre à additionner 2 ». */
  libelle: string
  /** Comptage d'événements de l'église, qui ne se change pas ; `null` : un indicateur à choisir. */
  comptage: string | null
  /** Ce que le calcul lit de ce chiffre : « La somme des dimanches du mois. » */
  note: string | undefined
  sourceId: string
  /** Les indicateurs qui peuvent prendre sa place : même rythme, même type de nombre. */
  options: readonly SourceCalcul[]
}

const memeFamille = (unite: UniteIndicateur) => (unite === 'grand_nombre' ? 'nombre' : unite)

export function champsDesTermes(
  calcul: CalculIndicateur,
  termes: readonly LigneTerme[],
  sources: readonly SourceCalcul[],
): ChampTerme[] {
  const ranges = [...termes].sort((a, b) => a.ordre - b.ordre)
  return ranges.map((terme) => {
    const memeRole = ranges.filter((autre) => autre.role === terme.role)
    const role =
      terme.role === 'terme'
        ? calcul === 'evolution'
          ? 'Chiffre suivi'
          : 'Chiffre à additionner'
        : ROLES[terme.role]
    const actuelle = sources.find((source) => source.id === terme.source_id)
    return {
      ordre: terme.ordre,
      libelle: memeRole.length > 1 ? `${role} ${memeRole.indexOf(terme) + 1}` : role,
      comptage: terme.comptage === null ? null : COMPTAGES[terme.comptage],
      note: lecture(terme),
      sourceId: terme.source_id ?? '',
      options:
        actuelle === undefined
          ? []
          : sources.filter(
              (source) =>
                source.nature === actuelle.nature &&
                memeFamille(source.unite) === memeFamille(actuelle.unite),
            ),
    }
  })
}

/**
 * Les champs dont l'indicateur est déjà pris par un champ plus haut, lu de la même façon : la base
 * accepte deux fois le même indicateur si l'agrégat ou le décalage diffère (ce que dit la note).
 */
export function champsEnDouble(
  champs: readonly ChampTerme[],
  choix: Readonly<Record<number, string>>,
): number[] {
  const pris = new Set<string>()
  return champs.flatMap((champ) => {
    const sourceId = choix[champ.ordre]
    if (champ.comptage !== null || !sourceId) return []
    const cle = `${sourceId}|${champ.note ?? ''}`
    if (pris.has(cle)) return [champ.ordre]
    pris.add(cle)
    return []
  })
}

/**
 * L'aperçu d'un calcul étendu, avec des nombres d'exemple, dans l'unité de ses chiffres. L'écart de
 * deux heures se lit en minutes de retard, comme sur la fiche.
 */
export function apercuEtendu(
  calcul: 'difference' | 'somme' | 'evolution',
  uniteDesChiffres: UniteIndicateur = 'nombre',
): string {
  if (calcul === 'difference' && uniteDesChiffres === 'heure') {
    return `Par exemple : ${formaterValeur(607, 'heure')} moins ${formaterValeur(600, 'heure')}, soit ${formaterEcartMinutes(7)}`
  }
  const unite = uniteDesChiffres === 'heure' ? 'nombre' : uniteDesChiffres
  const ecrire = (valeur: number) => formaterValeur(valeur, unite)
  switch (calcul) {
    case 'difference':
      return `Par exemple : ${ecrire(120)} moins ${ecrire(85)}, soit ${formaterResultatCalcul('difference', 35, unite)}`
    case 'somme':
      return `Par exemple : ${ecrire(12)} et ${ecrire(8)}, soit ${formaterResultatCalcul('somme', 20, unite)}`
    case 'evolution':
      return `Par exemple : ${ecrire(120)} contre ${ecrire(100)} la fois d'avant, soit ${formaterResultatCalcul('evolution', 20, unite)} (${formaterEcartPourcentage(20)})`
  }
}

import { describe, expect, it } from 'vitest'
import type { LigneTerme } from '@/data/indicateursEcriture'
import { termeSimple } from '@/features/indicateurs/configuration/apercu/simulation'
import type { SourceCalcul } from '@/features/indicateurs/configuration/panneaux/apercu'
import {
  apercuEtendu,
  champsDesTermes,
  champsEnDouble,
  gardeStructure,
} from '@/features/indicateurs/configuration/panneaux/structureCalcul'
import type { ChampTerme } from '@/features/indicateurs/configuration/panneaux/structureCalcul'

const source = (id: string, champs: Partial<SourceCalcul> = {}): SourceCalcul => ({
  id,
  libelle: id,
  nature: 'mois',
  unite: 'nombre',
  jamaisSaisi: false,
  ...champs,
})
const SOURCES = [
  source('a'),
  source('b', { unite: 'grand_nombre' }),
  source('euros', { unite: 'euros' }),
  source('dim', { nature: 'dimanche' }),
]
const simple = [termeSimple('c', 1, 'haut', 'a'), termeSimple('c', 2, 'bas', 'b')]

describe('gardeStructure', () => {
  it('les trois sortes étendues, et le taux que deux chiffres ne décrivent pas', () => {
    expect(gardeStructure('taux', simple)).toBe(false)
    expect(gardeStructure('moyenne', simple)).toBe(false)
    expect(gardeStructure('difference', simple)).toBe(true)
    expect(gardeStructure('somme', simple)).toBe(true)
    expect(gardeStructure('evolution', simple.slice(0, 1))).toBe(true)
    expect(gardeStructure('taux', [...simple, termeSimple('c', 3, 'bas', 'a')])).toBe(true)
    const change = (champs: Partial<LigneTerme>) =>
      simple.map((terme) => (terme.role === 'bas' ? { ...terme, ...champs } : terme))
    expect(gardeStructure('taux', change({ decalage: 1 }))).toBe(true)
    expect(gardeStructure('taux', change({ source_id: null, comptage: 'realises' }))).toBe(true)
  })
})

describe('champsDesTermes', () => {
  it('nomme chaque chiffre selon sa place, dans l’ordre des termes', () => {
    const difference = [termeSimple('c', 2, 'moins', 'b'), termeSimple('c', 1, 'plus', 'a')]
    expect(champsDesTermes('difference', difference, SOURCES)).toMatchObject([
      { libelle: 'Chiffre de départ', sourceId: 'a', note: undefined },
      { libelle: 'Chiffre à retirer', sourceId: 'b' },
    ])
    const somme = [termeSimple('c', 1, 'terme', 'a'), termeSimple('c', 2, 'terme', 'b')]
    expect(champsDesTermes('somme', somme, SOURCES).map((champ) => champ.libelle)).toEqual([
      'Chiffre à additionner 1',
      'Chiffre à additionner 2',
    ])
    expect(champsDesTermes('evolution', somme.slice(0, 1), SOURCES)[0]?.libelle).toBe(
      'Chiffre suivi',
    )
  })

  it('ne propose que le même rythme et le même type de nombre', () => {
    const [champ] = champsDesTermes('evolution', [termeSimple('c', 1, 'terme', 'a')], SOURCES)
    expect(champ?.options.map((option) => option.id)).toEqual(['a', 'b'])
  })

  it('dit ce que le calcul lit, et montre un comptage sans le proposer au choix', () => {
    const termes: LigneTerme[] = [
      {
        ...termeSimple('c', 1, 'haut', 'dim'),
        agregat: 'somme_dimanches_du_mois',
        decalage: 3,
      },
      { ...termeSimple('c', 2, 'bas', ''), source_id: null, comptage: 'sans_etat_final' },
    ]
    expect(champsDesTermes('taux', termes, SOURCES)).toMatchObject([
      { note: 'La somme des dimanches du mois. Lu 3 mois plus tôt.', comptage: null },
      { comptage: 'Événements sans état final', options: [], sourceId: '' },
    ])
  })
})

describe('apercuEtendu', () => {
  it('un exemple par sorte', () => {
    expect(apercuEtendu('difference')).toBe('Par exemple : 120 moins 85, soit 35')
    expect(apercuEtendu('somme')).toBe('Par exemple : 12 et 8, soit 20')
    expect(apercuEtendu('evolution')).toBe(
      "Par exemple : 120 contre 100 la fois d'avant, soit +20 (+20\u00a0%)",
    )
  })

  it("dans l'unité des chiffres : des euros, ou un écart d'heures en minutes", () => {
    expect(apercuEtendu('difference', 'euros').replaceAll('\u00a0', ' ')).toBe(
      'Par exemple : 120 € moins 85 €, soit 35 €',
    )
    expect(apercuEtendu('difference', 'heure').replaceAll('\u00a0', ' ')).toMatch(
      /^Par exemple : 10 h 07 moins 10 h( 00)?, soit 7 min de retard$/,
    )
  })
})

describe('champsEnDouble', () => {
  const champ = (ordre: number, note?: string, comptage: string | null = null): ChampTerme => ({
    ordre,
    libelle: 'Chiffre',
    comptage,
    note,
    sourceId: '',
    options: [],
  })

  it('le second champ qui reprend le même indicateur, lu de la même façon', () => {
    expect(champsEnDouble([champ(1), champ(2), champ(3)], { 1: 'a', 2: 'b', 3: 'a' })).toEqual([3])
  })

  it('pas un même indicateur lu un autre mois, ni un champ vide, ni un comptage', () => {
    const champs = [
      champ(1),
      champ(2, 'Lu 1 mois plus tôt.'),
      champ(3),
      champ(4),
      champ(5, undefined, 'x'),
    ]
    expect(champsEnDouble(champs, { 1: 'a', 2: 'a', 3: '', 4: '', 5: 'a' })).toEqual([])
  })
})

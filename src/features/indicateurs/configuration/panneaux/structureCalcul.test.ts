import { describe, expect, it } from 'vitest'
import type { LigneTerme } from '@/data/indicateursEcriture'
import { termeSimple } from '@/features/indicateurs/configuration/apercu/simulation'
import type { SourceCalcul } from '@/features/indicateurs/configuration/panneaux/apercu'
import {
  apercuEtendu,
  champsDesTermes,
  gardeStructure,
} from '@/features/indicateurs/configuration/panneaux/structureCalcul'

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
})

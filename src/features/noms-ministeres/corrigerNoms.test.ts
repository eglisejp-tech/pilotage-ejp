import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { avecNomsAJour, corrigerNoms } from '@/features/noms-ministeres/corrigerNoms'
import { CLE_SESSION } from '@/lib/requetes'

const noms = new Map([
  ['m1', 'Intégration'],
  ['m2', 'Social'],
])

describe('avecNomsAJour', () => {
  it('la liste des ministères, et le tableau qui porte ministere_id', () => {
    expect(
      avecNomsAJour(
        [
          { id: 'm1', code: null, nom: 'Intégrations' },
          { ministere_id: 'm1', nom: 'Intégrations', description: 'Accueil' },
        ],
        noms,
      ),
    ).toEqual([
      { id: 'm1', code: null, nom: 'Intégration' },
      { ministere_id: 'm1', nom: 'Intégration', description: 'Accueil' },
    ])
  })

  it('ministere_nom dans des pages (journal), sans toucher aux autres champs', () => {
    const ligne = {
      id: 7,
      ministere_id: 'm1',
      ministere_nom: 'Intégrations',
      cible_texte: 'Intégrations',
    }
    expect(avecNomsAJour({ pages: [{ lignes: [ligne] }], pageParams: [null] }, noms)).toEqual({
      pages: [{ lignes: [{ ...ligne, ministere_nom: 'Intégration' }] }],
      pageParams: [null],
    })
  })

  it('la même référence si rien ne change', () => {
    const donnee = {
      liste: [
        { id: 'm2', nom: 'Social' },
        { id: 'x', nom: 'Inconnu' },
      ],
      vide: null,
    }
    expect(avecNomsAJour(donnee, noms)).toBe(donnee)
  })

  it('un nom absent reste absent, une Map et une date sont laissées', () => {
    const donnee = { ministere_id: 'm1', ministere_nom: null, table: new Map([['m1', 'a']]) }
    expect(avecNomsAJour(donnee, noms)).toBe(donnee)
  })
})

describe('corrigerNoms', () => {
  it('corrige chaque lecture, sans changer sa date ni toucher à la session', () => {
    const client = new QueryClient()
    const session = { compte: { id: 'm1', nom: 'Intégrations' } }
    client.setQueryData(['ministeres', 'liste'], [{ id: 'm1', nom: 'Intégrations' }], {
      updatedAt: 5,
    })
    client.setQueryData(CLE_SESSION, session)
    corrigerNoms(client, noms)
    expect(client.getQueryData(['ministeres', 'liste'])).toEqual([{ id: 'm1', nom: 'Intégration' }])
    expect(client.getQueryState(['ministeres', 'liste'])?.dataUpdatedAt).toBe(5)
    expect(client.getQueryData(CLE_SESSION)).toBe(session)
  })

  it('laisse une lecture à refaire : elle reste à refaire', async () => {
    const client = new QueryClient()
    client.setQueryData(['ministeres', 'liste'], [{ id: 'm1', nom: 'Intégrations' }])
    await client.invalidateQueries({ queryKey: ['ministeres'] })
    corrigerNoms(client, noms)
    expect(client.getQueryState(['ministeres', 'liste'])?.isInvalidated).toBe(true)
  })
})

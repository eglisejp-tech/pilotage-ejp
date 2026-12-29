import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lireMinisteres } from '@/data/ministeres'
import { INTERVALLE_NOMS, useNomsAJour } from '@/features/noms-ministeres/useNomsAJour'
import { CLE_SESSION } from '@/lib/requetes'

vi.mock('@/data/ministeres', () => ({ lireMinisteres: vi.fn() }))

const lecture = vi.mocked(lireMinisteres)
const liste = (nom: string) => [{ id: 'm1', code: null, nom, desactive_le: null }]

/** Un écran ouvert : le nom du ministère, et une saisie en cours. */
function Ecran() {
  useNomsAJour()
  const { data } = useQuery({
    queryKey: ['ministeres', 'liste'],
    queryFn: () => liste('Intégrations'),
    staleTime: Infinity,
  })
  return (
    <>
      <p>{data?.[0]?.nom}</p>
      <input aria-label="Saisie" />
    </>
  )
}

function afficher() {
  const client = new QueryClient()
  client.setQueryData(CLE_SESSION, {
    statut: 'connecte',
    email: null,
    compte: { type: 'ministere', ministereId: 'm1', libelle: 'Ministère Intégrations' },
  })
  render(
    <QueryClientProvider client={client}>
      <Ecran />
    </QueryClientProvider>,
  )
  return client
}

const avancer = (duree: number) => act(() => vi.advanceTimersByTimeAsync(duree))

describe('useNomsAJour', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    lecture.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('le nouveau nom arrive en une minute, sans toucher à la saisie en cours', async () => {
    lecture.mockResolvedValue(liste('Intégration'))
    const client = afficher()
    await avancer(10)
    expect(lecture).not.toHaveBeenCalled()
    const saisie = screen.getByLabelText<HTMLInputElement>('Saisie')
    saisie.value = 'Un texte en cours'
    saisie.focus()
    expect(screen.getByText('Intégrations')).toBeInTheDocument()

    await avancer(INTERVALLE_NOMS)
    expect(screen.getByText('Intégration')).toBeInTheDocument()
    expect(screen.getByLabelText('Saisie')).toBe(saisie)
    expect(saisie).toHaveValue('Un texte en cours')
    expect(saisie).toHaveFocus()
    expect(client.getQueryData(CLE_SESSION)).toMatchObject({
      compte: { libelle: 'Ministère Intégration' },
    })
  })

  it('un échec ne change rien, la relecture suivante corrige', async () => {
    lecture
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValue(liste('Intégration'))
    afficher()
    await avancer(INTERVALLE_NOMS + 10)
    expect(screen.getByText('Intégrations')).toBeInTheDocument()
    await avancer(INTERVALLE_NOMS)
    expect(screen.getByText('Intégration')).toBeInTheDocument()
  })
})

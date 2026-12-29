import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { lireMinisteres } from '@/data/ministeres'
import type { MinistereListe } from '@/data/ministeres'
import { CLE_NOMS_MINISTERES, corrigerNoms } from '@/features/noms-ministeres/corrigerNoms'
import type { NomsMinisteres } from '@/features/noms-ministeres/corrigerNoms'
import type { EtatSession } from '@/features/session/etat'
import { CLE_SESSION } from '@/lib/requetes'

/** Une minute, plus la réponse, entre la correction d'un nom et son affichage sur un écran ouvert. */
export const INTERVALLE_NOMS = 60_000

const AUCUNE_LECTURE: MinistereListe[] = []

/**
 * Le libellé de l'en-tête suit le nom du ministère connecté, sans relire la session. La base impose
 * ce libellé (« Ministère » suivi du nom, 60 caractères) à la création et à la correction.
 */
function avecLibelleAJour(
  etat: EtatSession | undefined,
  noms: NomsMinisteres,
): EtatSession | undefined {
  if (etat?.statut !== 'connecte') return etat
  const { compte } = etat
  if (compte.type !== 'ministere' || compte.ministereId === null) return etat
  const nom = noms.get(compte.ministereId)
  if (nom === undefined) return etat
  const libelle = `Ministère ${nom}`.slice(0, 60)
  return libelle === compte.libelle ? etat : { ...etat, compte: { ...compte, libelle } }
}

/**
 * Noms des ministères à jour sur les écrans ouverts (T80) : relus chaque minute tant que l'onglet
 * est visible, au retour sur l'onglet et au retour du réseau. Rien n'est lu à l'ouverture : l'écran
 * vient de lire les siens. Un échec ne se voit pas : la relecture suivante corrige.
 */
export function useNomsAJour(): void {
  const client = useQueryClient()
  const { data, dataUpdatedAt } = useQuery({
    queryKey: CLE_NOMS_MINISTERES,
    queryFn: lireMinisteres,
    initialData: AUCUNE_LECTURE,
    staleTime: Infinity,
    refetchInterval: INTERVALLE_NOMS,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    retry: false,
  })

  // `dataUpdatedAt` : comparer à chaque relecture, même si la liste n'a pas changé. Un écran dont la
  // lecture était partie avant la correction a pu remettre l'ancien nom.
  useEffect(() => {
    if (data.length === 0) return
    const noms = new Map(data.map((ministere) => [ministere.id, ministere.nom]))
    corrigerNoms(client, noms)
    const etat = client.getQueryData<EtatSession>(CLE_SESSION)
    const suivant = avecLibelleAJour(etat, noms)
    if (suivant !== etat) client.setQueryData<EtatSession>(CLE_SESSION, suivant)
  }, [client, data, dataUpdatedAt])
}

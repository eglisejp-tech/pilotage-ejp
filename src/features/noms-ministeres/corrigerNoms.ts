// Nom d'un ministère corrigé (T80) : le nouveau nom remplace l'ancien dans les données déjà lues,
// sans relire les écrans. Une relecture ratée remplacerait leur contenu par une erreur et pourrait
// fermer une saisie en cours ; une correction du cache n'envoie rien et ne peut pas échouer.

import type { QueryClient } from '@tanstack/react-query'
import { CLE_SESSION } from '@/lib/requetes'

/** Clé de la relecture des noms, à part des écrans : son échec ne se voit nulle part. */
export const CLE_NOMS_MINISTERES = ['noms-ministeres'] as const

/** Nom de chaque ministère, par identifiant. */
export type NomsMinisteres = ReadonlyMap<string, string>

function estObjetSimple(valeur: unknown): valeur is Record<string, unknown> {
  return (
    typeof valeur === 'object' &&
    valeur !== null &&
    Object.getPrototypeOf(valeur) === Object.prototype
  )
}

function nomDe(noms: NomsMinisteres, identifiant: unknown): string | undefined {
  return typeof identifiant === 'string' ? noms.get(identifiant) : undefined
}

/**
 * La même donnée, avec les noms à jour. Deux formes portent un nom de ministère : `nom` à côté de
 * l'identifiant du ministère (`id` ou `ministere_id`), et `ministere_nom` à côté de `ministere_id`.
 * Une lecture qui en ajouterait une autre se complète ici. Rend la même référence si rien ne change.
 */
export function avecNomsAJour(donnee: unknown, noms: NomsMinisteres): unknown {
  if (Array.isArray(donnee)) {
    const elements: unknown[] = donnee
    const corriges = elements.map((element) => avecNomsAJour(element, noms))
    return corriges.some((element, rang) => element !== elements[rang]) ? corriges : donnee
  }
  if (!estObjetSimple(donnee)) return donnee
  const nomDuMinistere = nomDe(noms, donnee.ministere_id)
  const nom = nomDe(noms, donnee.id) ?? nomDuMinistere
  let change = false
  const corrige = Object.fromEntries(
    Object.entries(donnee).map(([champ, valeur]) => {
      const attendu = champ === 'nom' ? nom : champ === 'ministere_nom' ? nomDuMinistere : undefined
      const suivante =
        attendu !== undefined && typeof valeur === 'string' ? attendu : avecNomsAJour(valeur, noms)
      if (suivante !== valeur) change = true
      return [champ, suivante]
    }),
  )
  return change ? corrige : donnee
}

/**
 * Applique les noms à toutes les données lues, sauf l'état de session. Une donnée en erreur ou déjà
 * à relire est laissée : l'écrire effacerait cet état, et sa prochaine lecture apporte le nom.
 */
export function corrigerNoms(client: QueryClient, noms: NomsMinisteres): void {
  for (const requete of client.getQueryCache().getAll()) {
    const { queryKey, state } = requete
    if (queryKey[0] === CLE_SESSION[0] || queryKey[0] === CLE_NOMS_MINISTERES[0]) continue
    if (state.status !== 'success' || state.isInvalidated) continue
    const corrigee = avecNomsAJour(state.data, noms)
    if (corrigee !== state.data) {
      client.setQueryData(queryKey, corrigee, { updatedAt: state.dataUpdatedAt })
    }
  }
}

import { TEXTES_COMPTES } from '@/features/comptes/textes'
import type { LigneCompte } from '@/features/comptes/types'

/** Ce qu'un bouton d'une ligne déclenche. */
export type ActionLigne =
  | 'creer'
  | 'relancer'
  | 'corriger'
  | 'refaire'
  | 'desactiver'
  | 'reactiver'
  | 'renommer'
  | 'supprimer'

/** Actions rares d'un ministère, dites par un lien en fin de ligne (T69, proposition 12). */
export const ACTIONS_EN_LIEN: ReadonlySet<ActionLigne> = new Set(['renommer', 'supprimer'])

/**
 * Liens d'un ministère géré par EJP Tech (`suppression` lue) : « Corriger le nom » (T80), sauf
 * pour un ministère de référence (FIJ, Coordination : la base refuse), puis « Supprimer » (T75).
 */
function liensDuMinistere(suppression: LigneCompte['suppression']): ActionLigne[] {
  if (suppression === null) return []
  const reference = suppression.raisons.some((raison) => raison.code === 'ministere_de_reference')
  return reference ? ['supprimer'] : ['renommer', 'supprimer']
}

/**
 * Boutons d'une ligne selon son état (BRIEF, section 9 ; LISEZMOI, écarts de 13) : « Renvoyer
 * l'invitation » tant que l'adresse n'est pas confirmée, « Corriger l'adresse » tant que le compte
 * n'est pas activé (T74), « Refaire l'activation » une fois le code activé, « Réactiver » pour un
 * compte désactivé, « Créer le compte » pour un ministère actif qui n'en a pas. « Désactiver » sur
 * tout compte actif ; « Corriger le nom » (T80) puis « Supprimer » en dernier sur chaque
 * ministère, qu'il se supprime ou non : la fenêtre dit pourquoi s'il ne se supprime pas (T75).
 */
export function actionsDeLaLigne(ligne: Pick<LigneCompte, 'etat' | 'suppression'>): ActionLigne[] {
  const liens = liensDuMinistere(ligne.suppression)
  switch (ligne.etat) {
    case 'sans_compte':
      return ['creer', ...liens]
    case 'invitation_envoyee':
      return ['relancer', 'corriger', 'desactiver', ...liens]
    case 'a_activer':
      return ['corriger', 'desactiver', ...liens]
    case 'activee':
      return ['refaire', 'desactiver', ...liens]
    case 'desactive':
      return ['reactiver', ...liens]
  }
}

export const LIBELLES_ACTIONS: Readonly<Record<ActionLigne, string>> = {
  creer: TEXTES_COMPTES.creerCompte,
  relancer: TEXTES_COMPTES.relancer,
  corriger: TEXTES_COMPTES.corrigerAdresse,
  refaire: TEXTES_COMPTES.refaireActivation,
  desactiver: TEXTES_COMPTES.desactiver,
  reactiver: TEXTES_COMPTES.reactiver,
  renommer: TEXTES_COMPTES.corrigerNom,
  supprimer: TEXTES_COMPTES.supprimer,
}

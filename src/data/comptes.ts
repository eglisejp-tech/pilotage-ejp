// Ministères et comptes (écran 13, lot L1) : lectures de l'administration de l'église et d'EJP
// Tech, puis appels des sept Edge Functions de comptes, par EJP Tech seul (T60 et T74 ; BRIEF,
// section 8, « Les Edge Functions »), et de la fonction `corriger_nom_ministere` de la base (T80,
// EJP Tech seul). Une fonction par requête. Les lectures passent par la RLS :
// `v_etat_comptes` ne rend des lignes qu'à l'administration et à EJP Tech, en aal2 ;
// `v_comptes_jamais_actives` (T74), qu'à EJP Tech ; la fonction `raisons_suppression_ministere`
// (T75) refuse tout autre profil qu'EJP Tech. Les
// écritures ne passent jamais par une table : chaque action appelle
// sa fonction par `functions.invoke`, avec le jeton de la session (la clé secrète reste dans la
// fonction). Chaque demande est validée par les schémas partagés avec les fonctions
// (`supabase/functions/_shared/schemas.ts`) avant tout appel, et chaque code d'erreur de la
// réponse (`{ erreur: '<code>' }`) devient une phrase en français.

import { FunctionsHttpError } from '@supabase/supabase-js'
import { z } from 'zod'
import type { CodeErreur } from '../../supabase/functions/_shared/http.ts'
import {
  schemaCibleCompte,
  schemaCibleMinistere,
  schemaCorrigerAdresse,
  schemaCreerCompte,
  type DemandeCreerCompte,
} from '../../supabase/functions/_shared/schemas.ts'
import { classer } from '@/data/echecEnvoi'
import { envoyer } from '@/data/envoi'
import { MESSAGES_COMMUNS } from '@/data/messagesBase'
import type { LigneRaisonSuppression, LigneVue } from '@/lib/base'
import { supabase } from '@/lib/supabase'

export type LigneEtatCompte = LigneVue<'v_etat_comptes'>

const [optionMinistere] = schemaCreerCompte.options
const [, nouveauMinistere] = optionMinistere.shape.ministere.options

/**
 * Demande de `corriger_nom_ministere` (T80) : le ministère par son identifiant, et son nom lu
 * comme à la création (`creer-compte` : sans espaces de bord, 1 à 50 caractères).
 */
export const schemaCorrigerNom = z.strictObject({
  ministere_id: schemaCibleMinistere.shape.ministere_id,
  nom: nouveauMinistere.shape.nom,
})

/** Les sept Edge Functions de comptes. */
export type FonctionCompte =
  | 'creer-compte'
  | 'relancer-invitation'
  | 'desactiver-compte'
  | 'reactiver-compte'
  | 'reinitialiser-2fa'
  | 'corriger-adresse'
  | 'supprimer-ministere'

/** Code de refus d'une fonction, ou `connexion` quand la réponse n'est pas arrivée. */
export type CodeErreurCompte = CodeErreur | 'connexion'

/**
 * Chaque code de réponse des fonctions, en français simple (contrat commun : « traduit en
 * français par le front »). Le type impose une phrase pour chaque code de `_shared/http.ts`.
 * `connexion` : la réponse n'est pas arrivée (réseau, délai de 10 s), mais la fonction a pu
 * aboutir (compte créé, invitation partie). L'écran relit la liste ; la phrase demande de la
 * vérifier avant de réessayer. Revu par T66 (m183 à m193) : seul EJP Tech appelle ces fonctions
 * (T60), aucune phrase ne lui dit donc de « prévenir EJP Tech ».
 */
export const MESSAGES_ERREURS_COMPTES: Readonly<Record<CodeErreurCompte, string>> = {
  /** Issue inconnue (aucune réponse, réponse perdue ou illisible, délai) : la phrase commune (T76). */
  connexion: MESSAGES_COMMUNS.peutEtreFait,
  /** Refus d'un panneau ; une action de ligne ou de fenêtre dit `REFUS_ACTION_COMPTE` (m186). */
  requete_invalide: 'Vérifiez les champs, puis réessayez.',
  methode_non_autorisee: "La demande n'a pas pu être envoyée. Réessayez.",
  // Une seule phrase pour une connexion qui a pris fin (T66, m017).
  non_authentifie: 'Votre connexion a expiré. Reconnectez-vous.',
  session_revoquee: 'Votre connexion a expiré. Reconnectez-vous.',
  double_authentification_requise: 'Votre connexion a expiré. Reconnectez-vous.',
  acces_refuse: 'Votre compte ne permet pas de gérer les comptes.',
  type_interdit: 'Ce compte ne peut pas être créé ici. Rechargez la page.',
  // Formule commune « introuvable » (guide 10.10 ; T66), comme la fiche et l'écran Indicateurs.
  ministere_inconnu: 'Ce ministère est introuvable. Rechargez la page.',
  compte_inconnu: 'Ce compte est introuvable. Rechargez la page.',
  propre_compte:
    'Cette action ne se fait pas sur votre propre compte. Demandez-la à un autre compte EJP Tech.',
  adresse_deja_utilisee: 'Cette adresse a déjà un compte. Choisissez une autre adresse.',
  ministere_a_deja_un_compte: 'Ce ministère a déjà un compte actif. Rechargez la page.',
  nom_ministere_deja_pris: 'Un ministère porte déjà ce nom. Choisissez un autre nom.',
  berger_deja_actif: "Le berger a déjà un compte actif. Désactivez-le d'abord.",
  compte_desactive: "Ce compte est désactivé. Réactivez-le d'abord.",
  compte_actif: 'Ce compte est déjà actif. Rechargez la page.',
  invitation_deja_acceptee:
    'Cette invitation est déjà acceptée. Dites à la personne de choisir « Mot de passe oublié ».',
  invitation_trop_recente:
    'Une invitation vient de partir vers cette adresse. Attendez une minute, puis réessayez.',
  /** Proposé (m191) : la liste se relit seule ; recharger ferait perdre la saisie du panneau. */
  conflit: "Une autre modification vient d'avoir lieu. Vérifiez la liste, puis réessayez.",
  invitation_non_envoyee: "L'invitation n'est pas partie. Réessayez dans quelques minutes.",
  /** Proposé (m194) : « Refaire l'activation » interrompue, le compte reste bloqué. */
  activation_incomplete:
    "« Refaire l'activation » n'a pas abouti. Relancez-la avant de prévenir la personne.",
  // T74 (Proposé) : l'écran ne propose ces actions que quand elles sont possibles ; ces refus
  // disent que la liste a changé entre-temps.
  compte_deja_active: 'Ce compte est déjà activé. Rechargez la page.',
  ministere_non_vide: 'Ce ministère a maintenant des données : il ne peut plus être supprimé.',
  ministere_de_reference:
    'Ce ministère fait partie de la liste de référence : il ne se supprime pas.',
  suppression_incomplete:
    "Le ministère est supprimé, mais son adresse reste dans Supabase. Effacez-la en suivant le guide d'exploitation.",
  erreur_interne: "L'action n'a pas abouti. Réessayez dans quelques minutes.",
}

/**
 * Réponse absente pendant une fenêtre de confirmation : la liste est cachée derrière la fenêtre
 * (T66, m183).
 */
export const CONNEXION_FENETRE_COMPTE =
  'La connexion a échoué. Fermez cette fenêtre et vérifiez la liste avant de réessayer.'

/** Demande refusée pour une action sans champ, sur une ligne ou dans une fenêtre (T66, m186). */
export const REFUS_ACTION_COMPTE = "L'action n'a pas abouti. Rechargez la page, puis réessayez."

/** Refus d'une fonction de comptes : son code et sa phrase en français. */
export class ErreurCompte extends Error {
  readonly code: CodeErreurCompte
  /**
   * Référence de l'envoi (T76), à montrer sous la phrase d'un échec technique (`connexion`,
   * `erreur_interne`) ; null pour un refus dit par la fonction.
   */
  readonly reference: string | null

  constructor(code: CodeErreurCompte, reference: string | null = null) {
    super(MESSAGES_ERREURS_COMPTES[code])
    this.name = 'ErreurCompte'
    this.code = code
    this.reference = code === 'connexion' || code === 'erreur_interne' ? reference : null
  }
}

function estCodeConnu(code: unknown): code is CodeErreur {
  // Object.hasOwn : « toString » ou « constructor » (hérités) ne sont pas des codes.
  return (
    typeof code === 'string' &&
    code !== 'connexion' &&
    Object.hasOwn(MESSAGES_ERREURS_COMPTES, code)
  )
}

/**
 * Code de la réponse `{ erreur: '<code>' }` d'une fonction ; `erreur_interne` pour un code
 * inconnu ou un corps illisible, sauf un corps illisible en 5xx (page d'une passerelle, la
 * fonction a peut-être agi) : l'issue est inconnue, `connexion` (T76).
 */
async function codeDeLaReponse(reponse: unknown): Promise<CodeErreurCompte> {
  if (!(reponse instanceof Response)) return 'erreur_interne'
  let corps: unknown
  try {
    corps = await reponse.json()
  } catch {
    return reponse.status >= 500 ? 'connexion' : 'erreur_interne'
  }
  const code =
    typeof corps === 'object' && corps !== null ? (corps as { erreur?: unknown }).erreur : null
  return estCodeConnu(code) ? code : 'erreur_interne'
}

/**
 * Appelle une fonction de comptes avec le jeton de la session. `{ ok: true }` : rien à rendre.
 * Une réponse d'erreur devient une `ErreurCompte` avec son code. Sinon, le classement unique
 * (T76) : une issue inconnue (aucune réponse, réponse perdue, délai) donne « connexion » ; une
 * fonction qui n'a pas tourné (`FunctionsRelayError`) ou un bogue, `erreur_interne`.
 */
async function appelerFonction(fonction: FonctionCompte, corps: object): Promise<void> {
  let resultat: Awaited<ReturnType<ReturnType<typeof supabase>['functions']['invoke']>>
  try {
    resultat = await envoyer(`functions/${fonction}`, () =>
      supabase().functions.invoke(fonction, { body: corps }),
    )
  } catch (erreur) {
    throw echecDeLaFonction(erreur)
  }
  const { error } = resultat
  if (!error) return
  if (error instanceof FunctionsHttpError) {
    throw new ErreurCompte(await codeDeLaReponse(error.context), classer(error).reference)
  }
  throw echecDeLaFonction(error)
}

/**
 * Panne sûre (fonction qui n'a pas tourné, bogue) : `erreur_interne` ; sinon `connexion`. La
 * référence de l'envoi suit (T76) : la même que dans `X-Client-Info`.
 */
function echecDeLaFonction(erreur: unknown): ErreurCompte {
  const { genre, issue, reference } = classer(erreur)
  const panne = issue === 'rien_enregistre' && genre !== 'sans_reponse'
  return new ErreurCompte(panne ? 'erreur_interne' : 'connexion', reference)
}

/**
 * Tous les comptes et leur état (administration en aal2 seulement), dans l'ordre des libellés.
 * Aucune autre lecture ne donne l'adresse d'un compte.
 */
export async function lireEtatComptes(): Promise<LigneEtatCompte[]> {
  const { data, error } = await supabase()
    .from('v_etat_comptes')
    .select('user_id, type, libelle, ministere_id, email, desactive_le, etat')
    .order('libelle', { ascending: true })
  if (error) throw error
  return data
}

/**
 * Indicateurs propres actifs ou à valider de chaque ministère, calculs compris (colonne
 * « Indicateurs », aide `comptes.indicateurs`) : une ligne par indicateur, sans valeur. Les
 * communs (sans ministère) et les retirés n'y sont pas.
 */
export async function lireIndicateursDesMinisteres(): Promise<{ ministere_id: string | null }[]> {
  const { data, error } = await supabase()
    .from('indicateur')
    .select('ministere_id')
    .not('ministere_id', 'is', null)
    .in('etat', ['actif', 'en_attente'])
  if (error) throw error
  return data
}

/**
 * Raisons pour lesquelles un ministère ne se supprime pas (T75), calculées par la base : de tous
 * les ministères (avec la liste), ou d'un seul (relues après un refus de la suppression). Une
 * ligne `sessions_attendues` (bloque faux) dit les sessions qu'il quittera. La base revérifie
 * avec les mêmes règles à la suppression.
 */
export async function lireRaisonsSuppression(
  ministereId?: string,
): Promise<LigneRaisonSuppression[]> {
  const { data, error } = await supabase().rpc(
    'raisons_suppression_ministere',
    ministereId === undefined ? {} : { p_ministere_id: ministereId },
  )
  if (error) throw error
  return data
}

/**
 * Comptes jamais activés (aucun code de double authentification vérifié), désactivés compris
 * (T74) : leur adresse se corrige, à la réactivation aussi.
 */
export async function lireComptesJamaisActives(): Promise<string[]> {
  const { data, error } = await supabase().from('v_comptes_jamais_actives').select('user_id')
  if (error) throw error
  return data.map((ligne) => ligne.user_id)
}

/**
 * Crée un compte (nouveau ministère, ministère existant sans compte, berger, conseil ou EJP
 * Tech) et envoie l'invitation. La demande est validée par le schéma de la fonction : une valeur
 * invalide lève une erreur Zod avant tout appel.
 */
export async function creerCompte(demande: DemandeCreerCompte): Promise<void> {
  await appelerFonction('creer-compte', schemaCreerCompte.parse(demande))
}

/** Renvoie l'invitation d'un compte dont l'adresse n'est pas encore confirmée. */
export async function relancerInvitation(userId: string): Promise<void> {
  await appelerFonction('relancer-invitation', schemaCibleCompte.parse({ user_id: userId }))
}

/** Désactive un compte (et son ministère) : plus de connexion, l'historique reste. */
export async function desactiverCompte(userId: string): Promise<void> {
  await appelerFonction('desactiver-compte', schemaCibleCompte.parse({ user_id: userId }))
}

/** Réactive un compte désactivé (et son ministère). */
export async function reactiverCompte(userId: string): Promise<void> {
  await appelerFonction('reactiver-compte', schemaCibleCompte.parse({ user_id: userId }))
}

/**
 * « Refaire l'activation » : facteurs supprimés, mot de passe remplacé, sessions fermées. La
 * personne repasse par « Mot de passe oublié », puis par l'activation.
 */
export async function reinitialiserDoubleAuthentification(userId: string): Promise<void> {
  await appelerFonction('reinitialiser-2fa', schemaCibleCompte.parse({ user_id: userId }))
}

/**
 * Corrige l'adresse d'un compte jamais activé (T74) : la nouvelle adresse remplace l'ancienne et
 * reçoit l'invitation. Le ministère, ses indicateurs et son historique ne bougent pas.
 */
export async function corrigerAdresse(userId: string, email: string): Promise<void> {
  await appelerFonction('corriger-adresse', schemaCorrigerAdresse.parse({ user_id: userId, email }))
}

/**
 * Corrige le nom d'un ministère (T80) par la fonction `corriger_nom_ministere` de la base, sans
 * Edge Function : le nom n'est pas dans Auth. Le ministère et le nom se valident comme à la
 * création (`schemaCorrigerNom`) avant tout appel. Un refus de la base se lit par le classement
 * commun (`lireRefusNom`, src/features/comptes/refus.ts) : refaire ne double rien, le même nom
 * n'écrit rien.
 */
export async function corrigerNomMinistere(ministereId: string, nom: string): Promise<void> {
  const valeurs = schemaCorrigerNom.parse({ ministere_id: ministereId, nom })
  const { error } = await envoyer('rpc/corriger_nom_ministere', () =>
    supabase().rpc('corriger_nom_ministere', {
      p_ministere_id: valeurs.ministere_id,
      p_nom: valeurs.nom,
    }),
  )
  if (error) throw error
}

/** Supprime un ministère vide, ses indicateurs, son compte et son accès de connexion (T74). */
export async function supprimerMinistere(ministereId: string): Promise<void> {
  await appelerFonction(
    'supprimer-ministere',
    schemaCibleMinistere.parse({ ministere_id: ministereId }),
  )
}

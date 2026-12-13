import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { appelsDe, fauxRequete } from '@/test/fauxRequete'
import type { CodeErreur } from '../../supabase/functions/_shared/http.ts'
import {
  corrigerAdresse,
  corrigerNomMinistere,
  creerCompte,
  desactiverCompte,
  ErreurCompte,
  lireComptesJamaisActives,
  lireEtatComptes,
  lireIndicateursDesMinisteres,
  lireRaisonsSuppression,
  MESSAGES_ERREURS_COMPTES,
  reactiverCompte,
  reinitialiserDoubleAuthentification,
  relancerInvitation,
  supprimerMinistere,
} from './comptes'

const courant = vi.hoisted(() => ({ client: undefined as unknown }))
vi.mock('@/lib/supabase', () => ({ supabase: () => courant.client }))

const COMPTE = '20000000-0000-4000-8000-000000000014'
const FIJ = '10000000-0000-4000-8000-000000000006'
/** Tiret cadratin et demi-cadratin, interdits dans les textes (écrits par leur code). */
const TIRETS = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`)

type ReponseInvoke = { data: unknown; error: unknown }

/** Faux client : les requêtes de `fauxRequete`, plus `functions.invoke` pour les fonctions. */
function installer(invoke: () => Promise<ReponseInvoke> = () => ok()) {
  const faux = fauxRequete()
  const appel = vi.fn<(nom: string, options: { body: unknown }) => Promise<ReponseInvoke>>(invoke)
  courant.client = { from: faux.client.from, functions: { invoke: appel } }
  return { ...faux, invoke: appel }
}

const ok = () => Promise.resolve({ data: { ok: true }, error: null })

/** Réponse d'erreur d'une fonction, comme supabase-js la rend (statut hors 2xx). */
function refus(statut: number, corps: unknown) {
  const reponse = new Response(JSON.stringify(corps), {
    status: statut,
    headers: { 'Content-Type': 'application/json' },
  })
  return () => Promise.resolve({ data: null, error: new FunctionsHttpError(reponse) })
}

beforeEach(() => {
  courant.client = undefined
})

describe('lectures de l’écran 13', () => {
  it('v_etat_comptes : les colonnes de l’écran, dans l’ordre des libellés', async () => {
    const faux = installer()
    await lireEtatComptes()
    expect(appelsDe(faux.de('v_etat_comptes')[0])).toEqual([
      'select("user_id, type, libelle, ministere_id, email, desactive_le, etat")',
      'order("libelle", {"ascending":true})',
    ])
  })

  it('indicateurs propres actifs ou à valider, jamais une valeur ni un commun', async () => {
    const faux = installer()
    await lireIndicateursDesMinisteres()
    expect(appelsDe(faux.de('indicateur')[0])).toEqual([
      'select("ministere_id")',
      'not("ministere_id", "is", null)',
      'in("etat", ["actif","en_attente"])',
    ])
  })

  it('T74 : comptes jamais activés, leurs seuls identifiants', async () => {
    const faux = installer()
    await lireComptesJamaisActives()
    expect(appelsDe(faux.de('v_comptes_jamais_actives')[0])).toEqual(['select("user_id")'])
  })

  it('T75 : raisons d’un refus de suppression, de tous les ministères ou d’un seul', async () => {
    const lignes = [{ ministere_id: FIJ, code: 'ministere_de_reference', nombre: 1, bloque: true }]
    const rpc = vi.fn(() => Promise.resolve({ data: lignes, error: null }))
    courant.client = { rpc }
    await expect(lireRaisonsSuppression()).resolves.toEqual(lignes)
    expect(rpc).toHaveBeenLastCalledWith('raisons_suppression_ministere', {})
    await lireRaisonsSuppression(FIJ)
    expect(rpc).toHaveBeenLastCalledWith('raisons_suppression_ministere', { p_ministere_id: FIJ })
  })

  it('T75 : une lecture des raisons refusée remonte son erreur', async () => {
    const erreur = { code: '42501', message: 'refusé' }
    courant.client = { rpc: vi.fn(() => Promise.resolve({ data: null, error: erreur })) }
    await expect(lireRaisonsSuppression()).rejects.toBe(erreur)
  })
})

describe('appels des sept fonctions de comptes', () => {
  it('creer-compte : la demande validée par le schéma partagé, adresse en minuscules', async () => {
    const faux = installer()
    await creerCompte({
      type: 'ministere',
      email: '  EJPTech1+Ministere@Exemple.test ',
      ministere: { nom: ' Tech ' },
    })
    expect(faux.invoke).toHaveBeenCalledWith('creer-compte', {
      body: {
        type: 'ministere',
        email: 'ejptech1+ministere@exemple.test',
        ministere: { nom: 'Tech' },
      },
    })
  })

  it('creer-compte : un ministère existant par son identifiant', async () => {
    const faux = installer()
    await creerCompte({ type: 'ministere', email: 'fij@exemple.test', ministere: { id: FIJ } })
    expect(faux.invoke).toHaveBeenCalledWith('creer-compte', {
      body: { type: 'ministere', email: 'fij@exemple.test', ministere: { id: FIJ } },
    })
  })

  it('creer-compte : une demande invalide ne part pas (type admin_eglise, adresse fausse)', async () => {
    const faux = installer()
    await expect(
      creerCompte({ type: 'admin_eglise', email: 'x@exemple.test' } as never),
    ).rejects.toThrow()
    await expect(creerCompte({ type: 'conseil', email: 'pas-une-adresse' })).rejects.toThrow()
    expect(faux.invoke).not.toHaveBeenCalled()
  })

  it.each([
    ['relancer-invitation', relancerInvitation],
    ['desactiver-compte', desactiverCompte],
    ['reactiver-compte', reactiverCompte],
    ['reinitialiser-2fa', reinitialiserDoubleAuthentification],
  ] as const)('%s : { user_id } seulement', async (nom, action) => {
    const faux = installer()
    await action(COMPTE)
    expect(faux.invoke).toHaveBeenCalledWith(nom, { body: { user_id: COMPTE } })
  })

  it('un identifiant qui n’est pas un uuid ne part pas', async () => {
    const faux = installer()
    await expect(desactiverCompte('pas-un-uuid')).rejects.toThrow()
    await expect(supprimerMinistere('pas-un-uuid')).rejects.toThrow()
    await expect(corrigerAdresse(COMPTE, 'pas-une-adresse')).rejects.toThrow()
    expect(faux.invoke).not.toHaveBeenCalled()
  })

  it('corriger-adresse et supprimer-ministere : les corps des schémas partagés (T74)', async () => {
    const faux = installer()
    await corrigerAdresse(COMPTE, ' Tech@Exemple.test')
    await supprimerMinistere(FIJ)
    expect(faux.invoke).toHaveBeenCalledWith('corriger-adresse', {
      body: { user_id: COMPTE, email: 'tech@exemple.test' },
    })
    expect(faux.invoke).toHaveBeenCalledWith('supprimer-ministere', {
      body: { ministere_id: FIJ },
    })
  })
})

describe('corriger le nom d’un ministère (T80)', () => {
  it('corriger_nom_ministere : le ministère et le nom sans ses espaces de bord, par la base', async () => {
    const rpc = vi.fn(() => Promise.resolve({ data: null, error: null }))
    courant.client = { rpc }
    await corrigerNomMinistere(FIJ, '  Intégration ')
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('corriger_nom_ministere', {
      p_ministere_id: FIJ,
      p_nom: 'Intégration',
    })
  })

  it('un identifiant illisible, un nom vide ou de plus de 50 caractères ne partent pas', async () => {
    const rpc = vi.fn(() => Promise.resolve({ data: null, error: null }))
    courant.client = { rpc }
    await expect(corrigerNomMinistere('pas-un-uuid', 'Intégration')).rejects.toThrow()
    await expect(corrigerNomMinistere(FIJ, '   ')).rejects.toThrow()
    await expect(corrigerNomMinistere(FIJ, 'a'.repeat(51))).rejects.toThrow()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('un refus de la base remonte tel quel : l’écran le lit par la table des messages', async () => {
    const erreur = { code: 'P0001', message: 'Un ministère porte déjà ce nom.' }
    courant.client = { rpc: vi.fn(() => Promise.resolve({ data: null, error: erreur })) }
    await expect(corrigerNomMinistere(FIJ, 'Intégration')).rejects.toBe(erreur)
  })
})

describe('codes d’erreur traduits en français', () => {
  const CODES: CodeErreur[] = [
    'requete_invalide',
    'methode_non_autorisee',
    'non_authentifie',
    'session_revoquee',
    'double_authentification_requise',
    'acces_refuse',
    'type_interdit',
    'ministere_inconnu',
    'compte_inconnu',
    'propre_compte',
    'adresse_deja_utilisee',
    'ministere_a_deja_un_compte',
    'nom_ministere_deja_pris',
    'berger_deja_actif',
    'compte_desactive',
    'compte_actif',
    'invitation_deja_acceptee',
    'invitation_trop_recente',
    'conflit',
    'invitation_non_envoyee',
    'activation_incomplete',
    'compte_deja_active',
    'ministere_non_vide',
    'ministere_de_reference',
    'suppression_incomplete',
    'erreur_interne',
  ]

  it.each(CODES)('%s : une phrase française, sans le code ni tiret', async (code) => {
    installer(refus(409, { erreur: code }))
    const erreur = await desactiverCompte(COMPTE).catch((e: unknown) => e)
    expect(erreur).toBeInstanceOf(ErreurCompte)
    expect((erreur as ErreurCompte).code).toBe(code)
    const message = (erreur as ErreurCompte).message
    expect(message).toBe(MESSAGES_ERREURS_COMPTES[code])
    expect(message).toMatch(/^[A-ZÀ-Ü«].*\.$/u)
    expect(message).not.toContain(code)
    expect(message).not.toMatch(TIRETS)
  })

  it('conflit : vérifier la liste, sans recharger la page (m191)', () => {
    expect(MESSAGES_ERREURS_COMPTES.conflit).toBe(
      "Une autre modification vient d'avoir lieu. Vérifiez la liste, puis réessayez.",
    )
  })

  it('« Refaire l’activation » interrompue : le dire, et la relancer (m194)', async () => {
    installer(refus(500, { erreur: 'activation_incomplete' }))
    const erreur = await reinitialiserDoubleAuthentification(COMPTE).catch((e: unknown) => e)
    expect((erreur as ErreurCompte).message).toBe(
      "« Refaire l'activation » n'a pas abouti. Relancez-la avant de prévenir la personne.",
    )
  })

  it('adresse déjà utilisée et nom déjà pris : des phrases précises', () => {
    expect(MESSAGES_ERREURS_COMPTES.adresse_deja_utilisee).toBe(
      'Cette adresse a déjà un compte. Choisissez une autre adresse.',
    )
    expect(MESSAGES_ERREURS_COMPTES.nom_ministere_deja_pris).toBe(
      'Un ministère porte déjà ce nom. Choisissez un autre nom.',
    )
  })

  it('un code inconnu : erreur_interne ; une page 502 illisible : issue inconnue (T76), jamais le texte du serveur', async () => {
    installer(refus(500, { erreur: 'trace interne' }))
    await expect(relancerInvitation(COMPTE)).rejects.toMatchObject({ code: 'erreur_interne' })
    installer(() =>
      Promise.resolve({
        data: null,
        error: new FunctionsHttpError(new Response('<html>502</html>', { status: 502 })),
      }),
    )
    await expect(relancerInvitation(COMPTE)).rejects.toMatchObject({ code: 'connexion' })
    installer(() =>
      Promise.resolve({
        data: null,
        error: new FunctionsHttpError(new Response('<html>400</html>', { status: 400 })),
      }),
    )
    await expect(relancerInvitation(COMPTE)).rejects.toMatchObject({ code: 'erreur_interne' })
  })

  it.each(['toString', 'constructor', '__proto__', 'connexion'])(
    'un code hérité ou réservé (%s) : erreur_interne',
    async (code) => {
      installer(refus(500, { erreur: code }))
      await expect(relancerInvitation(COMPTE)).rejects.toMatchObject({
        code: 'erreur_interne',
        message: MESSAGES_ERREURS_COMPTES.erreur_interne,
      })
    },
  )

  it('réponse absente (réseau, délai) : vérifier la liste avant de réessayer', async () => {
    installer(() =>
      Promise.resolve({ data: null, error: new FunctionsFetchError(new Error('réseau')) }),
    )
    await expect(reactiverCompte(COMPTE)).rejects.toMatchObject({
      code: 'connexion',
      message: 'La connexion a échoué. Vérifiez la liste avant de réessayer.',
    })
    installer(() => Promise.reject(new DOMException('Délai de 10 s dépassé.', 'TimeoutError')))
    await expect(reactiverCompte(COMPTE)).rejects.toMatchObject({ code: 'connexion' })
  })

  it('la fonction n’a pas tourné (FunctionsRelayError) ou un bogue : erreur_interne, jamais « connexion » (T76)', async () => {
    installer(() =>
      Promise.resolve({
        data: null,
        error: new FunctionsRelayError(new Response('', { status: 500 })),
      }),
    )
    await expect(reactiverCompte(COMPTE)).rejects.toMatchObject({ code: 'erreur_interne' })
    installer(() => Promise.reject(new TypeError('corps.map is not a function')))
    await expect(reactiverCompte(COMPTE)).rejects.toMatchObject({ code: 'erreur_interne' })
  })
})

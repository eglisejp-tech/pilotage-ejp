import { describe, expect, it } from 'vitest'
import { schemaCibleCompte } from '../../../supabase/functions/_shared/schemas.ts'
import { ErreurCompte, MESSAGES_ERREURS_COMPTES } from '@/data/comptes'
import { lireRefusCompte, lireRefusNom } from '@/features/comptes/refus'

describe('lireRefusCompte', () => {
  it('identifiant de compte illisible avant l’appel : le compte est introuvable (m197)', () => {
    const erreur = schemaCibleCompte.safeParse({ user_id: 'pas-un-uuid' }).error
    expect(lireRefusCompte(erreur)).toEqual({
      ou: 'formulaire',
      message: 'Ce compte est introuvable. Rechargez la page.',
    })
  })

  it('un autre champ refusé par le schéma : vérifier les champs', () => {
    const erreur = schemaCibleCompte.safeParse({ user_id: crypto.randomUUID(), autre: 1 }).error
    expect(lireRefusCompte(erreur)).toEqual({
      ou: 'formulaire',
      message: MESSAGES_ERREURS_COMPTES.requete_invalide,
    })
  })

  it('adresse et nom déjà pris : sous leur champ ; les autres codes sous le bouton', () => {
    expect(lireRefusCompte(new ErreurCompte('adresse_deja_utilisee')).ou).toBe('email')
    expect(lireRefusCompte(new ErreurCompte('nom_ministere_deja_pris')).ou).toBe('nom')
    expect(lireRefusCompte(new ErreurCompte('conflit'))).toEqual({
      ou: 'formulaire',
      message: "Une autre modification vient d'avoir lieu. Vérifiez la liste, puis réessayez.",
    })
  })

  it('réponse absente : vérifier la liste avant de réessayer', () => {
    expect(lireRefusCompte(new TypeError('Failed to fetch'))).toEqual({
      ou: 'formulaire',
      message: 'La connexion a échoué. Vérifiez la liste avant de réessayer.',
    })
    expect(lireRefusCompte(new ErreurCompte('connexion'), 'ligne').message).toBe(
      MESSAGES_ERREURS_COMPTES.connexion,
    )
  })

  it('dans une fenêtre, qui cache la liste : la fermer d’abord (m183)', () => {
    expect(lireRefusCompte(new ErreurCompte('connexion'), 'fenetre').message).toBe(
      'La connexion a échoué. Fermez cette fenêtre et vérifiez la liste avant de réessayer.',
    )
  })

  it('« Corriger le nom » (T80) : un refus de la base par la table des messages, sous le champ ou sous le bouton', () => {
    const erreurBase = (message: string, code = 'P0001') => ({
      code,
      message,
      details: null,
      hint: null,
    })
    expect(lireRefusNom(erreurBase('Un ministère porte déjà ce nom.'))).toEqual({
      ou: 'nom',
      message: 'Un ministère porte déjà ce nom. Choisissez un autre nom.',
      reference: null,
    })
    expect(lireRefusNom(erreurBase("Le nom d'un ministère compte de 1 à 50 caractères."))).toEqual({
      ou: 'nom',
      message: 'Donnez un nom de 50 caractères au plus.',
      reference: null,
    })
    expect(
      lireRefusNom(
        erreurBase("Le nom d'un ministère de la liste de référence ne se corrige pas ici."),
      ),
    ).toEqual({
      ou: 'formulaire',
      message: 'Ce ministère fait partie de la liste de référence : son nom ne se corrige pas ici.',
      reference: null,
    })
    // Refus d'accès : le ministère a disparu, ou le compte n'est plus EJP Tech.
    expect(
      lireRefusNom(erreurBase("Cet élément n'existe pas ou vous n'y avez pas accès.", '42501')),
    ).toEqual({
      ou: 'formulaire',
      message: 'Ce ministère est introuvable. Rechargez la page.',
      reference: null,
    })
  })

  it('« Corriger le nom » : un refus de l’aperçu (ErreurCompte) garde la lecture des comptes', () => {
    expect(lireRefusNom(new ErreurCompte('nom_ministere_deja_pris'))).toEqual({
      ou: 'nom',
      message: 'Un ministère porte déjà ce nom. Choisissez un autre nom.',
      reference: null,
    })
  })

  it('demande refusée : les champs dans un panneau, recharger pour une action sans champ (m186)', () => {
    const refus = new ErreurCompte('requete_invalide')
    expect(lireRefusCompte(refus).message).toBe('Vérifiez les champs, puis réessayez.')
    for (const origine of ['ligne', 'fenetre'] as const) {
      expect(lireRefusCompte(refus, origine).message).toBe(
        "L'action n'a pas abouti. Rechargez la page, puis réessayez.",
      )
    }
  })
})

import { useState } from 'react'
import { Outlet, useLocation } from 'react-router'
import { MiseEnPage } from '@/app/MiseEnPage'
import { AnnonceSuivante } from '@/features/connexion/AnnonceSuivante'
import { useEspaces } from '@/features/espaces/useEspaces'
import { useIncidentsEnvoi } from '@/features/incidents/incidentsEnvoi'
import { accueil, ONGLETS } from '@/features/navigation/profils'
import { useNomsAJour } from '@/features/noms-ministeres/useNomsAJour'
import { seDeconnecter } from '@/features/session/actions'
import { useCompteConnecte, usePrenomDeclare } from '@/features/session/contexte'
import { adresseChangement } from '@/features/session/decisions'

/**
 * Mise en page du compte connecté en aal2 : ses onglets, son libellé, « Se déconnecter » et, pour
 * un compte de ministère, la personne déclarée sur cet appareil avec « Ce n'est pas moi » (T56).
 * En tête du contenu, la réussite de la dernière étape de connexion (« Mot de passe enregistré. »,
 * « Double authentification activée. ») quand l'application en est l'écran suivant.
 */
export function MiseEnPageConnectee() {
  const compte = useCompteConnecte()
  const prenom = usePrenomDeclare()
  const { pathname, search } = useLocation()
  const [deconnexionEnCours, setDeconnexionEnCours] = useState(false)
  const espaces = useEspaces(compte.libelle)
  // Session en aal2 : la file des incidents d'envoi de cet espace peut partir (T76, lot C).
  useIncidentsEnvoi()
  // Un nom de ministère corrigé arrive sur l'écran ouvert, sans recharger la page (T80).
  useNomsAJour()

  async function deconnecter() {
    setDeconnexionEnCours(true)
    await seDeconnecter()
  }

  return (
    <MiseEnPage
      libelleCompte={compte.libelle}
      onglets={ONGLETS[compte.type]}
      accueil={accueil(compte.type)}
      onSignOut={() => void deconnecter()}
      deconnexionEnCours={deconnexionEnCours}
      espaces={espaces}
      personne={
        prenom === null
          ? undefined
          : { prenom, lienChangement: adresseChangement(`${pathname}${search}`) }
      }
      avecBandeau
      avecOctobreRose
    >
      <AnnonceSuivante dans="page" />
      <Outlet />
    </MiseEnPage>
  )
}

import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { referenceEchec } from '@/data/echecEnvoi'
import {
  LONGUEUR_DEFINITION_MAX,
  LONGUEUR_LIBELLE_MAX,
  MESSAGES_ECRITURE,
  schemaRemplacementCalcul,
} from '@/data/indicateursEcriture'
import type { LigneTerme } from '@/data/indicateursEcriture'
import { Bouton } from '@/components/ui/Bouton'
import { BoutonEnregistrer } from '@/features/evenements/BoutonEnregistrer'
import type { LigneConfiguration } from '@/features/indicateurs/configuration/lignes'
import { normaliser } from '@/features/indicateurs/configuration/normaliser'
import { apercuCalcul } from '@/features/indicateurs/configuration/panneaux/apercu'
import { ApercuDeSaisie } from '@/features/indicateurs/configuration/panneaux/ApercuDeSaisie'
import { ChampIndicateur } from '@/features/indicateurs/configuration/panneaux/ChampIndicateur'
import { ChampListe } from '@/features/indicateurs/configuration/panneaux/ChampListe'
import { ChangeEtResteIdentique } from '@/features/indicateurs/configuration/panneaux/ChangeEtResteIdentique'
import type { ControleurPanneaux } from '@/features/indicateurs/configuration/panneaux/contexte'
import { ErreurEnvoi } from '@/features/indicateurs/configuration/panneaux/ErreurEnvoi'
import { MessagesControle } from '@/features/indicateurs/configuration/panneaux/MessagesControle'
import { NoteLimites } from '@/features/indicateurs/configuration/panneaux/NoteLimites'
import {
  erreurDeChamp,
  erreursParChamp,
  lireRefusEcriture,
  sansRepetition,
} from '@/features/indicateurs/configuration/panneaux/refus'
import {
  apercuEtendu,
  champsDesTermes,
  champsEnDouble,
} from '@/features/indicateurs/configuration/panneaux/structureCalcul'
import {
  REUSSITES_INDICATEURS,
  TEXTES_PANNEAUX,
} from '@/features/indicateurs/configuration/panneaux/textes'
import { useVerificationLibelle } from '@/features/indicateurs/configuration/panneaux/useLecturesPanneaux'
import { useFermetureSaisie } from '@/features/saisie/fermetureSaisie'
import type { CalculIndicateur } from '@/lib/base'

interface Props {
  controleur: ControleurPanneaux
  remplace: LigneConfiguration & { calcul: CalculIndicateur }
  termes: readonly LigneTerme[]
}

const textes = TEXTES_PANNEAUX.calcul

/**
 * Panneau « Remplacer le calcul » d'une différence, d'une somme, d'une évolution, ou d'un taux que
 * deux chiffres ne suffisent pas à décrire (T81, Q10) : le nom, la définition et les indicateurs se
 * changent, la sorte de calcul, son rythme, ses décalages et ses comptages d'événements restent.
 */
export function FormulaireRemplacementCalcul({ controleur, remplace, termes }: Props) {
  const { ecritures, ministere, sources, terminer, fermer } = controleur
  const annuler = useFermetureSaisie(fermer)
  const id = useId()
  const formulaire = useRef<HTMLFormElement>(null)
  const occupe = useRef(false)
  const champs = champsDesTermes(remplace.calcul, termes, sources)
  const uniteDesChiffres = sources.find((source) => source.id === champs[0]?.sourceId)?.unite
  const [libelle, setLibelle] = useState(remplace.libelle)
  const [definition, setDefinition] = useState(remplace.definition)
  const [choix, setChoix] = useState<Record<number, string>>(() =>
    Object.fromEntries(champs.map((champ) => [champ.ordre, champ.sourceId])),
  )
  const [erreurs, setErreurs] = useState<Record<string, string>>({})
  const [essais, setEssais] = useState(0)
  const [refus, setRefus] = useState<string | null>(null)
  const [reference, setReference] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)

  const verifications = useVerificationLibelle(ecritures, ministere.id, libelle, remplace.nature)
  const memeLibelle = normaliser(libelle) === normaliser(remplace.libelle)
  const controles = verifications.filter(
    (verification) =>
      verification.famille !== 'calcul' &&
      verification.famille !== 'sensible' &&
      !(verification.famille === 'doublon' && memeLibelle),
  )

  useEffect(() => {
    if (essais > 0) formulaire.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [essais])

  const effacerErreur = (cle: string) =>
    setErreurs((precedentes) =>
      Object.fromEntries(Object.entries(precedentes).filter(([autre]) => autre !== cle)),
    )
  const montrer = (trouvees: Record<string, string>) => {
    setErreurs(trouvees)
    setEssais((precedent) => precedent + 1)
  }

  const soumettre = async (evenement: FormEvent) => {
    evenement.preventDefault()
    if (occupe.current) return
    setRefus(null)
    const lu = schemaRemplacementCalcul.safeParse({
      libelle,
      definition,
      sources: champs.map((champ) => (champ.comptage === null ? (choix[champ.ordre] ?? '') : null)),
    })
    const manquants = champs
      .filter((champ) => champ.comptage === null && !choix[champ.ordre])
      .map((champ) => [`source${champ.ordre}`, MESSAGES_ECRITURE.source])
    const doubles = champsEnDouble(champs, choix).map((ordre) => [
      `source${ordre}`,
      MESSAGES_ECRITURE.sourceDejaPrise,
    ])
    if (!lu.success || doubles.length > 0) {
      montrer({
        ...(lu.success ? {} : erreursParChamp(lu.error)),
        ...Object.fromEntries([...manquants, ...doubles]),
      })
      return
    }
    setErreurs({})
    occupe.current = true
    setEnCours(true)
    try {
      await ecritures.remplacerCalcul(ministere.id, remplace.id, lu.data)
      terminer(REUSSITES_INDICATEURS.remplacementCalcul)
    } catch (erreur) {
      const surChamp = erreurDeChamp(erreur)
      if (surChamp === null) {
        setRefus(lireRefusEcriture(erreur, TEXTES_PANNEAUX.connexionFormulaire, true))
        setReference(referenceEchec(erreur))
      } else {
        montrer(surChamp)
      }
      occupe.current = false
      setEnCours(false)
    }
  }

  return (
    <>
      <p className="leading-normal text-encre-2">
        {TEXTES_PANNEAUX.remplacement.phrase(remplace.libelle, 'calcul')}
      </p>
      <NoteLimites ecritures={ecritures} ministereId={ministere.id} remplace />
      <form
        ref={formulaire}
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(evenement) => void soumettre(evenement)}
      >
        <ChampIndicateur
          id={`${id}-libelle`}
          libelle={textes.libelle}
          valeur={libelle}
          onChange={(valeur) => {
            setLibelle(valeur)
            effacerErreur('libelle')
          }}
          max={LONGUEUR_LIBELLE_MAX}
          avecRappel
          erreur={erreurs.libelle}
          controles={
            <MessagesControle verifications={sansRepetition(controles, erreurs.libelle)} />
          }
        />
        <ChampIndicateur
          id={`${id}-definition`}
          libelle={textes.definition}
          valeur={definition}
          onChange={(valeur) => {
            setDefinition(valeur)
            effacerErreur('definition')
          }}
          max={LONGUEUR_DEFINITION_MAX}
          multiligne
          erreur={erreurs.definition}
        />
        {champs.map((champ) =>
          champ.comptage === null ? (
            <ChampListe
              key={champ.ordre}
              id={`${id}-source-${champ.ordre}`}
              libelle={champ.libelle}
              valeur={choix[champ.ordre] ?? ''}
              onChange={(valeur) => {
                setChoix((precedent) => ({ ...precedent, [champ.ordre]: valeur }))
                effacerErreur(`source${champ.ordre}`)
              }}
              options={champ.options.map((source) => ({
                valeur: source.id,
                libelle: source.libelle,
              }))}
              invite={textes.choisir}
              note={champ.note}
              erreur={erreurs[`source${champ.ordre}`]}
            />
          ) : (
            <div key={champ.ordre} className="flex flex-col gap-1.5">
              <p className="text-interface font-semibold">{champ.libelle}</p>
              <p className="text-texte text-encre">{champ.comptage}</p>
              <p className="text-detail leading-normal text-encre-2">{textes.comptageFixe}</p>
            </div>
          ),
        )}
        <div className="flex flex-col gap-1.5">
          <p className="text-interface font-semibold">{textes.sorte}</p>
          <p className="text-texte text-encre">{textes.sortes[remplace.calcul]}</p>
          <p className="text-detail leading-normal text-encre-2">{textes.sorteFixe}</p>
        </div>
        <ApercuDeSaisie
          titre={textes.apercu}
          texte={
            remplace.calcul === 'taux' || remplace.calcul === 'moyenne'
              ? apercuCalcul(remplace.calcul, uniteDesChiffres)
              : apercuEtendu(remplace.calcul, uniteDesChiffres)
          }
        />
        <ChangeEtResteIdentique
          change={textes.changeRemplacement}
          resteIdentique={textes.resteIdentiqueStructure}
        />
        <BoutonEnregistrer
          libelle={textes.boutonRemplacement}
          enCours={enCours}
          libelleEnCours={TEXTES_PANNEAUX.remplacementEnCours}
        />
        {refus !== null ? <ErreurEnvoi message={refus} reference={reference} /> : null}
        <Bouton onClick={annuler} pleineLargeur>
          {TEXTES_PANNEAUX.annuler}
        </Bouton>
      </form>
    </>
  )
}

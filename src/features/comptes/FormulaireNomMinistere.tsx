import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { LONGUEUR_MAX_NOM_MINISTERE } from '../../../supabase/functions/_shared/schemas.ts'
import { Bouton } from '@/components/ui/Bouton'
import { ChampLigne } from '@/features/comptes/ChampLigne'
import { lireRefusNom } from '@/features/comptes/refus'
import { longueurEnCaracteres, schemaNom } from '@/features/comptes/schemas'
import type { EntreeNom, Nom } from '@/features/comptes/schemas'
import { TEXTES_COMPTES } from '@/features/comptes/textes'
import { BoutonEnregistrer } from '@/features/evenements/BoutonEnregistrer'
import { ErreurFormulaire } from '@/features/saisie/ErreurFormulaire'
import { useFermetureSaisie } from '@/features/saisie/fermetureSaisie'

interface Props {
  /** Nom actuel du ministère : il remplit le champ, pour corriger une faute de frappe. */
  nomActuel: string
  /** Écrit le nouveau nom ; rejette avec le refus de la base. */
  envoyer: (nom: string) => Promise<void>
  onAnnuler: () => void
}

/**
 * Panneau « Corriger le nom » d'un ministère (T80) : le nom actuel rappelé, puis un seul champ,
 * rempli avec lui. « Enregistrer le nom » : le nom change partout, les saisies, les indicateurs
 * et les comptes restent. Le même nom ne part pas, la phrase le dit sous le champ, comme un nom
 * vide, trop long ou déjà pris ; tout autre refus sous les boutons, le nom gardé.
 */
export function FormulaireNomMinistere({ nomActuel, envoyer, onAnnuler }: Props) {
  const schema = useMemo(() => schemaNom(nomActuel), [nomActuel])
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EntreeNom, unknown, Nom>({
    resolver: zodResolver(schema),
    defaultValues: { nom: nomActuel },
  })
  const nom = useWatch({ control, name: 'nom' })
  const [refus, setRefus] = useState<string | null>(null)
  const [reference, setReference] = useState<string | null>(null)
  // Dans le panneau : « Annuler » demande confirmation si le nom a changé (m265).
  const annuler = useFermetureSaisie(onAnnuler)

  const soumettre = handleSubmit(async (valeurs) => {
    setRefus(null)
    try {
      await envoyer(valeurs.nom)
    } catch (erreur) {
      const lu = lireRefusNom(erreur)
      if (lu.ou === 'nom') setError('nom', { message: lu.message }, { shouldFocus: true })
      else {
        setRefus(lu.message)
        setReference(lu.reference)
      }
    }
  })

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(evenement) => {
        if (isSubmitting) {
          evenement.preventDefault()
          return
        }
        void soumettre(evenement)
      }}
    >
      <p className="text-interface break-words text-encre-2">
        {TEXTES_COMPTES.nomActuel(nomActuel)}
      </p>
      <ChampLigne
        id="ministere-nom"
        type="text"
        libelle={TEXTES_COMPTES.champNouveauNom}
        note={TEXTES_COMPTES.indicationNom}
        autoComplete="off"
        compteur={{
          longueur: longueurEnCaracteres(nom ?? ''),
          max: LONGUEUR_MAX_NOM_MINISTERE,
          des: LONGUEUR_MAX_NOM_MINISTERE - 10,
        }}
        erreur={errors.nom?.message}
        {...register('nom')}
      />
      <BoutonEnregistrer
        libelle={TEXTES_COMPTES.boutonNom}
        enCours={isSubmitting}
        libelleEnCours={TEXTES_COMPTES.enCours.renommer}
      />
      <Bouton pleineLargeur onClick={annuler}>
        {TEXTES_COMPTES.annuler}
      </Bouton>
      {refus !== null ? (
        <ErreurFormulaire message={refus} reference={reference} ecranEjpTech />
      ) : null}
    </form>
  )
}

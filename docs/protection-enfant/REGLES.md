# Règles CM-PE (brouillon `CM-PE/2026.0-draft`)

Source unique : `packages/clmrs-engine/packs/cm_pe_2026_draft.json`. Logique : `packages/clmrs-engine/src/individual/evaluateChildProtection.ts`. Aucune règle n'est recopiée dans le mobile ni dans le portail.

| Règle | Urgence | État | Établie quand | Incertaine quand |
|---|---|---|---|---|
| PE01 Danger grave en cours | IMMÉDIATE | activable | l'agent constate un danger grave actuel (`pe_obs_danger_now`) | — |
| PE02 Tâche ou exposition dangereuse | ÉLEVÉE | activable | tâche dangereuse réalisée, ou exposition, ou blessure, à moins de 18 ans pendant toute la période | participation inconnue |
| PE03 Contrainte liée au travail | ÉLEVÉE | activable | `pe_coercion` = 1 (entretien sûr) | 8888 : contrôle non résolu |
| PE04 Activité économique avant 14 ans | ÉLEVÉE | activable, **champ à valider** | tâche économique réalisée, âge < 14 sur toute la période | l'âge peut être < 14 |
| PE05 Activité qui empêche l'école ou le repos | ÉLEVÉE | activable | lien explicite déclaré | effet non renseigné : contrôle non résolu |
| PE06 Limite d'horaires ou de charges | ÉLEVÉE | **EN ATTENTE** : `limites.heuresSemaineParAge`, `limites.chargeKgParAgeEtSexe` | jamais tant que les limites manquent | toujours un contrôle non résolu |
| PE07 Soutien scolaire | SOUTIEN SCOLAIRE | activable | absence ou déscolarisation sans lien établi avec une activité | — |
| PE08 Présence seule | aucune | activable | note de contexte, pas un motif | — |
| PE09 Danger, âge à vérifier | ÉLEVÉE | activable | tâche ou exposition dangereuse, âge aux faits inconnu ou qui peut être < 18 | — |
| PE10 Aucun indice relevé | aucune | activable | contrôles tous résolus, aucun signal, aucune contradiction (v6 seulement) | — |

Le résultat a trois parties distinctes :
- `resultatTravail` : INDICES_A_VERIFIER, INDETERMINE, AUCUN_INDICE_RELEVE ou NON_EVALUE ;
- `prioriteProtection` : la plus haute urgence parmi les motifs, sans points ni moyenne ;
- `completude` : COMPLET, PARTIEL, NON_EVALUABLE ou NON_EVALUE.

Un entretien refusé ou arrêté donne NON_EVALUE. Une observation de danger grave garde quand même sa priorité IMMÉDIATE. Rien n'est confirmé, réfuté ni clôturé automatiquement : `qualificationHumaine` vaut `null` jusqu'à la décision motivée d'une personne habilitée dans le portail. La suite (plan, visites, résolution) : `REMEDIATION.md`.

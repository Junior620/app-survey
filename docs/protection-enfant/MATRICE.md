# Matrice des faits : protection individuelle de l'enfant

Questionnaire publié : `protection-enfant-travail` **v5**. Brouillon non publié : **v6** (`apps/mobile/src/survey/household/childLabourSurveyV6Draft.ts`). Ancien questionnaire retiré : `protection-enfant-education`.
Ce qui lit ces faits : `packages/clmrs-engine/src/individual/adapters.ts`, avec un adaptateur par version. Ce qui les évalue : `evaluateChildProtection.ts`.
**Portée** : E = enfant (une ligne de `hh_roster` par enfant, rattachée par `memberRowId` au ménage de référence), M = ménage, V = visite. **Période** : 12 m = 12 mois avant la visite.

Les numéros Q43 à Q76 de la proposition AFREXIA-SCPB ne figurent pas dans le dépôt. La colonne « Repère » donne l'équivalent par le sens.

| # | Fait nécessaire | Repère | Clé réelle | Format et codes | Portée | Période | Condition d'affichage | v5 | Brouillon v6 | Règles |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Activités réalisées, y compris hors cacao | Q50 | `cl_work_12m` | multi H* (tâches dangereuses), M* (tâches ménagères), `none` exclusif ; v6 ajoute EA, EB, EC | E | 12 m | toujours | partiel : pas d'activité économique non dangereuse hors liste | oui | PE02, PE04, PE09 |
| 2 | Tâche réalisée, présence ou exposition | Q51 | `pe_role` (ligne `pe_act_roster`) | T, P, X, 9999 | E par activité | — | une ligne par activité cochée | **non** (tout est « tâche réalisée ») | oui | PE02, PE08 |
| 3 | Date des derniers faits, activité en cours | Q52 | `pe_last_date`, `pe_ongoing` | date ; 1, 0, 9999 | E par activité | date | idem | **non** (12 m entiers) | oui | âge aux faits, `poursuite.*` |
| 4 | Fréquence, rémunération | Q52 | `pe_freq`, `pe_paid` (v6) ; `cl_work_times_week` (v5) | choix ; entier « fois par semaine » | E | semaine habituelle | v5 : si travail | partiel | oui | contexte |
| 5 | Tâche exacte, outils, aide d'un adulte | Q53 | `pe_task_detail`, `pe_tools`, `pe_tool_adult` | texte ; multi MAC, FAU, HAC, TRO, PUL, AUC | E par activité | — | outil coché | **non** | oui | PE02 (contexte) |
| 6 | Produits : mélange, épandage, nettoyage, proximité | Q54 | `pe_chem_use` | multi MEL, EPA, NET, PRO, 9999 | E par activité | — | HK coché | **non** (HK sans distinction) | oui | PE02 (manipulation = tâche ; PRO avec X = exposition) |
| 7 | Charges : poids, mode, durée | Q54 | `pe_load_kg`, `pe_load_mode`, `pe_load_minutes` | décimal kg ; choix ; minutes | E par activité | — | HO coché | non (HO mentionne un seuil dans l'option, non validé) | oui | PE06 (en attente) |
| 8 | Horaires de la dernière semaine, pauses | Q55 | `pe_days` → `pe_day_roster` : `pe_day_start`, `pe_day_end`, `pe_day_pause` | jours ; HH:MM ; minutes. Passage de minuit traité. Jour inconnu : semaine non comparable | E par activité | dernière semaine travaillée | idem | **non** | oui | PE06 (en attente) |
| 9 | Effet explicite sur l'école ou le repos | Q56 | `cl_school_affected` (+ `_how`) ; `cl_missed_why` = 2, 3 ; `cl_noschool_why` = 7, 8 ; v6 : `pe_impact` | 1, 0, 9999 ; multi | E | 12 m / année scolaire | travail aux champs (F4) ; absence (B4) | oui (lié au travail aux champs) | oui, par activité | PE05 |
| 10 | Difficulté scolaire sans lien établi avec une activité | Q43 à Q49 | `cl_school_now`, `cl_missed`, `cl_missed_why`, `cl_noschool_why` | codes v5 | E | année scolaire | B1, B4 | oui | oui | PE07 (hors statistiques du travail) |
| 11 | Blessure lors d'un travail agricole | Q57 | `cl_injury_times` | 0, 1, 2, 3, 9999 | E | 12 m | travail aux champs | oui | oui | PE02 |
| 12 | Contrainte, menace, dette | Q58 | `pe_coercion` | 0, 1, 8888 (préfère ne pas répondre) | E | — | entretien sûr (`pe_safe` = 1) | **non** | oui | PE03 |
| 13 | Observation propre de l'agent (constat, constat négatif, pas d'observation) | Q59 à Q63 | `pe_obs`, `pe_obs_acts`, `pe_obs_role`, `pe_obs_date` | 1, 0, 2 ; multi ; T, X, P ; date | E | date du constat | **toujours** accessible, même après « aucune » | **non** | oui | PE01, PE02, contradiction |
| 14 | Danger grave en cours | Q64 | `pe_obs_danger_now` + bouton fixe « Procédure de protection » | 1, 0 | E | maintenant | constat | **non** (bouton : oui, voir le mobile) | oui | PE01 |
| 15 | Accord de l'enfant, refus, arrêt | — | `pe_assent`, `pe_respondent`, `pe_safe` | 1, 0, 2 ; 1, 2, 3 | E | visite | toujours, en premier | **non** (consentement pris une fois par planteur) | oui | NON_EVALUE |
| 16 | Âge à la visite | — | `age` du ménage (`enquete-menage`, `hh_roster`) | entier | E | visite | ménage | oui (sans date de naissance) | oui | intervalle d'âge aux faits |
| 17 | Identité : membre actif unique | — | `rowId` de `hh_roster` (réponse ménage de référence `meta.linkedResponses.household`) | opaque | E | — | — | oui | oui | sinon : vérification d'identité, aucun enfant fictif |
| 18 | Chocs du ménage | — | `coping` (`shock_roster`) = 008, 009 | multi | **M** | 12 m | ménage | **absent de la v9**, lu sur les anciennes réponses | — | signal ménage seulement |
| 19 | Frais et fournitures scolaires | — | `pov_school`, `pov_schoolsupp` = 0001 | 0001, 0000, 9888, 9777 | M | 12 m | ménage | oui | — | signal ménage seulement |
| 20 | Membres qui appliquent des intrants chimiques | — | `famlab_chem` (enquête annuelle) | multi de `rowId` | M → E | 12 m | `famlab` = 01 | oui | — | contexte « à vérifier », jamais un motif |

## Ce que chaque version permet de conclure

- **Éducation seule** (read, school_ever, edu, school_now, edu_attain) : « Données insuffisantes pour évaluer le travail des enfants ». Résultat INDETERMINE et NON_EVALUABLE ; le diagnostic liste les faits d'activité manquants. Une scolarité régulière n'exclut aucune tâche dangereuse.
- **v5** : peut établir PE02 (tâche dangereuse déclarée, blessure), PE04 (avec un âge souvent incertain, la période couvrant 12 mois), PE05 et PE07. Ne peut pas établir PE01, PE03, PE06 ni PE08. Une déclaration « aucune » ne donne jamais PE10, car l'observation, l'exposition et la contrainte ne sont pas recueillies : le résultat est INDETERMINE et PARTIEL.
- **v6 (brouillon)** : couvre toutes les règles. PE06 reste en attente de ses limites validées.

Valeurs spéciales : 9999 et 9888 = inconnu ; 9998 et 8888 = refus ou préfère ne pas répondre ; 9777 = non concerné. Une valeur absente ou une branche masquée (`activity.active = false`) n'est **jamais** lue comme « non ».

# Brouillon v6 — « Travail des enfants » (non publié)

Code : `apps/mobile/src/survey/household/childLabourSurveyV6Draft.ts`. Tests : `childLabourSurveyV6Draft.test.ts`.

- La **v5 publiée n'est pas modifiée** (test). Le brouillon reprend chaque question v5 avec la même clé et les mêmes options.
- Une seule exception : C6 (`cl_work_12m`) reçoit trois activités en plus, EA, EB et EC. Ce sont des activités économiques hors liste des travaux dangereux, hors cacao comprises. « Aucun » reste exclusif.
- **Non publié** : `ensureHouseholdSurveys` ne l'appelle pas (test). Le moteur le lit sous la version `6-draft`. Le jour de la publication en v6, il faudra ajouter `'6'` à l'adaptateur.

| Bloc ajouté | Questions | Pourquoi |
|---|---|---|
| V0. Information, accord, arrêt | `pe_info`, `pe_assent` (accepte, refuse, arrêté), `pe_respondent` (enfant, adulte, enfant avec adulte), `pe_safe` | Accord de l'enfant, droit d'arrêter, source de la déclaration. En cas de refus, les blocs B à D sont masqués. |
| C7. Détail de chaque activité (une ligne par activité de C6) | `pe_role` (T, P, X), `pe_last_date`, `pe_ongoing`, `pe_freq`, `pe_paid`, `pe_task_detail`, `pe_tools`, `pe_tool_adult`, `pe_chem_use`, `pe_load_kg`, `pe_load_mode`, `pe_load_minutes`, `pe_days` → horaires par jour (`pe_day_start`, `pe_day_end`, `pe_day_pause`), `pe_impact` | Distinguer tâche, présence et exposition ; avoir la période exacte et l'âge au moment des faits ; savoir quels produits et outils ; avoir des horaires comparables ; avoir un lien explicite avec l'école ou le repos. |
| D. Si l'enfant refuse une tâche | `pe_coercion` (rien, punition ou menace ou dette, préfère ne pas répondre) | Posée seulement en entretien sûr. Le minimum est noté, sans confrontation. |
| O. Observation de l'agent | `pe_obs` (constat, constat négatif, pas d'observation), `pe_obs_acts`, `pe_obs_role`, `pe_obs_date`, `pe_obs_danger_now` | Toujours accessible, même si un adulte déclare « aucune activité ». Le constat de l'agent est séparé de la déclaration. |

## À trancher avant publication

1. **Limiter certaines questions à la bonne activité.** Pour l'instant, `pe_chem_use` et les questions de charge ne s'affichent que si HK ou HO est coché dans C6, mais elles apparaissent alors sur toutes les lignes d'activité, pas seulement sur la ligne HK ou HO. Il faut une condition qui dépend de l'activité de la ligne.
2. **Choisir les tâches ménagères concernées.** Les tâches ménagères M* reçoivent aussi le bloc de détail. Il faut décider lesquelles le gardent.
3. **Faire valider le texte.** Le texte lu à l'enfant (`pe_info`) et la question sur la contrainte doivent être validés par l'équipe de protection, selon le protocole SSRTE.
4. **Contrôler le format des heures.** Les heures sont saisies en texte libre au format HH:MM, car il n'existe pas de type « heure ». Il faut ajouter une règle de validation.

# Dictionnaire des indicateurs (Accueil, Planteurs, Cartographie GPS)

**Périmètre commun** : coopérative de l'administrateur ∩ site choisi (ou tous ses sites) ∩ campagne choisie.
L'Accueil et la page Planteurs utilisent le **même calcul** (`src/data/planterRows.ts`,
`src/domain/planters.ts`) : ils montrent toujours les mêmes chiffres.

**Enquête annuelle** : `template_key = 'enquete-annuelle-exploitation'`. **Finalisée** : `business_status = 'submitted'`.
Une enquête reçue = une ligne distincte par `id` (un renvoi ne crée pas de doublon). Les brouillons reçus
comptent dans « Enquêtes reçues » ; les aperçus de questionnaire n'y sont pas.

Les planteurs ciblés (`campaign_targets`) ne sont plus affichés depuis le 28/12/2026. Les tables et les
fonctions du serveur sont gardées, avec leurs données.

## Accueil

| Indicateur | Définition | Clic |
|---|---|---|
| Avancement | planteurs **distincts** ayant ≥ 1 enquête annuelle finalisée ÷ tous les planteurs du périmètre | page Planteurs |
| Enquêtes reçues | toutes les enquêtes reçues, tous questionnaires | liste des enquêtes |
| Enquêtes annuelles finalisées | nombre d'**enquêtes** finalisées (un planteur enquêté deux fois compte deux fois) | liste filtrée finalisées |
| Enquêtes annuelles restantes | planteurs sans enquête annuelle finalisée | page Planteurs, « Restantes » |
| Dernière réception | date et heure (Cameroun) de la dernière enquête reçue par le serveur | — |

## Page Planteurs

Les chiffres portent sur tout le périmètre. La recherche et les onglets filtrent le tableau, pas les chiffres.

| Indicateur | Définition |
|---|---|
| Planteurs | planteurs actifs du périmètre |
| Enquêtes annuelles finalisées | **planteurs** ayant ≥ 1 enquête annuelle finalisée, avec le pourcentage |
| Enquêtes annuelles restantes | planteurs − finalisés, dont ceux qui ont une enquête en cours |
| Sans parcelle cartographiée | planteurs sans aucune parcelle relevée ; « — » si la migration 027 manque |

Finalisés + restants = planteurs, toujours. Les enquêtes sont lues par pages de 500 jusqu'à la dernière :
aucun chiffre ne s'arrête à une limite du serveur (tests au-delà de 500 enquêtes et de 1 000 planteurs).

## Page Cartographie GPS

Dernier relevé actif de chaque parcelle active (même règle que le contrôle `mapping_quality_report`).

| Indicateur | Définition |
|---|---|
| Cartographies effectuées | parcelles ayant un relevé (contour, point ou relevé illisible) |
| Surface mesurée | somme des surfaces calculées par le serveur, contours **valides** seulement |
| Planteurs cartographiés | planteurs distincts ayant au moins une parcelle relevée |
| Dernière cartographie | date et heure (Cameroun) du relevé le plus récent, sur le téléphone |

La surface déclarée n'est plus affichée. Le seuil d'écart enregistré pour les téléphones est gardé tel quel.

## Graphiques

- **Collecte cumulée** : enquêtes annuelles finalisées cumulées par **jour de réception** à l'heure de
  Douala (23:30 UTC le 15/12 compte pour le 16/12). La date de finalisation n'existe pas encore sur le serveur.
  Une seule série, sans légende, tableau des données disponible.
- **Avancement par site** : une barre par site, cliquable vers les planteurs du site.

## Tableau « À traiter »

| Ligne | Règle | Clic |
|---|---|---|
| En cours depuis plus de 7 jours | `draft`/`in_progress` reçues il y a plus de 7 jours | liste `statut=en_cours&anciennete=7` |
| Version que le portail ne sait pas relire | versions absentes du registre | liste filtrée sur le questionnaire |

## Complétude d'une réponse (page détail)

Questions **requises, actives et évaluables** de la version de la réponse. Une question dont la condition
est fausse ou dont la ligne est inactive n'est pas comptée ; une condition non résolue est comptée à part
(« non évaluable »). Comme sur le téléphone, les types `info`, `list` et `multi_choice` ne sont pas requis.
Les règles de détection CLMRS ne sont **pas** recalculées.

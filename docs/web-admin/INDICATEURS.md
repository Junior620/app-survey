# Dictionnaire des indicateurs (Accueil)

**Périmètre commun** : coopérative de l'administrateur ∩ site actif (ou tous ses sites) ∩ campagne choisie.
Une seule fonction SQL de périmètre (`web_scope_responses`, migration 020) sert à l'indicateur, à la liste
et à l'export : ils concordent par construction (tests « Concordance »).

Enquête prise en compte : `template_key = 'enquete-annuelle-exploitation'`, cible de type planteur.
Une réponse = une ligne distincte par `id` (un renvoi ne crée pas de doublon).

| Indicateur | Définition | Si aucune cible | Clic |
|---|---|---|---|
| Couverture des planteurs ciblés | planteurs **distincts** ciblés ayant ≥ 1 enquête annuelle finalisée (`business_status = 'submitted'`) ÷ planteurs ciblés | « Cible non renseignée » (jamais 0 %) | liste filtrée finalisées |
| Enquêtes annuelles finalisées | nombre de réponses finalisées | compteur conservé | liste filtrée finalisées |
| Planteurs ciblés restants | ciblés − couverts | « Cible non renseignée » | onglet « Planteurs ciblés restants » |
| Enquêtes annuelles en cours | réponses `draft` ou `in_progress` reçues | compteur conservé | liste filtrée en cours |

**Cible** : liste de planteurs choisie par l'administrateur, par campagne et par site (`campaign_targets`).
« Tous mes sites » = somme des listes existantes ; un site sans liste apparaît « Cible non renseignée » dans les barres.

## Scénario de référence (testé serveur, démo et navigateur)

8 planteurs ciblés, 6 enquêtes finalisées pour 5 planteurs distincts (un planteur enquêté deux fois) →
**62,5 %**, **6**, **3** restants. Site sans liste → couverture et restants à `null`, compteur conservé.
Après retrait d'un planteur non couvert de la cible (démo) : 5/7 = 71,4 %, 2 restants.

## Graphiques

- **Collecte cumulée** : enquêtes annuelles finalisées cumulées par **jour de réception** à l'heure de
  Douala (23:30 UTC le 15/12 compte pour le 16/12). La date de finalisation n'existe pas encore sur le serveur.
  Une seule série, sans légende, tableau des données disponible.
- **Couverture par site** : une barre par site, cliquable vers la liste du site.

## Tableau « À traiter »

| Ligne | Règle | Clic |
|---|---|---|
| En cours depuis plus de 7 jours | `draft`/`in_progress` reçues il y a plus de 7 jours | liste `statut=en_cours&anciennete=7` |
| Planteurs ciblés sans enquête finalisée | = Restants | onglet restants |
| Version que le portail ne sait pas relire | versions absentes du registre | liste filtrée sur le questionnaire |

## Complétude d'une réponse (page détail)

Questions **requises, actives et évaluables** de la version de la réponse. Une question dont la condition
est fausse ou dont la ligne est inactive n'est pas comptée ; une condition non résolue est comptée à part
(« non évaluable »). Comme sur le téléphone, les types `info`, `list` et `multi_choice` ne sont pas requis.
Les règles de détection CLMRS ne sont **pas** recalculées.

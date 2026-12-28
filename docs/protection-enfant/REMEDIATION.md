# Suivi des cas et remédiation (migration 029)

Mission du 28 décembre 2026. Le catalogue `SCPB-CM/2026.0` est **approuvé** depuis le 28 décembre 2026 (voir
« Accord du 28 décembre 2026 »). La migration 029 est en production depuis le même jour.

- Catalogue : `packages/clmrs-engine/packs/cm_pe_remediation_2026.json`
- Moteur de propositions : `packages/clmrs-engine/src/individual/remediation.ts` (règles fixes, mêmes faits =
  mêmes propositions, aucun service extérieur, aucune donnée envoyée)
- Chiffres, décisions, plan, visites, accès : `supabase/migrations/029_protection_remediation.sql`
- Écrans : `apps/web/src/features/protection/`

## Ce que veulent dire les compteurs

Un dossier par enfant et par épisode, compté une seule fois, **à la fin de la journée choisie** (heure de Douala).

| Compteur | Statuts | Remarque |
|---|---|---|
| À confirmer | À confirmer (`A_QUALIFIER`), En vérification | seulement si un indice de travail a été relevé |
| Confirmés ouverts | Confirmé, En remédiation, En suivi | un vieux cas ouvert reste toujours compté |
| Résolus vérifiés | Résolu vérifié | décidé par une personne, après deux visites valables |

Restent **à part** : les dangers sans travail établi, les besoins sociaux (acte de naissance, école), les cas non
confirmés, et les mouvements d'une période (nouvellement confirmés, résolus, rouverts). Un pourcentage est la part
des enfants évalués ; sans enfant évalué, rien ne s'affiche. « Indisponible » (aucune enquête reçue) n'est pas zéro.

**À une date passée**, le statut, la zone et la date de confirmation sont ceux de ce jour-là. Le responsable,
l'avancement du plan et les retards sont ceux d'aujourd'hui.

**Zone** : lieu des faits, choisi par une personne parmi les villages, secteurs et sites. Jamais déduit du domicile ni
du GPS. Pas de carte pour l'instant : aucune limite de zone (polygone) n'existe dans la base.

## Décisions possibles

À confirmer → En vérification, Confirmé ou Non confirmé · Confirmé → En remédiation (plan validé : mesures,
responsables, échéances, avis de l'enfant) · En remédiation → En suivi (actions essentielles vérifiées) ·
En suivi → Résolu, ou retour en remédiation · Résolu → Rouvert (nouveau cycle, l'ancienne décision est gardée).
Toute décision demande une raison écrite. Une nouvelle enquête inquiétante ne change jamais un statut : le dossier
passe dans « Nouveaux signaux à revoir ».

**Résolution** : les deux dernières visites de suivi, en personne avec l'enfant, sans travail constaté, à un écart de
3 à 6 mois de calendrier (limites comprises), et rien d'ouvert : ni danger, ni besoin, ni contradiction, ni enquête
plus récente inquiétante, ni action essentielle, ni rapprochement. Une personne décide ensuite.

## Circuit spécialisé

Une contrainte ou une exploitation signalée (règle PE03, ou réponse « oui » dans le dossier) limite tout de suite
l'accès au Référent protection et à la personne en charge. S'il n'y a aucun Référent dans la coopérative, l'administrateur garde l'accès,
pour qu'aucun enfant ne reste sans personne. Les autres voient encore le dossier dans les compteurs, sans motif ni zone.
Limite connue : un filtre par zone permet encore de deviner la zone d'un dossier restreint.

## Catalogue approuvé

★ = action essentielle : l'écarter demande une raison **et** une solution sûre à la place.

| Code | Niveau | Besoin | Action proposée | Pilote | Contrôle du résultat | Source |
|---|---|---|---|---|---|---|
| P01 ★ | 1. Sécurité | Danger en cours, ou tâche dangereuse qui peut reprendre | Faire cesser l'exposition en sécurité et convenir d'un lieu sûr avec le référent | Référent protection | Sécurité vérifiée et reprise empêchée | mission, ICI 56 |
| P02 ★ | 1. Sécurité | Blessure, malaise ou exposition inquiétante | Faire voir l'enfant par un service de soins adapté à l'urgence et vérifier qu'il a bien été reçu | Référent santé | Prise en charge confirmée, sans diagnostic dans le tableau de bord | mission, ICI 56 |
| P03 ★ | 1. Sécurité | Menace, dette imposée, traite, violence ou autre exploitation grave | Activer le circuit confidentiel de protection spécialisée et évaluer le risque de représailles | Référent protection | Relais effectif et plan de sécurité réévalué | mission, ICI 56 |
| P04 | 1. Sécurité | Détresse ou besoin d'écoute identifié | Proposer un soutien psychosocial adapté à l'enfant | Professionnel habilité | Accès au soutien et besoin restant réévalués | mission |
| T01 ★ | 2. Arrêt | Mélange, application de pesticides, nettoyage ou accès aux produits | Confier l'opération à un adulte compétent, sécuriser les produits et tenir l'enfant hors de la zone dangereuse | Responsable de l'exploitation | Contrôle du stockage et du déroulement du traitement suivant | mission, ICI 51 |
| T02 ★ | 2. Arrêt | Écabossage ou défrichage dangereux avec lame, feu ou engin | Retirer la tâche dangereuse du programme de l'enfant et désigner un adulte compétent | Responsable de l'exploitation | Nouvelle répartition observée lors de l'activité | mission, ICI 51 |
| T03 ★ | 2. Arrêt | Transport dangereux de sacs ou de cabosses | Faire faire la collecte par des adultes, ou utiliser un transport adapté qu'ils assurent | Coopérative | Aucun port dangereux par l'enfant lors de la collecte suivante | mission, ICI 51 |
| T04 ★ | 2. Arrêt | Travail ou horaires incompatibles avec l'âge, le repos ou l'école | Supprimer le travail interdit et réorganiser les tâches des adultes en protégeant l'école et le repos | Référent ménage | Horaires réels revus avec l'enfant à la visite suivante | mission, ICI 51 |
| T05 | 3. Causes | Manque d'adultes à la récolte ou au traitement | Mobiliser une équipe d'adultes, un service de proximité ou des bons de travail disponibles | Coopérative | Intervention réalisée sans remplacement par un autre enfant | mission, ICI 51 |
| E01 | 3. Causes | Acte de naissance absent, perdu ou situation inconnue | Clarifier avec le service d'état civil si la naissance est enregistrée et quelle démarche convient | Relais état civil | Situation et prochaine démarche établies | mission |
| E02 | 3. Causes | Démarche d'état civil identifiée mais bloquée | Accompagner auprès du centre compétent, aider au déplacement ou aux frais admis par le programme | Travailleur social | Distinguer dossier déposé, acte obtenu et document remis | mission |
| E03 | 3. Causes | Examen ou inscription menacé par l'absence de document | Examiner avec l'établissement et le service compétent les possibilités en vigueur et suivre l'échéance | Relais scolaire | Inscription ou accès à l'examen confirmé, sinon nouvelle action | mission |
| E04 | 3. Causes | Enfant déscolarisé ou jamais inscrit | Préparer l'inscription ou le retour en classe avec un adulte sûr et l'école | Relais scolaire | Présence effective après l'inscription | mission, ICI 51 |
| E05 | 3. Causes | Fournitures, uniforme ou frais indispensables manquants | Définir le besoin réel et proposer un kit, un uniforme, une bourse ou des frais autorisés | Responsable programme | Aide reçue et obstacle réévalué | mission, ICI 51, ICI revue |
| E06 | 3. Causes | Absences ou retard liés aux travaux agricoles | Suivre la présence à l'école et proposer des cours de rattrapage ou une classe passerelle | Relais scolaire | Participation vérifiée et absences liées au travail réévaluées | mission, ICI 51 |
| E07 | 3. Causes | Distance, trajet risqué ou transport trop coûteux | Étudier un trajet accompagné ou un moyen de transport sûr et accessible | Relais communautaire | Solution utilisée régulièrement et jugée sûre | mission |
| E08 | 3. Causes | Adolescent en rupture scolaire et intéressé par une formation | Examiner avec lui une voie éducative ou une formation reconnue, adaptée à son âge et sans tâche interdite | Conseiller éducatif | Admission, présence et conditions vérifiées | mission, ICI 51 |
| M01 | 3. Causes | Adulte sûr disponible, à informer sur les tâches constatées | Discuter, dans une langue comprise, des tâches constatées et convenir d'autres solutions concrètes | Agent SSRTE | Engagement précis et pratique revue à la visite | mission, ICI critères |
| M02 | 3. Causes | Difficulté économique qui contribue au travail | Examiner le droit du ménage à une aide sociale, alimentaire ou monétaire existante | Travailleur social | Aide effectivement reçue et besoin réévalué | mission, ICI revue |
| M03 | 3. Causes | Revenu du ménage qui dépend durablement du travail de l'enfant | Proposer aux adultes une activité de revenu viable, une formation ou une association d'épargne volontaire | Partenaire économique | Participation et évolution de la charge de l'enfant | mission, ICI revue |
| M04 | 3. Causes | Garde des plus jeunes qui empêche l'école, ou présence au champ faute de garde | Organiser une garde adaptée avec des adultes de confiance | Référent ménage | Garde effective, sans transfert à une sœur ou un frère | mission |
| C01 | 4. Prévention | Même danger observé dans plusieurs exploitations | Organiser avec la coopérative une prévention ciblée avant la campagne et contrôler les pratiques | Responsable Durabilité | Pratiques réexaminées sur les sites concernés | mission |
| C02 | 4. Prévention | Obstacle collectif établi (école trop éloignée, corvée d'eau) | Monter avec les partenaires un projet d'accès à l'école, de classe ou de point d'eau, et prévoir une solution en attendant | Responsable programme | Service utilisable et bénéfice pour l'enfant établi | mission |
| C03 | 4. Prévention | Plusieurs familles avec un problème d'état civil | Étudier avec la commune une permanence d'information ou une opération mobile autorisée | Relais communal | Chaque démarche individuelle suivie de façon confidentielle | mission |
| X01 ★ | 2. Arrêt | Activité interdite ou dangereuse qu'aucune mesure du catalogue ne couvre | Faire examiner cette activité en priorité par le référent protection et décider comment l'arrêter | Référent protection | Décision écrite et arrêt de l'activité vérifié | mission |

**Pour changer une mesure** : faire approuver le changement par écrit, puis donner une nouvelle `version` au fichier du
catalogue. Les dossiers déjà ouverts gardent le texte affiché le jour du choix.

## Questions posées par l'équipe

- `danger_en_cours` : Un danger est-il en cours, ou peut-il reprendre bientôt ?
- `blessure` : L'enfant a-t-il une blessure, un malaise ou une exposition inquiétante ?
- `contrainte` : Y a-t-il une menace, une dette imposée ou une contrainte liée au travail ?
- `exploitation_grave` : Y a-t-il un soupçon de traite, de violence ou d'exploitation grave ?
- `detresse` : L'enfant est-il en détresse ou demande-t-il à être écouté ?
- `contact_sur` : Un adulte sûr peut-il être contacté sans risque pour l'enfant ?
- `manque_main_oeuvre` : L'enfant travaille-t-il parce qu'il manque des adultes à la récolte ou au traitement ?
- `horaires_incompatibles` : Les horaires de travail empêchent-ils l'école ou le repos ?
- `acte_absent` : L'acte de naissance manque-t-il, est-il perdu ?
- `acte_bloque` : Une démarche d'état civil est-elle commencée mais bloquée ?
- `examen_menace` : L'inscription ou un examen est-il menacé par l'absence de document ?
- `non_scolarise` : L'enfant est-il hors de l'école, ou n'a-t-il jamais été inscrit ?
- `materiel_manquant` : Manque-t-il des fournitures, un uniforme ou des frais indispensables ?
- `absences_travail` : L'enfant a-t-il des absences ou du retard à cause des travaux agricoles ?
- `trajet_difficile` : Le trajet vers l'école est-il trop long, risqué ou trop cher ?
- `formation_souhaitee` : L'adolescent souhaite-t-il une formation ou une autre voie éducative ?
- `difficulte_economique` : Une difficulté d'argent du ménage pousse-t-elle l'enfant à travailler ?
- `revenu_dependant` : Le ménage dépend-il durablement du travail de l'enfant ?
- `garde_enfants` : L'enfant garde-t-il des plus jeunes, ou suit-il ses parents au champ faute de garde ?
- `danger_collectif` : Le même danger existe-t-il dans plusieurs exploitations ?
- `obstacle_collectif` : Un obstacle collectif est-il établi (école trop éloignée, corvée d'eau) ?
- `etat_civil_collectif` : Plusieurs familles ont-elles un problème d'état civil ?
- `grave_danger_vital` : Gravité 1 : y a-t-il un danger pour la vie de l'enfant ?
- `grave_repetition` : Gravité 2 : le problème se répète-t-il de façon systématique sur le site ?
- `grave_dommage_durable` : Gravité 3 : un dommage durable est-il possible ?
- `grave_complicite` : Gravité 4 : le personnel ou la direction laisse-t-il faire en connaissance de cause ?

## Échéances

| Repère | Départ | Texte officiel lu |
|---|---|---|
| Parler avec le ménage, si le contact est sûr | identification | oui |
| Avoir fourni un soutien réel à l'enfant ou au ménage | identification | oui |
| Visite de suivi en personne avec l'enfant | visite | oui |
| Transmettre le cas et protéger l'enfant (48 heures) | plainte | non, délai validé quand même |
| Évaluer la gravité, enquêter et décider (4 semaines) | plainte | non, délai validé quand même |
| Corriger et valider le plan (12 semaines) | plainte | non, délai validé quand même |
| Avoir réalisé le plan (52 semaines) | plainte | non, délai validé quand même |
| Remettre les preuves à l'auditeur (10 semaines) | audit | non, délai validé quand même |
| Avoir résolu le cas, et avant le prochain audit (50 semaines ; documents 2 semaines avant l'audit) | audit | non, délai validé quand même |

## Sources

- Mission SCPB du 28 décembre 2026 (liste approuvée par écrit le même jour)
- ICI, critères de base des SSRTE (9 septembre 2025) : https://www.cocoainitiative.org/sites/default/files/resources/ici_core-criteria-for-clmrs_fr_1.pdf
- ICI, fiche 51 : choisir un soutien dans un SSRTE : https://www.cocoainitiative.org/sites/default/files/media-files/2026-07/fr_51_identification-des-activites-de-soutien.pdf
- ICI, fiche 53 : comment prioriser le soutien : https://www.cocoainitiative.org/sites/default/files/media-files/2026-07/fr_53_comment-prioriser-le-soutien.pdf
- ICI, fiche 56 : orienter les enfants en danger : https://www.cocoainitiative.org/sites/default/files/media-files/2026-06/56_practical-measures_referring-children-in-danger.pdf
- ICI, revue d'efficacité des SSRTE (2021) : https://www.cocoainitiative.org/sites/default/files/resources/ICI-CLMRS-Effectiveness-Review_summary_EN.pdf
- Rainforest Alliance, annexe Social v1.3, § 1.2 (délais donnés par la mission, validés le 28 décembre 2026 ; texte officiel non relu)

Lus en entier : les critères ICI de septembre 2025. **Pas relu** : le texte Rainforest Alliance v1.3 (le site refuse la
lecture automatique) ; ses délais viennent de la mission. Les textes camerounais (arrêtés, numéros d'appel) n'ont été
vus que dans des extraits : ils ne sont pas dans le catalogue.

## Accord du 28 décembre 2026

Le responsable du projet a répondu par écrit « je valide pour tout » à la liste des points à valider. Sont donc acquis :

1. le catalogue ci-dessus, version `SCPB-CM/2026.0` ;
2. les délais, y compris ceux de Rainforest Alliance, **sans relecture du texte officiel** : à comparer avec lui avant un audit ;
3. les droits de la table `protection_permissions` : Administrateur, Durabilité et traçabilité et Référent protection peuvent
   confirmer, suivre, clôturer et lire le tableau à partager ; seul le Référent a l'accès spécialisé ;
4. le seuil de 5 enfants du tableau à partager (les nombres de 1 à 4 sont masqués). Deux dates comparées peuvent encore
   montrer un écart d'un enfant.

Cet accord ne porte pas sur les règles de **détection** (`CM-PE/2026.0-draft`, voir `REGLES.md`), qui restent un brouillon.

## Informations encore à donner

Elles étaient dans la liste, mais aucune valeur n'a été fournie. Rien n'est inventé à leur place.

1. Les numéros à appeler en urgence et le protocole local de signalement.
2. La durée de conservation des dossiers et leur suppression sécurisée. En attendant, rien n'est supprimé automatiquement.
3. Les services de l'annuaire : vide au départ, à remplir après vérification.

## Pas encore fait

- Travail **hors connexion** sur les dossiers : écrit et testé en local (migration 030, voir `HORS_CONNEXION.md`), **pas en
  service** : il manque l'accord, l'essai sur un vrai téléphone et le nouvel APK. L'écran d'urgence attend les numéros et consignes.
- Carte par zone, version anglaise du portail, indicateurs ICI 3.1 à 3.5.
- Limite par zone pour l'équipe de protection : elle lit toute sa coopérative, comme décidé le 27 décembre 2026.

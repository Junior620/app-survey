# Dossiers de protection sur le téléphone, sans réseau (migration 032)

Écrit le 28 décembre 2026. La migration `032_protection_field.sql` est **en production** depuis ce jour. Il faut l'APK version 7
ou plus. Testé sur la base locale et par des tests automatiques ;
**le parcours complet n'a pas encore été essayé sur un vrai téléphone.**

- Téléphone : `apps/mobile/src/protectionCases/`, écrans `app/(protected)/protection-*.tsx`
- Serveur : `supabase/migrations/032_protection_field.sql`, posée sur les règles de la 029
- Mots communs au portail et au téléphone : `packages/shared/src/protection/followup.ts`
- Questions à poser : le même moteur que le portail (`packages/clmrs-engine/src/individual/remediation.ts`)

## Qui reçoit quoi

Un compte Administrateur, Durabilité et traçabilité ou Référent protection reçoit **seulement les dossiers ouverts qui lui
sont confiés**. Le téléphone reçoit : prénom, référence, sexe, âge, planteur, site, secteur, zone, motifs, réponses, mesures et
visites. Il ne reçoit **jamais** : point GPS, téléphone, pièce d'identité, réponses d'enquête, notes, récit, historique, coûts.

La personne peut enregistrer une visite faite, répondre à une question et faire avancer une mesure. Confirmer, confier, résoudre
ou clore un cas reste dans le portail : le serveur n'offre pas ces actions au téléphone. Les rôles Agent terrain, Responsable de site,
Visiteur et Utilisateur ne reçoivent aucun dossier.

## Stockage et effacement

Les dossiers sont dans un fichier à part, chiffré (SQLCipher), avec sa propre clé dans le coffre du téléphone. Si le téléphone
ne sait pas chiffrer, rien n'est téléchargé.

| Cas | Ce qui se passe |
|---|---|
| Dossier confié à quelqu'un d'autre, réuni à un autre ou résolu | il quitte le téléphone **au prochain contact avec le serveur** |
| Déconnexion | tout est effacé, même sans réseau ; une saisie non envoyée est annoncée avant |
| Un autre compte se connecte | les dossiers du compte précédent sont effacés avant l'ouverture |
| Téléphone oublié par l'administrateur | tout est effacé au prochain contact ; il faut se reconnecter pour recevoir à nouveau |
| Rôle retiré | tout est effacé au prochain contact |
| Effacement coupé (batterie) | la clé part en premier, donc le fichier est déjà illisible ; la fin se fait au redémarrage |

Un téléphone qui ne retrouve jamais le réseau garde donc les dossiers, chiffrés, jusqu'à la déconnexion.

## Envoi, doublons et conflits

- Chaque saisie a une clé unique, créée à l'ouverture du formulaire. Envoyée dix fois, elle n'est enregistrée qu'une fois.
- L'envoi est automatique dès que le réseau revient, aussi pour les rôles qui envoient les enquêtes à la main.
- Le serveur compare la version du dossier. S'il a changé, **rien n'est écrit** : le téléphone montre ce qui a changé et la
  saisie, et la personne choisit « Garder ma saisie », « Corriger » ou « Supprimer ».
- Une saisie sur un dossier retiré n'est pas envoyée. Elle reste lisible pour être transmise, puis supprimée par la personne.
- Le serveur garde une empreinte de chaque saisie, pas une copie.

## Écran « Urgence »

Il s'ouvre sans réseau. Il montre seulement les consignes et les numéros approuvés par la SCPB, écrits dans
`apps/mobile/src/protection/urgence.json`. **Rien n'est approuvé aujourd'hui** : l'écran affiche « À renseigner ». Pour publier :
statut `APPROUVEE`, nom, fonction et date de l'approbation, consignes, numéros, puis un nouvel APK. Sans approbation complète,
rien ne s'affiche. L'ancien texte du bouton « Procédure de protection » des enquêtes n'a pas changé : il est toujours provisoire.

## Journaux

Aucun nom d'enfant, point GPS ou récit dans les journaux, notifications ou messages d'erreur. Le téléphone n'envoie aucune
notification. L'administrateur voit seulement un nombre de saisies en attente par téléphone.

## Mise en service

1. Fait le 28/12/2026 : sauvegarde, puis migration 032. Le portail ne change pas.
2. Fait le 28/12/2026 : APK version 7 construit, signé avec la clé officielle et installé sur un premier téléphone ; il démarre.
3. À faire : installer cette version sur les téléphones des personnes chargées de dossiers, et faire le contrôle « Sur le téléphone » de `RECETTE.md`.

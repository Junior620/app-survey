# Mises à jour de l'application

Deux sortes de nouvelles versions, à partir de l'APK 8 :

| | Mise à jour automatique | Nouvel APK |
|---|---|---|
| Contient | écrans, textes, calculs, images | tout, y compris les parties Android |
| Arrive | toute seule, par le réseau | installé à la main, par-dessus l'ancien (même signature) |
| À utiliser pour | la plupart des changements | module Android ajouté ou mis à niveau, permission, nouvelle version d'Expo |

Les téléphones qui ont l'APK 7 ou plus ancien ne reçoivent aucune mise à jour automatique.

## Sur le téléphone

- L'application demande s'il y a du nouveau à chaque lancement, puis au plus toutes les 30 minutes quand elle est ouverte.
  Fermée, elle ne télécharge rien.
- Elle télécharge sans rien interrompre. La nouvelle version démarre au **prochain lancement**, jamais au milieu d'une saisie.
- Sans réseau, elle s'ouvre normalement avec la version qu'elle a déjà.
- « Paramètres » montre la version et dit si une mise à jour attend.
- Si la nouvelle version plante au démarrage, le module revient à la précédente.
- Les données ne changent pas de place et rien des enquêtes ou des dossiers ne passe par ce service. Expo voit seulement
  les demandes de mise à jour des téléphones (adresse réseau, version, Android).

## Publier (seulement après un « oui » clair, donné juste avant)

1. Dans `app.json`, augmenter `version` (1.0.0 → 1.0.1). Ne pas toucher `versionCode` ni `runtimeVersion`. Fusionner dans `main`.
2. Dans un dossier à jour avec `main` et où `apps/mobile/.env` existe :
   `node scripts/prepare-update.mjs "Ce qui change"`. Il contrôle, prépare, et ne publie rien.
3. Après accord, lancer la commande qu'il affiche. Il faut être connecté au compte Expo `app-survey`.
4. Vérifier sur un téléphone : ouvrir, attendre une minute, fermer complètement, rouvrir, lire la version dans « Paramètres ».
5. Dans le portail, « Appareils » montre qui est à jour : `1.0.1 (8)` = mise à jour 1.0.1 sur l'APK 8.

Retour arrière : `npx eas-cli update:rollback`.

## Nouvel APK

Augmenter ensemble `versionCode` et `runtimeVersion` (un test le contrôle), et `version` (1.0.x → 1.1.0). Chaque APK a sa
propre ligne : une mise à jour faite pour l'APK 9 n'arrive jamais sur un APK 8.

## À savoir

- **Le compte Expo peut changer l'application de tous les téléphones.** Mot de passe unique et double vérification obligatoires.
  La signature des mises à jour par une clé à nous n'existe que dans les offres payantes Production et Enterprise.
- Offre gratuite : 1 000 téléphones qui téléchargent une mise à jour par mois (page des tarifs d'Expo, décembre 2026).
- Une mise à jour qui change la base du téléphone (`SCHEMA_VERSION`) ne se retire pas proprement : préférer un APK.

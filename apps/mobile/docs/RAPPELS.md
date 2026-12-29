# Rappels de synchronisation

S'il reste du travail à envoyer (le même nombre que sur l'onglet « Synchro »), le téléphone affiche un rappel à
**19 h, 20 h et 21 h**, tous les jours, jusqu'à la synchronisation complète. Les rappels sont posés sur le téléphone :
ils marchent sans réseau, application fermée, et après un redémarrage. Ils n'envoient rien.

- Tout est envoyé : les rappels sont retirés. Envoi partiel : ils restent. Nouvelle saisie : ils reviennent.
- Déconnexion : les rappels restent s'il y a du travail non envoyé.
- Un autre compte a laissé du travail sur le téléphone : un seul rappel par jour, à 19 h.
- L'autorisation est demandée une fois, quand il y a du travail à envoyer et qu'aucune saisie n'est ouverte. En cas de
  refus, la page Synchro le dit et propose de les activer.
- Toucher un rappel ouvre la page Synchro, sauf si une enquête, un formulaire ou un relevé de parcelle est ouvert.
- « Forcer l'arrêt » dans les réglages Android coupe les rappels jusqu'à la prochaine ouverture de l'application.
- Les saisies des dossiers de protection de l'enfant partent par un autre chemin et ne sont pas comptées ici.

Règles : `src/reminders/reminderPlan.ts` et `reminderUpdater.ts`. Téléphone : `syncReminders.ts`.

## Pour l'APK

Module Android ajouté (`expo-notifications`) : les rappels n'arrivent qu'avec un **nouvel APK**. Si le dossier `android` est
préparé à la main (`C:\mk`), y reporter l'icône, la couleur et les autorisations de `app.json`.

L'heure exacte demande `SCHEDULE_EXACT_ALARM` (Android 12) et `USE_EXACT_ALARM` (13 et plus), accordées sans question à
une application installée par fichier. **Google Play les réserve aux réveils et agendas** : à retirer avant une publication
sur le Play Store. Sans elles, un rappel peut arriver jusqu'à une heure plus tard.

## À essayer sur un vrai téléphone

1. Faire une saisie : la question d'autorisation s'affiche. Accepter.
2. Avancer l'heure du téléphone à 18 h 59, fermer l'application : le rappel arrive à 19 h. Remettre l'heure automatique.
3. Le toucher : la page Synchro s'ouvre, application fermée ou ouverte.
4. Synchroniser : le rappel affiché disparaît, et rien n'arrive à 20 h.
5. Refaire une saisie, redémarrer le téléphone sans ouvrir l'application : le rappel suivant arrive.
6. Refuser l'autorisation : la page Synchro propose « Activer les rappels ».

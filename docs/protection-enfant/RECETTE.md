# Guide de recette : suivi des cas et remédiation

Avec des enfants **fictifs** seulement, jamais en production.

## Contrôles automatiques

La base de test locale doit tourner (voir `apps/web/rls/db.ts`). Dans `apps/web` :

    npm run test:rls     # base : droits, compteurs, cas A à I
    npm test             # portail
    npm run typecheck
    npm run lint

Dans `packages/clmrs-engine` : `npm test` (propositions, délais, gravité).

Les cas A à I sont dans `apps/web/rls/protection_remediation.rls.test.ts` : A et B à confirmer, C confirmé sans plan,
D en remédiation, E en suivi, F et G résolus, H non confirmé, I besoin social seul. Attendu : **2 / 3 / 2**, 5 confirmés.

| Scénario de la mission | Vérifié par |
|---|---|
| 1. Zones, total égal, petits groupes masqués | « Recette 1 » |
| 2. Pas de doublon, deux enfants d'un ménage, envoi répété | « Recette 2 » et `protection.rls.test.ts` |
| 3. Confirmer A (1/4/2), rouvrir F (2/4/1), passé inchangé | « Recette 3 » |
| 4. Acte de naissance seul, présence près d'un traitement | « Recette 4 et 5 » et `remediation.test.ts` |
| 5. Contrainte, partenaire indisponible | « Recette 4 et 5 » ; écran d'urgence sans réseau : `apps/mobile/src/protection/emergency.test.ts` |
| 6. Résolution refusée, limites de 3 et 6 mois | « Recette 6 » |
| 7. Accès refusés, journaux, deux personnes en même temps | « Recette 7 » et « Recette 3 » ; hors connexion : `protection_field.rls.test.ts` et `apps/mobile/src/protectionCases/*.test.ts` |
| 8. Indisponible ou zéro | « Recette 8 » |

## Contrôle à la main (15 minutes)

1. Ouvrir « Protection de l'enfant ». Les trois compteurs, leur part et la date sont visibles sans défiler.
2. Cliquer un compteur : la liste du dessous a le même nombre.
3. Cliquer une zone, ouvrir un dossier, revenir : le filtre est toujours là.
4. Ouvrir un cas à confirmer, choisir « Confirmer le cas », écrire une raison : la page va aux mesures proposées.
5. Ouvrir « Pourquoi cette action ? » : la raison, la source et le contrôle sont écrits. Rien n'est coché d'avance.
6. Cocher deux mesures, « Ajouter au plan », donner un responsable et une date. En écarter une avec une raison.
7. « Valider le plan » sans l'avis de l'enfant : refusé, avec un message clair.
8. Enregistrer une visite sans entretien avec l'enfant : « Pas de travail constaté » est impossible.
9. Répondre « Oui » à la question sur la contrainte avec le profil Durabilité : le dossier se ferme pour ce profil.
10. Ouvrir « Tableau à partager » : les nombres de 1 à 4 sont masqués, aussi dans le fichier téléchargé.
11. Refaire les étapes 1 à 4 sur un téléphone.

## Sur le téléphone (après la migration 032 et le nouvel APK, jamais fait à ce jour)

1. Dans le portail, confier deux dossiers fictifs à un compte Durabilité. Sur le téléphone, ouvrir « Mes dossiers de protection » :
   les deux dossiers sont là, et aucun autre.
2. Mode avion. Fermer puis rouvrir l'application : les dossiers s'ouvrent. L'écran « Urgence » aussi.
3. Toujours sans réseau : enregistrer une visite, répondre à une question, faire avancer une mesure. « En attente d'envoi » s'affiche.
4. Remettre le réseau : les trois saisies partent. Dans le portail, chacune est là **une seule fois**.
5. Mode avion, écrire une visite. Dans le portail, changer le même dossier. Remettre le réseau : le téléphone montre les
   changements et demande de choisir. Rien n'est écrit avant le choix.
6. Mode avion, écrire une saisie. Dans le portail, confier le dossier à quelqu'un d'autre. Remettre le réseau : le dossier part du
   téléphone, la saisie reste dans « Saisies à transmettre ».
7. Écrire une saisie sans réseau, puis « Déconnexion » : le message annonce qu'elle sera effacée. Se reconnecter : elle n'est plus là.
8. Dans le portail, oublier le téléphone : au contact suivant, les dossiers disparaissent et l'écran dit pourquoi.

## Mise en service (seulement après un « oui » clair, donné juste avant)

**Fait le 28 décembre 2026**, avec l'accord du responsable du projet : base sauvegardée, 029 appliquée, portail avancé à la même
version. La production n'avait alors aucune enquête ni aucun dossier. Contrôlé en lecture seule : page ouverte par
l'administrateur, refusée sans connexion, tables sans droit client, 969 planteurs inchangés. Les étapes restent ici pour une autre base.

1. Sauvegarder la base.
2. Appliquer `029_protection_remediation.sql` **et** mettre en ligne le portail de la même version, l'un après l'autre :
   la 029 remplace des fonctions que l'ancien portail appelle, sa page Protection cesserait de marcher.
3. Ouvrir la page Protection et comparer le nombre de dossiers avec l'avant.
4. Les téléphones ne changent pas : aucun nouvel APK n'est nécessaire pour ce lot.

Retour arrière, **seulement avant la première utilisation** des nouveaux écrans : relancer dans l'ordre la 024, la 025
**et la 026**, chacune dans une transaction, puis remettre l'ancien portail. Ne jamais relancer la 024 seule : elle remet
aussi les anciennes fonctions du recalcul automatique, que la 026 a remplacées. Les nouvelles tables peuvent rester.

Dès qu'une nouvelle action est notée dans le journal, la 024 s'arrête avec une erreur, et l'ancien portail ne connaît pas
les statuts « En remédiation » et « Résolu ». Il faut alors restaurer la sauvegarde, ou corriger par une nouvelle migration.

# Navigation du portail web

Quatre profils entrent dans le portail :

| Profil | Rôle en base | Pages |
|---|---|---|
| Administrateur | `ADMIN` | tout |
| Durabilité et traçabilité (28/12/2026) | `RESPONSABLE_DURABILITE` | Protection de l'enfant, Identités à vérifier, Planteurs et Cartographie GPS **en lecture** (migrations 027 et 028) |
| Référent protection | `REFERENT_PROTECTION` | Protection de l'enfant, Identités à vérifier |
| Utilisateur (28/12/2026, migration 031) | `UTILISATEUR` | Accueil simple, Enquêtes reçues et leur détail, Planteurs, Protection de l'enfant, Identités à vérifier, Cartographie GPS, Comptes : **tout en lecture**, sans bouton de modification ni téléchargement |

Les autres rôles (Agent terrain, Responsable de site, Visiteur) sont refusés à la connexion **et** par
chaque fonction serveur. Ils continuent d'utiliser l'application mobile.

« Visiteur » est le nouveau nom de « Auditeur » (28/12/2026) : le rôle en base reste `AUDITEUR`.

« Durabilité et traçabilité » est le nouveau nom de « Responsable durabilité » dans le portail : le rôle en
base ne change pas, donc les comptes et les téléphones non plus. L'application affiche encore l'ancien nom.
Pour ce profil, la page Planteurs n'a pas de bouton « Ouvrir » (les enquêtes lui restent fermées) et la page
Cartographie GPS n'a ni contrôles ni réglages.

## Protection de l'enfant (migration 029)

`/protection` (compteurs, zones, liste), `/protection/:id` (dossier), `/protection/partage` (tableau masqué),
`/protection/services` (annuaire). Les filtres sont dans l'adresse. Le site et la campagne du bandeau n'y servent
pas et n'y sont pas affichés : la campagne en cours cacherait un ancien cas encore ouvert.

## Barre latérale (5 groupes au plus ; une entrée n'existe que si sa page existe)

| Groupe | Entrée | Page | Livrée |
|---|---|---|---|
| Pilotage | Accueil | `/` | ✔ |
| Enquêtes | Enquêtes reçues | `/reponses` → `/reponses/:id` | ✔ |
| Terrain | Planteurs | `/planteurs` | ✔ |
| Terrain | Coopératives (administrateur : filtre par site, planteurs, agents du site sans les ADG, formations ; aucune fonction serveur nouvelle) | `/cooperatives` | ✔ |
| Terrain | Cartographie GPS (carte satellite, coordonnées de chaque contour, export GeoJSON et CSV sauf pour « Utilisateur », contrôles, réglages) | `/cartographie` | ✔ |
| Durabilité | Signalements, remédiation | — | attend une table serveur (non affichée) |
| Administration | Comptes, sites, campagnes, modèles, journal | — | étape 2 (non affichée) |

## Bandeau

Site actif (seuls les sites permis ; « Tous mes sites » s'il y en a plusieurs), campagne (active par défaut),
dates de la campagne, « Dernière réception : JJ/MM/AAAA à HH:MM (heure du Cameroun) », nom et profil,
« Se déconnecter ». En mode Démonstration, un bandeau permanent le signale.

## Premier parcours

Connexion → choix du site → Accueil (avancement) → clic sur un chiffre → `/planteurs` ou `/reponses`
filtrée (même filtre que l'indicateur) → « Ouvrir » → détail en lecture seule (relu avec sa version, complétude,
lecture journalisée).

## URL

Seuls des identifiants techniques et des mots de filtre : `site`, `campagne`, `statut`, `questionnaire`,
`anciennete`, `enquete`, `parcelle`, `page`, et l'identifiant opaque de la réponse. **Jamais** de nom, de code planteur,
de téléphone ni de réponse. La recherche par nom (pages Planteurs et Cartographie GPS) et la parcelle choisie sur la carte restent
dans l'état de la page.

## Clavier et petits écrans

- Lien « Aller au contenu » en premier ; focus visible partout.
- ≤ 900 px : la barre latérale devient un panneau ouvert par « Menu » ; à l'ouverture le focus va sur
  le premier lien ; Échap ferme et rend le focus au bouton ; fermé, il est hors de l'ordre de tabulation.
- Vérifié à 1440, 1280, 768 et 390 px : aucun débordement horizontal (les tableaux défilent dans leur cadre).

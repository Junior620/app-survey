# Navigation du portail web

**Le portail web est réservé au profil Administrateur** (décision du 17/12/2026). Les autres rôles
(Responsable Durabilité, Référent protection, Agent terrain, Responsable de site, Auditeur) sont
refusés à la connexion **et** par chaque fonction serveur (`web_profile()` ne renvoie un profil que
pour `ADMIN`). Ils continuent d'utiliser l'application mobile.

## Barre latérale (5 groupes au plus ; une entrée n'existe que si sa page existe)

| Groupe | Entrée | Page | Livrée |
|---|---|---|---|
| Pilotage | Accueil | `/` | ✔ |
| Enquêtes | Enquêtes reçues | `/reponses` → `/reponses/:id` | ✔ |
| Terrain | Planteurs | `/planteurs` | ✔ |
| Terrain | Cartographie GPS (carte satellite, contrôles, réglages) | `/cartographie` | ✔ |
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

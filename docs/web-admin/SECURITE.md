# Sécurité du portail web

## Principes

- **Réservé à l'administrateur, avec deux exceptions nommées.** `web_profile()` (migration 020) ne renvoie
  `admin` que pour le rôle `ADMIN` ; tout autre rôle reçoit `web_forbidden` (code 42501), export compris.
  Exceptions : la protection de l'enfant (`web_protection_*`, migration 024) et la lecture des planteurs et des
  parcelles par « Durabilité et traçabilité » (migration 028). Pour un rôle sans aucun accès, le client refuse
  aussi la connexion et ferme la session Supabase de l'onglet.
- **Droits appliqués par le serveur.** Le portail ne lit **aucune table directement** : uniquement les
  fonctions `web_*` (`security definer`), qui appliquent la coopérative (`my_cooperative_id()`), les sites
  (`can_see_site()`) et le rôle. Les fonctions internes (`web_scope_responses`, `web_mask_*`) ne sont pas
  appelables par un client.
- **Aucun secret privilégié dans le client** : URL + clé anon seulement (`VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY`). Session dans `sessionStorage` (fermer l'onglet déconnecte). Pas de `localStorage`
  (règle ESLint).
- **Jamais de téléphone ni de CNI** dans une réponse de fonction (test « aucune fonction ne renvoie téléphone ou CNI »).
- **Photos et signatures** : jamais affichées dans le portail.
- **Mode Démonstration** : données fictives en mémoire, seulement en développement (`npm run demo`) ;
  `vite build` en mode démo **échoue** volontairement.

## Matrice ressource × action

| Ressource | Action | Administrateur | Autres rôles |
|---|---|---|---|
| Session portail | ouvrir | ✔ | ✘ refusé |
| Sites, campagnes | lister | ✔ ses sites / sa coopérative | ✘ |
| Indicateurs | lire | ✔ | ✘ |
| Réponses | lister | ✔ | ✘ |
| Réponse | ouvrir le détail | ✔ journalisé | ✘ |
| Réponses | exporter CSV | ✔ journalisé | ✘ |
| Cible de campagne | lire / remplacer | fonctions gardées, plus appelées par le portail | ✘ |
| Planteurs, parcelles (carte) | lire | ✔ ses sites | Durabilité et traçabilité ✔ ; autres ✘ |
| Journal `web_access_log` | lire | ✔ | ✘ (0 ligne) |
| Journal `web_access_log` | écrire / modifier / supprimer | ✘ (seules les fonctions écrivent) | ✘ |
| Autre coopérative | quoi que ce soit | ✘ | ✘ |

## Catégories sensibles

| Catégorie | Exemples | Admin |
|---|---|---|
| Enfant | `hh_roster`, `hhlist`, questionnaires protection de l'enfant | lisible |
| Revenu | `min_inc`, `tree_rev`, `worker_cash`… | lisible |
| Identité | noms des travailleurs (`worker_roster`) | lisible |
| GPS | GeoJSON dans une réponse | lisible |
| Photo, signature | — | **jamais** |

La table `web_sensitive_keys` et `src/security/sensitiveKeys.ts` sont tenues identiques (test de parité).
Le masquage par catégorie reste en place côté serveur : il servira si d'autres profils sont ouverts plus tard.

## Traçabilité

`web_access_log` reçoit une ligne pour chaque détail ouvert (`response_detail`), chaque export (`export`,
avec le nombre de lignes et les filtres) et chaque modification de cible (`targets_set`).

## Recalcul automatique de la protection (migration 026)

Toutes les 15 minutes, la base regarde s'il reste des enquêtes « Travail des enfants » à recalculer. Si oui,
elle appelle la fonction `protection-replay`, qui refait le calcul du téléphone et trace les écarts. Le dossier
d'un enfant s'ouvre dès l'envoi du téléphone : ce recalcul est une seconde vérification.

- **Mot de passe propre à cette tâche** (`protection_replay_token`), créé au hasard par la base et gardé dans
  Vault. Il ne permet que de lancer un recalcul. La clé de service du projet n'est pas enregistrée dans la base.
- **`verify_jwt = false`** pour cette fonction (`supabase/config.toml`) : elle vérifie ce mot de passe avant tout
  le reste et répond 403 sinon.
- **Adresse de la fonction** (`protection_replay_url`) : absente de la migration, donc une copie de la base
  n'appelle jamais la production.
- **Échecs** : une enquête en échec passe après les autres, puis est laissée de côté après 5 essais.
- **Enquête corrigée avant son recalcul** : l'ancienne version n'est pas recalculée (elle reste marquée « Pas
  encore recalculé »), seule la nouvelle l'est.

En service en production depuis le 2026-12-27. Ordre suivi, à reprendre pour un nouveau projet : migration 026, puis déploiement de
`protection-replay`, puis enregistrement de l'adresse. Les commandes de mise en service, de suivi et d'arrêt sont
en tête de la migration.

## Profil « Durabilité et traçabilité » (migration 028)

Le rôle `RESPONSABLE_DURABILITE` lit, pour sa coopérative et sans rien modifier :

| Fonction | Contenu |
|---|---|
| `web_field_scope()` | sites et campagnes du bandeau |
| `web_planters(site, campagne)` | code, nom, site, état de l'enquête annuelle, dernière réception, agent ; **jamais** l'enquête, ses réponses, le téléphone ni la CNI |
| `web_parcel_map(site, contours)` | parcelles, planteur, surface mesurée (027) |

Tout le reste lui est refusé par le serveur : enquêtes, exports d'enquêtes, accueil, comptes, campagnes, sites,
réglages, journal, appareils. Le Référent protection n'a aucune de ces trois fonctions. Tests :
`rls/durability_access.rls.test.ts`, qui compare aussi la liste avec celle de l'administrateur.

En service en production depuis le 2026-12-28 (elle demande la 027 avant). Sur une base qui ne l'a pas, ce profil
ouvre la protection de l'enfant, et les pages Planteurs et Cartographie GPS lui affichent un message. Pour
revenir en arrière : supprimer `web_planters` et `web_field_scope`, puis relancer la 027.

## Rôle « Utilisateur », lecture seule (migration 031, en production depuis le 28/12/2026)

Décision de l'utilisateur du 28/12/2026 : ce rôle **voit** les enfants, les dossiers de protection, le détail des enquêtes et les comptes,
et **ne modifie rien**. Pour sa coopérative seulement, il lit :

- `web_field_scope()`, `web_planters()`, `web_parcel_map()` : sites, planteurs, parcelles ;
- `web_responses()`, `web_response_detail()` : les enquêtes, avec les mêmes réponses que l'administrateur (téléphone, CNI, revenus et enfants compris) ;
- `web_protection_board()`, `web_protection_case()`, `web_protection_identities()`, `web_protection_share()`, `_services()`, `_staff()`, `_zone_options()` ;
- `web_users()` : la liste des comptes.

Chaque ouverture d'une enquête ou d'un dossier est notée dans `web_access_log`, comme pour les autres rôles.

- **Dossier à accès restreint** : reste réservé au circuit spécialisé et à la personne en charge (règle de la migration 029). Les réponses de
  l'enquête elle-même restent lisibles dans « Enquêtes reçues », comme pour l'administrateur.
- **Fermés** : export, tableau de bord de l'administrateur, campagnes, sites, formations, appareils, journal, rapports, réglages.
- **Gardes** : les lectures ouvertes passent par `web_require_survey_reader()`, `web_require_account_reader()` et
  `web_require_protection_reader()`. Une migration qui réécrit une de ces fonctions doit garder cette garde, sinon le rôle perd la page.
- **Tables fermées** : les anciennes règles ne bloquent que `AUDITEUR` par son nom, donc un nouveau rôle aurait pu lire presque tout
  et écrire. Une règle restrictive `portal_reader_closed` ferme toutes les tables et les fichiers à ce rôle.
- **Nouvelle table** : si un compte connecté peut y accéder, sa migration doit appeler
  `select public.close_to_portal_reader('public.ma_table');`. Un test échoue si on l'oublie.
- **Nouveau rôle** : même précaution, ne jamais compter sur les anciennes règles.
- **Création du compte** : la fonction `admin-users` (non modifiée) ne connaît pas ce rôle. Le portail lui envoie `AUDITEUR`, qu'elle
  vérifie sans l'enregistrer, puis `web_user_save` écrit `UTILISATEUR`.
- Pas de bouton de téléchargement ; ce qui est affiché peut toujours être recopié.
- Ce rôle ne marche pas dans l'application mobile : la base lui refuse son profil et toute donnée.

Tests : `rls/reader_role.rls.test.ts`.

## Suivi des cas de travail des enfants (migration 029)

Voir `docs/protection-enfant/REMEDIATION.md`. Toutes les lectures et écritures passent par `web_protection_*` :
coopérative, droit (`protection_permissions`), accès restreint et version du dossier sont vérifiés par le serveur, dans une
seule transaction avec verrou. Les tables n'ont aucun droit client. Le journal note qui a fait quoi sur quel dossier, jamais
le contenu. `web_protection_share` masque les petits nombres côté serveur et n'accepte aucun filtre. Tests :
`rls/protection_remediation.rls.test.ts`.

## Dossiers sur le téléphone (migration 032, en production depuis le 28/12/2026)

Voir `docs/protection-enfant/HORS_CONNEXION.md`. Deux fonctions seulement, `web_protection_field_pull` et
`web_protection_field_submit`, pour les dossiers confiés au compte. Elles passent par les règles de la 029 (rôle, coopérative,
version). Une clé par saisie empêche les doublons ; le serveur garde une empreinte, pas le contenu. Un téléphone oublié ne reçoit
plus rien avant une nouvelle connexion. Tests : `rls/protection_field.rls.test.ts`.

## Carte des parcelles (migration 027)

`web_parcel_map(site, contours)` est en **lecture seule** et réservée à l'administrateur (la 028 y ajoute
« Durabilité et traçabilité ») : dernier relevé de
chaque parcelle active de ses sites, avec le planteur, la surface mesurée et le contour. Elle ne modifie aucune
table et les téléphones ne l'appellent pas. En service en production depuis le 2026-12-28. Sur une base qui ne
l'a pas, la page Cartographie GPS affiche un message à la place de la carte et le reste du portail fonctionne.

- **Fond satellite** : Esri World Imagery (`server.arcgisonline.com`), comme dans l'application, sans clé. Le
  navigateur demande les images de la zone affichée : Esri voit donc quelle zone est regardée, jamais les
  contours ni les noms. L'attribution affichée sur la carte est obligatoire.
- **Changer de fournisseur** (service avec clé), dans `apps/web/.env.local` : `VITE_MAP_SATELLITE_TILES`
  (adresse des images, avec `{z}`, `{x}`, `{y}`) et `VITE_MAP_SATELLITE_ATTRIBUTION`. Une clé de carte est
  visible dans le navigateur : la limiter au domaine du portail chez le fournisseur.

## Écart existant hors portail (P0)

Depuis la migration 019, **tout compte de la coopérative peut lire directement** `planteurs` (téléphone, CNI),
`survey_responses_remote` (données des enfants) et `attachments_meta`. Le portail ne s'appuie pas sur ces
lectures, mais la faille reste ouverte pour l'application mobile et l'API. Un test RLS la documente
(« ÉCART CONNU ») : il échouera le jour où elle sera fermée.

## Base de test

Tests serveur sur un conteneur Postgres **local** dédié (`appsurvey-web-rls`, `127.0.0.1:56322`), pas sur
Supabase CLI (ports 54321-54324 déjà pris par un autre projet). `rls/db.ts` refuse tout hôte non local.
Le jeu de données fictif est `apps/web/rls/seed_web_test.sql` (généré par `scripts/gen-seed.ts`).
La production est à la migration 032 (2026-12-28) ; la 030 n'existe pas, son numéro est resté libre.

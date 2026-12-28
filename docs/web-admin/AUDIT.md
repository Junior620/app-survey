# Audit fonctionnel — SCPB Survey (base 862d4b6, branche `feature/admin-web`)

Date : 17/12/2026. Lu dans le code ; les lignes **OV** côté serveur sont confirmées par les tests
`apps/web/rls/portal.rls.test.ts` sur une base locale (jamais sur la production).

Statuts : **OV** opérationnelle vérifiée · **P** partielle · **S** simulée · **A** absente · **NV** non vérifiable
· 📱 = n'existe que sur le téléphone (SQLite).

Colonne « Web » : état **après** ce travail (portail `apps/web`, réservé à l'administrateur).

## 1. Le parcours d'une enquête, de la saisie à l'écran de l'admin

| Étape | Où | Statut | Preuve |
|---|---|---|---|
| Saisie, enregistrement local `{answers, rosters, meta}` + outbox | Téléphone | OV 📱 | `apps/mobile/src/data/repositories/surveyResponsesRepository.ts` (`saveSurveyResponse`) |
| Envoi : upsert sur `id` dans `survey_responses_remote` | Téléphone → serveur | OV | `apps/mobile/src/data/syncService.ts` (`pushOne`) ; trigger `guard_mirror_write` (migration 009) |
| Renvoi sans doublon (même `id`, même révision) | Serveur | OV | test RLS « un renvoi de la même réponse… ne crée pas de doublon » |
| Lecture de la réponse par l'admin | **Avant** : seulement sur le téléphone (`syncPull.ts`) | 📱 | **Le flux s'arrêtait au serveur** : `rapports.tsx` / `syncReports.ts` ne font que compter |
| Lecture par l'admin dans le portail web | Web | OV (local) | `web_responses`, `web_response_detail` (migration 020) ; écrans `ResponsesPage`, `ResponseDetailPage` |
| Relecture avec **sa** version | Web | P | Contenu des versions absent du serveur : `questionnaire_versions_remote` ne reçoit que `{questionnaireId, versionNumber}` (`questionnairesRepository.ts`). Le portail relit avec un registre construit depuis le code mobile (v15, ménage v9, éducation v2, travail des enfants v5) et les fixtures v3/v4. Une version inconnue s'affiche **brute**, jamais avec une autre version |
| Date de finalisation | Serveur | A | Pas de `submitted_at` ; `updated_at` = heure de réception, réécrite à chaque envoi. La courbe utilise le **jour de réception** (dit à l'écran) |

## 2. Matrice par module (une ligne par action)

| Module | Fonction (rôle) | Mobile | Serveur | Web | Preuve dans le code | Données | Écart et priorité |
|---|---|---|---|---|---|---|---|
| Pilotage | Tableau de bord admin (ADMIN) | P 📱 | – | OV | `apps/mobile/src/data/adminDashboard.ts` ; web `DashboardPage.tsx` + `web_dashboard` | compte questionnaires/outbox local | Mobile : pas de couverture ni de courbe. Web : 4 indicateurs, courbe, barres, « À traiter » |
| Pilotage | Rapports de synchro (ADMIN) | P | P | A | `apps/mobile/src/data/syncReports.ts` | comptages sites/profils/réponses | Pas de filtre campagne. P2 |
| Pilotage | Fraîcheur des données | – | P | OV | `web_dashboard.lastReceivedAt` | `max(updated_at)` | Heure de **réception**, pas de saisie |
| Organisation | Créer un compte, mot de passe, rôle (ADMIN) | OV | OV | A | `apps/mobile/src/data/adminUsers.ts`, `supabase/functions/admin-users` | `profiles` | À reprendre dans le web (étape 2) |
| Organisation | Affecter un agent à un site (ADMIN) | OV | OV | A | `profile_sites` (011), `adminUsers.ts` | | – |
| Organisation | Sites, secteurs, coopératives de site | OV | OV | A | `sitesRepository.ts`, `secteursRepository.ts`, migrations 016, 017 | | Villages sans écran. P3 |
| Planteurs | Fiche, liste paginée, photo (AGENT) | OV | OV | A | `planteursRepository.ts`, table `planteurs` (007) | CNI, téléphone, photo | **P0 sécurité** : depuis 019, tout compte de la coopérative lit ces colonnes en direct (test « ÉCART CONNU ») |
| Ménages | Ménage et membres (AGENT) | OV 📱 | P | P | `apps/mobile/src/survey/household/*` | membres dans la réponse ménage | Pas de table ménage serveur. Le web les lit dans la réponse. P2 |
| Parcelles / carte | Saisie, GPS, contour, contrôle qualité | OV | OV | A | `geometryRepository.ts`, migrations 013–015, RPC `mapping_quality_report` | géométries | Pas d'action « refuser ». Pas d'écran web. P2 |
| Missions | Créer, suivre (RESP_SITE) | P 📱 | P | A | `missionsRepository.ts` | `missions` | P3 |
| Enquêtes — réponses | Lister par site/campagne/statut/questionnaire | 📱 | OV | OV | `web_responses` + `ResponsesPage.tsx` | `survey_responses_remote` | — (P0 traité) |
| Enquêtes — réponses | Ouvrir une réponse (lecture seule) | 📱 | OV | OV | `web_response_detail` + `ResponseDetailPage.tsx` | payload | Journalisé dans `web_access_log` |
| Enquêtes — réponses | Exporter (CSV) | – | OV | OV | `web_export_responses` + `lib/csv.ts` | | Même périmètre que la liste ; journalisé |
| Enquêtes — réponses | Complétude d'une réponse | P 📱 | – | OV | `ruleEngine.ts` (mobile) ; web `survey/completeness.ts` | | Questions requises, actives et évaluables de **sa** version |
| Enquêtes — modèles | Créer, éditer, publier, affecter | OV 📱 | P | A | `app/(protected)/(admin)/questionnaires/*`, `questionnairesRepository.ts` | | **P1** : contenu des versions non envoyé au serveur |
| Campagnes | Créer, clôturer (ADMIN) | OV | OV | P | `app/(protected)/(admin)/campagnes.tsx`, migration 010 | `campaigns` | Le web les liste ; la création reste sur le téléphone |
| Campagnes | Cible (planteurs à enquêter) | A | OV (local) | OV | migration 020 `campaign_targets`, `web_set_targets` ; `TargetsPage.tsx` | | **Nouvelle**. À appliquer en production après accord |
| Qualité | Contrôles de cartographie | OV | OV | A | `cartographie-controles.tsx` | | – |
| Traçabilité | Journal des actions des agents | OV | OV | A | `activity_log` (018), `journal.tsx` | | – |
| Traçabilité | Journal des lectures sensibles et exports | A | OV (local) | – | `web_access_log` (020) | | Lisible par l'admin seulement ; écran web à faire |
| Formations | Formations, séances, présences | OV | OV | A | session map-kobo en cours | | Non touché ici |
| Durabilité | Signalements et remédiation (protection de l'enfant) | P 📱 | P | A | `apps/mobile/src/clmrs/*` ; entités envoyées seulement dans `outbox_ingest` | | **P0 règle métier** : `submitWithClmrs.ts:184` crée `'unknown-child'`. Pas de table serveur |
| Durabilité | Espace Durabilité (mobile) | P 📱 | – | – | `app/(protected)/(durabilite)/recherche.tsx` : planteurs et parcelles reçus sur le téléphone (`src/data/localCopyViews.ts`) | copie locale | Résultats inventés retirés le 28/12/2026. Lecture seule, sans statut de conformité. Pas de recherche de lots : aucun lot sur le téléphone |
| Audit | Espace Visiteur (mobile, rôle `AUDITEUR`) | P 📱 | – | – | `app/(protected)/(auditeur)/index.tsx` : sites, planteurs et parcelles comptés dans la copie du téléphone (`src/data/localCopyViews.ts`) | copie locale | Chiffres inventés, boutons sans effet et faux export retirés le 28/12/2026. Pas de rapport à télécharger ; portail fermé à ce rôle |
| Synchronisation | Envoi, réception, conflits | OV 📱 | OV | – | `syncService.ts`, `syncPull.ts` | | – |
| Administration | Diagnostic | OV 📱 | – | – | `app/(protected)/(admin)/diagnostic.tsx` | | Reste sur le téléphone |

## 3. Données qui n'existent que sur le téléphone

- Contenu des versions de questionnaire (sections, questions, règles) ; seul le couple (id, version) est copié.
- Résultats CLMRS : `detection_result`, `critical_case`, `remediation_case` (seulement dans `outbox_ingest`, sans table miroir).
- Ménages et membres en tant qu'entités (ils vivent dans la réponse ménage).
- File d'envoi (outbox) et diagnostics.

## 4. Anciens noms AFREXIA

| Où | Texte | Décision |
|---|---|---|
| `apps/mobile/src/services/secureStore.ts:5-6` | clés `afrexia_auth_session_v1`, `afrexia_onboarding_completed_v1` | Identifiants techniques : **conservés** (les changer déconnecterait les téléphones) |
| `apps/mobile/docs/DESIGN_REFONTE.md:8` | `afrexiaTheme` (historique) | Document interne, non affiché |
| Portail web | — | Affiche uniquement « SCPB Survey » |

## 5. Écarts à décider (hors du web)

1. **P0** Fermer la lecture directe ouverte par la migration 019 (planteurs, réponses, pièces jointes) et adapter le pull mobile.
2. **P0** Remplacer `'unknown-child'` (`apps/mobile/src/clmrs/submission/submitWithClmrs.ts:184`) : ne jamais inventer d'identifiant d'enfant.
3. **P1** Envoyer le contenu des versions au serveur (table `questionnaire_versions_remote.definition`).
4. **P1** Ajouter `submitted_at` (date de finalisation sur le téléphone).
5. **P1** Tables serveur pour les signalements et la remédiation.
6. Appliquer la migration 020 en production **après accord explicite**.

import type { AppDatabase } from './db';
// Not imported from ./db: db.ts imports this module at runtime.
import { runTransaction } from './sqliteQueue';

/** Schema migrations only — never seed sample data here. */
export const SCHEMA_VERSION = 20;

export async function runMigrations(db: AppDatabase): Promise<void> {
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  if (version < 1) {
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sites (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          code TEXT NOT NULL,
          name TEXT NOT NULL,
          locality TEXT NOT NULL,
          cooperative_id TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          UNIQUE(account_id, code)
        );

        CREATE TABLE IF NOT EXISTS secteurs (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          site_id TEXT NOT NULL,
          code TEXT NOT NULL,
          name TEXT NOT NULL,
          responsable_agent_id TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          boundary_geojson TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          UNIQUE(account_id, site_id, code),
          FOREIGN KEY (site_id) REFERENCES sites(id)
        );

        CREATE TABLE IF NOT EXISTS villages (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          name TEXT NOT NULL,
          admin_region TEXT,
          admin_department TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS secteur_villages (
          secteur_id TEXT NOT NULL,
          village_id TEXT NOT NULL,
          PRIMARY KEY (secteur_id, village_id),
          FOREIGN KEY (secteur_id) REFERENCES secteurs(id),
          FOREIGN KEY (village_id) REFERENCES villages(id)
        );

        CREATE TABLE IF NOT EXISTS agent_affectations (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          secteur_id TEXT NOT NULL,
          started_at TEXT NOT NULL,
          ended_at TEXT,
          revision INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (secteur_id) REFERENCES secteurs(id)
        );

        CREATE TABLE IF NOT EXISTS affectation_historique (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          secteur_id TEXT NOT NULL,
          started_at TEXT NOT NULL,
          ended_at TEXT NOT NULL,
          reason TEXT
        );

        CREATE TABLE IF NOT EXISTS planteurs (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          code TEXT NOT NULL,
          nom TEXT NOT NULL,
          prenoms TEXT NOT NULL,
          telephone TEXT,
          village_id TEXT,
          secteur_id TEXT NOT NULL,
          site_id TEXT NOT NULL,
          cooperative_id TEXT,
          id_document_type TEXT,
          id_document_number TEXT,
          id_document_availability TEXT NOT NULL DEFAULT 'not_collected',
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          UNIQUE(account_id, code),
          FOREIGN KEY (site_id) REFERENCES sites(id),
          FOREIGN KEY (secteur_id) REFERENCES secteurs(id)
        );

        CREATE TABLE IF NOT EXISTS menages (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          site_id TEXT NOT NULL,
          label TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (site_id) REFERENCES sites(id)
        );

        CREATE TABLE IF NOT EXISTS planteur_menage (
          planteur_id TEXT NOT NULL,
          menage_id TEXT NOT NULL,
          relation TEXT,
          PRIMARY KEY (planteur_id, menage_id),
          FOREIGN KEY (planteur_id) REFERENCES planteurs(id),
          FOREIGN KEY (menage_id) REFERENCES menages(id)
        );

        CREATE TABLE IF NOT EXISTS parcelles (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          planteur_id TEXT NOT NULL,
          site_id TEXT NOT NULL,
          code TEXT NOT NULL,
          name TEXT NOT NULL,
          locality TEXT,
          culture_principale TEXT NOT NULL DEFAULT 'cacao',
          cultures_associees TEXT,
          annee_plantation INTEGER,
          superficie_declaree_ha REAL,
          superficie_mesuree_ha REAL,
          methode_mesure TEXT,
          mapping_status TEXT NOT NULL DEFAULT 'not_started',
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          UNIQUE(account_id, code),
          FOREIGN KEY (planteur_id) REFERENCES planteurs(id),
          FOREIGN KEY (site_id) REFERENCES sites(id)
        );

        CREATE TABLE IF NOT EXISTS formations (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          site_id TEXT NOT NULL,
          title TEXT NOT NULL,
          theme TEXT NOT NULL,
          objectives TEXT,
          lieu TEXT,
          formateur TEXT,
          status TEXT NOT NULL DEFAULT 'planned',
          starts_at TEXT,
          ends_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (site_id) REFERENCES sites(id)
        );

        CREATE TABLE IF NOT EXISTS seances (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          formation_id TEXT NOT NULL,
          starts_at TEXT NOT NULL,
          ends_at TEXT,
          lieu TEXT,
          status TEXT NOT NULL DEFAULT 'planned',
          comment TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (formation_id) REFERENCES formations(id)
        );

        CREATE TABLE IF NOT EXISTS participations (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          seance_id TEXT NOT NULL,
          planteur_id TEXT NOT NULL,
          attendance TEXT NOT NULL DEFAULT 'not_marked',
          marked_at TEXT,
          marked_by_agent_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          UNIQUE(seance_id, planteur_id),
          FOREIGN KEY (seance_id) REFERENCES seances(id),
          FOREIGN KEY (planteur_id) REFERENCES planteurs(id)
        );

        CREATE TABLE IF NOT EXISTS missions (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          site_id TEXT NOT NULL,
          secteur_id TEXT,
          agent_id TEXT NOT NULL,
          type TEXT NOT NULL,
          object_id TEXT,
          object_label TEXT,
          due_at TEXT,
          priority TEXT NOT NULL DEFAULT 'normale',
          status TEXT NOT NULL DEFAULT 'todo',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (site_id) REFERENCES sites(id)
        );

        CREATE TABLE IF NOT EXISTS attachments (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          relative_path TEXT NOT NULL,
          mime_type TEXT,
          byte_size INTEGER,
          caption TEXT,
          access_level TEXT NOT NULL DEFAULT 'standard',
          captured_at TEXT,
          added_at TEXT NOT NULL,
          author_id TEXT NOT NULL,
          transfer_status TEXT NOT NULL DEFAULT 'pending',
          revision INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS geometry_versions (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          parcelle_id TEXT NOT NULL,
          geojson TEXT NOT NULL,
          mode TEXT NOT NULL,
          area_ha REAL,
          point_count INTEGER,
          created_at TEXT NOT NULL,
          author_id TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (parcelle_id) REFERENCES parcelles(id)
        );

        CREATE TABLE IF NOT EXISTS sync_outbox (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          operation TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          depends_on TEXT,
          transfer_status TEXT NOT NULL DEFAULT 'pending',
          revision INTEGER NOT NULL DEFAULT 1,
          idempotency_key TEXT NOT NULL UNIQUE,
          last_error TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          attempt_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_sites_account ON sites(account_id);
        CREATE INDEX IF NOT EXISTS idx_planteurs_site ON planteurs(site_id, account_id);
        CREATE INDEX IF NOT EXISTS idx_outbox_pending ON sync_outbox(account_id, transfer_status);
        CREATE INDEX IF NOT EXISTS idx_missions_agent ON missions(agent_id, status);
      `);
      await tx.execAsync(`PRAGMA user_version = 1`);
    });
    version = 1;
  }

  if (version < 2) {
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS survey_responses (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          site_id TEXT,
          template_key TEXT NOT NULL,
          template_version TEXT NOT NULL,
          target_type TEXT,
          target_id TEXT,
          business_status TEXT NOT NULL DEFAULT 'draft',
          transfer_status TEXT NOT NULL DEFAULT 'pending',
          current_step INTEGER NOT NULL DEFAULT 1,
          payload_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_survey_account ON survey_responses(account_id, business_status);
      `);
      await tx.execAsync(`PRAGMA user_version = 2`);
    });
    version = 2;
  }

  if (version < 3) {
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS questionnaires (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT,
          usage TEXT NOT NULL DEFAULT 'questionnaire',
          category TEXT NOT NULL DEFAULT 'autre',
          subject_type TEXT NOT NULL DEFAULT 'planteur',
          instructions TEXT,
          confidentiality TEXT NOT NULL DEFAULT 'standard',
          status TEXT NOT NULL DEFAULT 'draft',
          published_version INTEGER,
          draft_version_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS questionnaire_versions (
          id TEXT PRIMARY KEY NOT NULL,
          questionnaire_id TEXT NOT NULL,
          account_id TEXT NOT NULL,
          version_number INTEGER NOT NULL,
          state TEXT NOT NULL DEFAULT 'draft',
          definition_json TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (questionnaire_id) REFERENCES questionnaires(id)
        );

        CREATE TABLE IF NOT EXISTS questionnaire_sections (
          id TEXT PRIMARY KEY NOT NULL,
          version_id TEXT NOT NULL,
          title TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          visibility_rules_json TEXT,
          FOREIGN KEY (version_id) REFERENCES questionnaire_versions(id)
        );

        CREATE TABLE IF NOT EXISTS questionnaire_questions (
          id TEXT PRIMARY KEY NOT NULL,
          version_id TEXT NOT NULL,
          section_id TEXT NOT NULL,
          stable_key TEXT NOT NULL,
          type TEXT NOT NULL,
          label TEXT NOT NULL,
          help_text TEXT,
          required INTEGER NOT NULL DEFAULT 0,
          config_json TEXT,
          validation_json TEXT,
          visibility_rules_json TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY (version_id) REFERENCES questionnaire_versions(id),
          FOREIGN KEY (section_id) REFERENCES questionnaire_sections(id)
        );

        CREATE TABLE IF NOT EXISTS questionnaire_options (
          id TEXT PRIMARY KEY NOT NULL,
          question_id TEXT NOT NULL,
          stable_key TEXT NOT NULL,
          label TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_other INTEGER NOT NULL DEFAULT 0,
          is_exclusive INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY (question_id) REFERENCES questionnaire_questions(id)
        );

        CREATE TABLE IF NOT EXISTS questionnaire_assignments (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          questionnaire_id TEXT NOT NULL,
          version_number INTEGER NOT NULL,
          site_id TEXT NOT NULL,
          secteur_id TEXT,
          campaign TEXT,
          starts_at TEXT NOT NULL,
          ends_at TEXT,
          frequency_rule TEXT NOT NULL DEFAULT 'multiple_visits',
          agent_scope TEXT NOT NULL DEFAULT 'all_site',
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (questionnaire_id) REFERENCES questionnaires(id)
        );

        CREATE TABLE IF NOT EXISTS questionnaire_audit (
          id TEXT PRIMARY KEY NOT NULL,
          questionnaire_id TEXT NOT NULL,
          actor_id TEXT,
          action TEXT NOT NULL,
          detail_json TEXT,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_q_account ON questionnaires(account_id, status);
        CREATE INDEX IF NOT EXISTS idx_qv_qid ON questionnaire_versions(questionnaire_id);
        CREATE INDEX IF NOT EXISTS idx_qq_vid ON questionnaire_questions(version_id);
        CREATE INDEX IF NOT EXISTS idx_qa_site ON questionnaire_assignments(site_id, status);
      `);
      await tx.execAsync(`PRAGMA user_version = 3`);
    });
    version = 3;
  }

  if (version < 4) {
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS sync_conflicts (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          local_revision INTEGER NOT NULL DEFAULT 0,
          remote_revision INTEGER NOT NULL DEFAULT 0,
          detail TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sync_conflicts_open
          ON sync_conflicts(account_id, status);
      `);
      await tx.execAsync(`PRAGMA user_version = 4`);
    });
    version = 4;
  }

  if (version < 5) {
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS rule_packs (
          id TEXT PRIMARY KEY NOT NULL,
          country TEXT NOT NULL,
          rule_version TEXT NOT NULL,
          fact_schema_version TEXT NOT NULL,
          schema_version TEXT NOT NULL,
          status TEXT NOT NULL,
          effective_from TEXT NOT NULL,
          effective_to TEXT,
          content_hash TEXT NOT NULL,
          source_references_json TEXT NOT NULL,
          parameters_json TEXT NOT NULL,
          approved_by TEXT,
          approved_at TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS fact_mappings (
          id TEXT PRIMARY KEY NOT NULL,
          survey_template TEXT NOT NULL,
          survey_version TEXT NOT NULL,
          fact_schema_version TEXT NOT NULL,
          fields_json TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PUBLISHED',
          created_at TEXT NOT NULL,
          UNIQUE(survey_template, survey_version)
        );

        CREATE TABLE IF NOT EXISTS detection_runs (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          survey_response_id TEXT NOT NULL,
          enfant_id TEXT NOT NULL,
          household_id TEXT,
          rule_pack_id TEXT NOT NULL,
          engine_version TEXT NOT NULL,
          input_hash TEXT NOT NULL,
          evaluation_status TEXT NOT NULL,
          result_json TEXT NOT NULL,
          supersedes_run_id TEXT,
          created_at TEXT NOT NULL,
          UNIQUE(survey_response_id, enfant_id, rule_pack_id, input_hash)
        );

        CREATE TABLE IF NOT EXISTS detection_signals (
          id TEXT PRIMARY KEY NOT NULL,
          run_id TEXT NOT NULL,
          account_id TEXT NOT NULL,
          rule_code TEXT NOT NULL,
          message_key TEXT NOT NULL,
          parameters_json TEXT NOT NULL,
          severity TEXT NOT NULL,
          detection_status TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (run_id) REFERENCES detection_runs(id)
        );

        CREATE TABLE IF NOT EXISTS remediation_cases (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          survey_response_id TEXT NOT NULL,
          enfant_id TEXT,
          household_id TEXT,
          detection_run_id TEXT,
          primary_status TEXT NOT NULL,
          severity TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'A_VALIDER',
          protection_immediate INTEGER NOT NULL DEFAULT 0,
          supervisor_ack_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS remediation_case_events (
          id TEXT PRIMARY KEY NOT NULL,
          case_id TEXT NOT NULL,
          account_id TEXT NOT NULL,
          from_status TEXT,
          to_status TEXT NOT NULL,
          reason TEXT,
          actor_id TEXT,
          actor_role TEXT,
          metadata_json TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (case_id) REFERENCES remediation_cases(id)
        );

        CREATE INDEX IF NOT EXISTS idx_detection_runs_response
          ON detection_runs(survey_response_id, account_id);
        CREATE INDEX IF NOT EXISTS idx_detection_signals_run
          ON detection_signals(run_id);
        CREATE INDEX IF NOT EXISTS idx_remediation_cases_account
          ON remediation_cases(account_id, status);
        CREATE INDEX IF NOT EXISTS idx_remediation_events_case
          ON remediation_case_events(case_id, created_at);
      `);
      await tx.execAsync(`PRAGMA user_version = 5`);
    });
  }

  if (version < 6) {
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS survey_consents (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          planteur_id TEXT NOT NULL,
          questionnaire_id TEXT NOT NULL,
          version_number TEXT NOT NULL,
          definition_id TEXT NOT NULL,
          consent_version TEXT NOT NULL,
          language TEXT NOT NULL,
          status TEXT NOT NULL,
          presented_confirmed INTEGER NOT NULL DEFAULT 0,
          agent_id TEXT NOT NULL,
          agent_name_snapshot TEXT NOT NULL,
          decided_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          transfer_status TEXT NOT NULL DEFAULT 'pending',
          revision INTEGER NOT NULL DEFAULT 1,
          UNIQUE(account_id, planteur_id, questionnaire_id, consent_version)
        );

        CREATE INDEX IF NOT EXISTS idx_survey_consents_planteur
          ON survey_consents(account_id, planteur_id, status);
      `);
      await tx.execAsync(`PRAGMA user_version = 6`);
    });
  }

  if (version < 7) {
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`ALTER TABLE survey_consents ADD COLUMN respondent_name TEXT`);
      await tx.execAsync(`ALTER TABLE survey_consents ADD COLUMN respondent_phone_status TEXT`);
      await tx.execAsync(`ALTER TABLE survey_consents ADD COLUMN respondent_phone TEXT`);
      await tx.execAsync(`ALTER TABLE survey_consents ADD COLUMN other_household_phone_status TEXT`);
      await tx.execAsync(`ALTER TABLE survey_consents ADD COLUMN other_household_phone TEXT`);
      await tx.execAsync(`PRAGMA user_version = 7`);
    });
  }

  if (version < 8) {
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS sync_pull_failures (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          table_name TEXT NOT NULL,
          row_id TEXT NOT NULL,
          row_json TEXT NOT NULL,
          last_error TEXT,
          attempt_count INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_pull_failures_table
          ON sync_pull_failures(account_id, table_name);
        CREATE INDEX IF NOT EXISTS idx_outbox_entity
          ON sync_outbox(entity_type, entity_id, transfer_status);
      `);
      // Remote snapshot so "keep server version" can actually apply it.
      await tx.execAsync(`ALTER TABLE sync_conflicts ADD COLUMN table_name TEXT`);
      await tx.execAsync(`ALTER TABLE sync_conflicts ADD COLUMN remote_row_json TEXT`);
      await tx.execAsync(`PRAGMA user_version = 8`);
    });
  }

  if (version < 9) {
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS campaigns (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          cooperative_id TEXT,
          name TEXT NOT NULL,
          starts_on TEXT NOT NULL,
          ends_on TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_campaigns_dates ON campaigns(status, starts_on, ends_on);
      `);
      // Campaign the response was started in (null before campaigns existed: matched by date).
      await tx.execAsync(`ALTER TABLE survey_responses ADD COLUMN campaign_id TEXT`);
      await tx.execAsync(`PRAGMA user_version = 9`);
    });
  }

  if (version < 10) {
    // Built-in questionnaires used one id per agent (`enquete-menage:<account>`); they now
    // share one id on every phone so the agents of a site see each other's responses.
    const builtIns = ['enquete-menage', 'protection-enfant-education', 'enquete-annuelle-exploitation'];
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`PRAGMA defer_foreign_keys = ON`);
      for (const stable of builtIns) {
        const old = `${stable}:%`;
        await tx.runAsync(`UPDATE OR IGNORE questionnaires SET id = ? WHERE id LIKE ?`, [stable, old]);
        await tx.runAsync(
          `UPDATE OR IGNORE questionnaire_versions
           SET questionnaire_id = ?, id = ? || ':v' || version_number
           WHERE questionnaire_id LIKE ?`,
          [stable, stable, old]
        );
        await tx.runAsync(
          `UPDATE OR IGNORE questionnaire_assignments
           SET questionnaire_id = ?, id = ? || ':' || site_id
           WHERE questionnaire_id LIKE ?`,
          [stable, stable, old]
        );
        // Copies left by another account on the same phone duplicate the shared rows.
        await tx.runAsync(`DELETE FROM questionnaire_assignments WHERE questionnaire_id LIKE ?`, [old]);
        await tx.runAsync(`DELETE FROM questionnaire_versions WHERE questionnaire_id LIKE ?`, [old]);
        await tx.runAsync(`DELETE FROM questionnaires WHERE id LIKE ?`, [old]);
        await tx.runAsync(`UPDATE survey_responses SET template_key = ? WHERE template_key LIKE ?`, [stable, old]);
        await tx.runAsync(
          `UPDATE OR IGNORE survey_consents SET questionnaire_id = ? WHERE questionnaire_id LIKE ?`,
          [stable, old]
        );
      }
      await tx.execAsync(`PRAGMA user_version = 10`);
    });
  }

  if (version < 11) {
    // Parcel mapping: geometry versions carry their plot's site (site sharing) and review state.
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`ALTER TABLE geometry_versions ADD COLUMN site_id TEXT`);
      await tx.execAsync(`ALTER TABLE geometry_versions ADD COLUMN accuracy_m REAL`);
      await tx.execAsync(`ALTER TABLE geometry_versions ADD COLUMN flags_json TEXT`);
      // not_submitted (stored, rules not met) / pending_validation / validated
      await tx.execAsync(
        `ALTER TABLE geometry_versions ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pending_validation'`
      );
      await tx.execAsync(`ALTER TABLE geometry_versions ADD COLUMN validated_by TEXT`);
      await tx.execAsync(`ALTER TABLE geometry_versions ADD COLUMN validated_at TEXT`);
      await tx.execAsync(`ALTER TABLE geometry_versions ADD COLUMN updated_at TEXT`);
      await tx.execAsync(`
        UPDATE geometry_versions
        SET site_id = (SELECT p.site_id FROM parcelles p WHERE p.id = geometry_versions.parcelle_id),
            updated_at = COALESCE(updated_at, created_at)
        WHERE site_id IS NULL;
        CREATE INDEX IF NOT EXISTS idx_geometry_versions_parcelle
          ON geometry_versions(parcelle_id, created_at);
      `);
      await tx.execAsync(`PRAGMA user_version = 11`);
    });
  }

  if (version < 12) {
    // Field mapping like GPS Waypoints: capture drafts (survive a crash or a closed app), the
    // cooperative's mapping settings, and points of interest / tracks shared with the site.
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS mapping_drafts (
          parcelle_id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          mode TEXT NOT NULL,
          draft_json TEXT NOT NULL,
          started_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS mapping_settings (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          cooperative_id TEXT,
          payload_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS map_features (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          site_id TEXT,
          planteur_id TEXT,
          parcelle_id TEXT,
          feature_type TEXT NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          geojson TEXT NOT NULL,
          accuracy_m REAL,
          altitude_m REAL,
          captured_at TEXT,
          author_id TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_map_features_site ON map_features(site_id, status);
        CREATE INDEX IF NOT EXISTS idx_map_features_planteur ON map_features(planteur_id, status);
      `);
      await tx.execAsync(`PRAGMA user_version = 12`);
    });
  }

  if (version < 13) {
    // Cooperatives inside a site, added by the admin; each planter belongs to one of them.
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS site_cooperatives (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL,
          site_id TEXT NOT NULL,
          code TEXT NOT NULL DEFAULT '',
          name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_site_cooperatives_site ON site_cooperatives(site_id, status);
      `);
      const cols = await tx.getAllAsync<{ name: string }>(`PRAGMA table_info(planteurs)`);
      if (!cols.some((c) => c.name === 'site_cooperative_id')) {
        await tx.execAsync(`ALTER TABLE planteurs ADD COLUMN site_cooperative_id TEXT`);
      }
      await tx.execAsync(`
        CREATE INDEX IF NOT EXISTS idx_planteurs_site_coop ON planteurs(site_id, site_cooperative_id);
        PRAGMA user_version = 13;
      `);
    });
  }

  if (version < 14) {
    // Position of the plantation, taken in one tap on the spot (JSON: lat, lng, accuracy, time).
    await runTransaction(db, async (tx) => {
      const cols = await tx.getAllAsync<{ name: string }>(`PRAGMA table_info(parcelles)`);
      if (!cols.some((c) => c.name === 'position_json')) {
        await tx.execAsync(`ALTER TABLE parcelles ADD COLUMN position_json TEXT`);
      }
      await tx.execAsync(`PRAGMA user_version = 14`);
    });
  }

  if (version < 15) {
    // Age and education level of the planter, asked when registering them (not again in the household survey).
    await runTransaction(db, async (tx) => {
      const cols = await tx.getAllAsync<{ name: string }>(`PRAGMA table_info(planteurs)`);
      if (!cols.some((c) => c.name === 'age')) {
        await tx.execAsync(`ALTER TABLE planteurs ADD COLUMN age INTEGER`);
      }
      if (!cols.some((c) => c.name === 'niveau_scolarite')) {
        await tx.execAsync(`ALTER TABLE planteurs ADD COLUMN niveau_scolarite TEXT`);
      }
      await tx.execAsync(`PRAGMA user_version = 15`);
    });
  }

  if (version < 16) {
    // Year of birth and village (typed) of the planter, asked when registering them.
    await runTransaction(db, async (tx) => {
      const cols = await tx.getAllAsync<{ name: string }>(`PRAGMA table_info(planteurs)`);
      if (!cols.some((c) => c.name === 'annee_naissance')) {
        await tx.execAsync(`ALTER TABLE planteurs ADD COLUMN annee_naissance INTEGER`);
      }
      if (!cols.some((c) => c.name === 'village_nom')) {
        await tx.execAsync(`ALTER TABLE planteurs ADD COLUMN village_nom TEXT`);
      }
      await tx.execAsync(`PRAGMA user_version = 16`);
    });
  }

  if (version < 17) {
    // Each training belongs to one cooperative of the site (its sessions and attendance follow it).
    await runTransaction(db, async (tx) => {
      const cols = await tx.getAllAsync<{ name: string }>(`PRAGMA table_info(formations)`);
      if (!cols.some((c) => c.name === 'site_cooperative_id')) {
        await tx.execAsync(`ALTER TABLE formations ADD COLUMN site_cooperative_id TEXT`);
      }
      await tx.execAsync(`CREATE INDEX IF NOT EXISTS idx_formations_site_coop ON formations(site_id, site_cooperative_id)`);
      await tx.execAsync(`PRAGMA user_version = 17`);
    });
  }

  if (version < 18) {
    // Agents now read every site of the cooperative (and act only on their own): pull every table
    // again from the start once, to receive the rows of the other sites.
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`DELETE FROM meta WHERE key LIKE 'sync_cursor:%'`);
      await tx.execAsync(`PRAGMA user_version = 18`);
    });
  }

  if (version < 19) {
    // Sex of the planter (M / F), from the planter lists imported by the administrator.
    await runTransaction(db, async (tx) => {
      const cols = await tx.getAllAsync<{ name: string }>(`PRAGMA table_info(planteurs)`);
      if (!cols.some((c) => c.name === 'sexe')) {
        await tx.execAsync(`ALTER TABLE planteurs ADD COLUMN sexe TEXT`);
      }
      await tx.execAsync(`PRAGMA user_version = 19`);
    });
  }

  if (version < 20) {
    // Child protection (CM-PE): provisional result per child, encrypted like the rest of the
    // database, never read by the agent's screens; and the retry jobs when the engine fails.
    await runTransaction(db, async (tx) => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS child_protection_evaluations (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          site_id TEXT,
          response_id TEXT NOT NULL,
          response_revision INTEGER NOT NULL,
          member_row_id TEXT NOT NULL,
          rule_set_version TEXT NOT NULL,
          engine_version TEXT NOT NULL,
          input_hash TEXT NOT NULL,
          resultat_travail TEXT NOT NULL,
          priorite_protection TEXT NOT NULL,
          completude TEXT NOT NULL,
          evaluation_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(account_id, site_id, response_id, response_revision, member_row_id, rule_set_version)
        );
        CREATE INDEX IF NOT EXISTS idx_cpe_response ON child_protection_evaluations(response_id);
        CREATE TABLE IF NOT EXISTS child_protection_retry (
          response_id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          revision INTEGER NOT NULL,
          last_error TEXT,
          attempts INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        PRAGMA user_version = 20;
      `);
    });
  }
}

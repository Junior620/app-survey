import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AccessDeniedError, type PortalDataSource } from './dataSource';
import type { CampaignRef, DashboardData, ResponseFilters, ResponseRow, Scope, Session, SiteRef } from '../domain/types';
import { hasPortalAccess, PORTAL_REFUSED_MESSAGE, portalProfileOf } from '../domain/types';
import type { DeviceRow } from '../domain/devices';
import { parseParcelMap } from '../domain/parcels';
import type { PlanterProgress } from '../domain/planters';
import { parseMappingQualityReport, siteInputError, type AdminSite, type SiteDetail, type TrainingData } from '../domain/field';
import { newUserInputError, passwordError, resolveLoginEmail, userInputError, type ActivityLine, type AdminUser, type CooperativeReport, type UserInput } from '../domain/admin';

/**
 * Supabase source: only the anon key (public) and the user's own session.
 * Every read goes through the web_* functions of migration 020, which apply the
 * cooperative, the sites and the role, and mask sensitive answers on the server.
 * The session lives in sessionStorage: closing the tab signs out.
 */
const LOT_2 = ['web_admin_sites', 'web_site_', 'web_sector_', 'web_mapping_settings', 'web_trainings', 'web_formation_'];
const LOT_1 = ['web_users', 'web_user_', 'web_campaign_', 'web_activity', 'web_report'];

/** Migration that brings a server function, for a readable message when it is missing. */
function migrationOf(name: string): string {
  if (name === 'mapping_quality_report') return '015';
  if (name === 'agent_assignment_save') return '025';
  if (name === 'web_parcel_map') return '027';
  if (name === 'web_field_scope' || name === 'web_planters') return '028';
  if (name.startsWith('web_protection')) return '024';
  if (name.startsWith('web_device')) return '023';
  if (LOT_2.some((p) => name.startsWith(p))) return '022';
  if (LOT_1.some((p) => name.startsWith(p))) return '021';
  return '020';
}

export function createSupabaseSource(url: string, anonKey: string): PortalDataSource {
  const client: SupabaseClient = createClient(url, anonKey, {
    auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true },
  });

  async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await client.rpc(name, args);
    if (error) {
      if (error.code === '42501' || /web_forbidden/.test(error.message)) throw new AccessDeniedError();
      if (error.code === 'PGRST202') {
        throw new Error(`Le serveur n'a pas encore cette fonction du portail (migration ${migrationOf(name)} non appliquée).`);
      }
      // Readable refusals of the server rules (« web_invalid: Indiquez un nom. »).
      const invalid = /web_invalid:\s*(.+)$/.exec(error.message);
      throw new Error(invalid ? invalid[1] : error.message);
    }
    return data as T;
  }

  const filterArgs = (scope: Scope, filters: ResponseFilters) => ({
    p_site: scope.siteId,
    p_campaign: scope.campaignId,
    p_status: filters.status,
    p_questionnaire: filters.questionnaire,
    p_older_than_days: filters.olderThanDays,
  });

  async function session(): Promise<Session | null> {
    const { data } = await client.auth.getSession();
    if (!data.session) return null;
    let s: { userId: string; fullName: string; role: Session['role']; profile: string } | null;
    try {
      s = await rpc('web_session');
    } catch (error) {
      if (!(error instanceof AccessDeniedError)) throw error;
      // Not an administrator: child-protection staff (024), Durabilité et traçabilité included.
      const me = await rpc<{ role: Session['role']; fullName: string } | null>('web_protection_me').catch(() => null);
      if (!me) {
        // A role without portal access must not keep a signed-in session in this tab.
        await client.auth.signOut();
        throw new AccessDeniedError(PORTAL_REFUSED_MESSAGE);
      }
      s = { userId: data.session.user.id, fullName: me.fullName, role: me.role, profile: '' };
    }
    if (!s) return null;
    const profile = portalProfileOf(s.role);
    if (!profile || !hasPortalAccess(s.role)) {
      await client.auth.signOut();
      throw new AccessDeniedError(PORTAL_REFUSED_MESSAGE);
    }
    return { userId: s.userId, fullName: s.fullName, role: s.role, profile };
  }

  /** The admin-users server function (creates confirmed accounts, sets passwords). */
  async function adminUsers(body: Record<string, unknown>): Promise<{ userId?: string }> {
    const { data, error } = await client.functions.invoke<{ userId?: string; error?: string }>('admin-users', { body });
    if (!error) return data ?? {};
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      if (response.status === 404) throw new Error('La fonction serveur « admin-users » n’est pas encore installée.');
      const parsed = (await response.json().catch(() => null)) as { error?: string } | null;
      if (parsed?.error) throw new Error(parsed.error);
    }
    throw new Error(error.message || 'Serveur injoignable.');
  }

  const saveArgs = (id: string, input: UserInput) => ({
    p_id: id,
    p_full_name: input.fullName.trim(),
    p_role: input.role,
    p_region: input.region.trim() || null,
    p_sites: input.siteIds,
  });

  const source: PortalDataSource = {
    kind: 'supabase',
    currentSession: session,
    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error('Identifiants refusés.');
      const s = await session();
      if (!s) throw new AccessDeniedError(PORTAL_REFUSED_MESSAGE);
      return s;
    },
    async signOut() {
      await client.auth.signOut();
    },
    listSites: () => rpc<SiteRef[]>('web_sites'),
    listCampaigns: () => rpc<CampaignRef[]>('web_campaigns'),
    dashboard: (scope) => rpc<DashboardData>('web_dashboard', { p_site: scope.siteId, p_campaign: scope.campaignId }),
    responses: (scope, filters, page, pageSize) =>
      rpc('web_responses', { ...filterArgs(scope, filters), p_limit: pageSize, p_offset: page * pageSize }),
    responseDetail: (id) => rpc('web_response_detail', { p_id: id }),
    exportResponses: (scope, filters) => rpc<ResponseRow[]>('web_export_responses', filterArgs(scope, filters)),
    targetCandidates: (campaignId, siteId) => rpc('web_target_candidates', { p_campaign: campaignId, p_site: siteId }),
    listUsers: () => rpc<AdminUser[]>('web_users'),
    async createUser(input) {
      const problem = newUserInputError(input);
      if (problem) throw new Error(problem);
      const login = resolveLoginEmail(input.login);
      if (!login.ok) throw new Error(login.message);
      const created = await adminUsers({ action: 'create', email: login.email, password: input.password, fullName: input.fullName.trim(), role: input.role });
      if (!created.userId) throw new Error('Création du compte impossible.');
      return rpc<AdminUser>('web_user_save', saveArgs(created.userId, input));
    },
    async saveUser(id, input) {
      const problem = userInputError(input);
      if (problem) throw new Error(problem);
      return rpc<AdminUser>('web_user_save', saveArgs(id, input));
    },
    async setUserPassword(id, password) {
      const problem = passwordError(password);
      if (problem) throw new Error(problem);
      await adminUsers({ action: 'set_password', userId: id, password });
    },
    async saveAssignment(userId, input) {
      await rpc('agent_assignment_save', {
        p_profile: userId,
        p_secteur: input?.secteurId ?? null,
        p_chef: input?.isChef ?? false,
        p_site_coops: input && !input.isChef ? input.siteCooperativeIds : [],
      });
    },
    createCampaign: (input) => rpc<CampaignRef>('web_campaign_create', { p_name: input.name.trim(), p_starts: input.startsOn, p_ends: input.endsOn }),
    closeCampaign: (id) => rpc<CampaignRef>('web_campaign_close', { p_id: id }),
    activity: (accountId, limit) => rpc<ActivityLine[]>('web_activity', { p_account: accountId, p_limit: limit }),
    report: () => rpc<CooperativeReport>('web_report'),

    adminSites: () => rpc<AdminSite[]>('web_admin_sites'),
    async saveSite(id, input) {
      const problem = siteInputError(input);
      if (problem) throw new Error(problem);
      await rpc('web_site_save', { p_id: id, p_code: input.code.trim(), p_name: input.name.trim(), p_locality: input.locality.trim() });
    },
    async archiveSite(id) {
      await rpc('web_site_archive', { p_id: id });
    },
    siteDetail: (siteId) => rpc<SiteDetail>('web_site_detail', { p_site: siteId }),
    async saveSiteCooperative(id, siteId, input) {
      await rpc('web_site_coop_save', { p_id: id, p_site: siteId, p_code: input.code, p_name: input.name });
    },
    async archiveSiteCooperative(id) {
      await rpc('web_site_coop_archive', { p_id: id });
    },
    async saveSector(id, siteId, input) {
      await rpc('web_sector_save', { p_id: id, p_site: siteId, p_code: input.code, p_name: input.name });
    },
    async archiveSector(id) {
      await rpc('web_sector_archive', { p_id: id });
    },
    mappingSettings: () => rpc<Record<string, unknown>>('web_mapping_settings'),
    async saveMappingSettings(settings) {
      await rpc('web_mapping_settings_save', { p_settings: settings });
    },
    mappingQualityReport: async () => parseMappingQualityReport(await rpc('mapping_quality_report')),
    fieldScope: () => rpc<{ sites: SiteRef[]; campaigns: CampaignRef[] }>('web_field_scope'),
    planters: (scope) => rpc<PlanterProgress[]>('web_planters', { p_site: scope.siteId, p_campaign: scope.campaignId }),
    parcelMap: async (siteId, outlines) => parseParcelMap(await rpc('web_parcel_map', { p_site: siteId, p_outlines: outlines })),
    trainings: (siteId) => rpc<TrainingData>('web_trainings', { p_site: siteId }),
    async createTraining(siteId, theme, siteCooperativeId) {
      await rpc('web_formation_create', { p_site: siteId, p_theme: theme, p_site_coop: siteCooperativeId });
    },
    async cancelTraining(id) {
      await rpc('web_formation_cancel', { p_id: id });
    },
    devices: () => rpc<DeviceRow[]>('web_devices'),
    protectionQueue: (f) => rpc('web_protection_queue', { p_site: f.siteId, p_priority: f.priority, p_status: f.status, p_completude: f.completude }),
    protectionCounters: (siteId) => rpc('web_protection_counters', { p_site: siteId }),
    protectionCase: (id) => rpc('web_protection_case', { p_id: id }),
    protectionQualify: (id, status, reason) => rpc('web_protection_qualify', { p_id: id, p_status: status, p_reason: reason }),
    protectionAssign: (id, assigneeId, dueOn) => rpc('web_protection_assign', { p_id: id, p_assignee: assigneeId, p_due: dueOn }),
    protectionAddFollowup: (id, i) => rpc('web_protection_followup_add', { p_id: id, p_kind: i.kind, p_planned: i.plannedOn, p_done: i.doneOn, p_note: i.note }),
    protectionStaff: () => rpc('web_protection_staff'),
    protectionIdentities: () => rpc('web_protection_identities'),
    async protectionResolveIdentity(id, note) {
      await rpc('web_protection_identity_resolve', { p_id: id, p_note: note });
    },
    async forgetDevice(installationId) {
      await rpc('web_device_forget', { p_installation_id: installationId });
    },
  };
  return source;
}

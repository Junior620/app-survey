import type {
  CampaignRef,
  DashboardData,
  ResponseDetail,
  ResponseFilters,
  ResponsePage,
  ResponseRow,
  Scope,
  Session,
  SiteRef,
  TargetCandidate,
} from '../domain/types';
import type { ActivityLine, AdminUser, AssignmentInput, CooperativeReport, NewUserInput, UserInput } from '../domain/admin';
import type { AdminSite, MappingQualityReport, SiteDetail, TrainingData } from '../domain/field';
import type { DeviceRow } from '../domain/devices';
import type { MappedParcel } from '../domain/parcels';
import type { PlanterProgress } from '../domain/planters';
import type {
  BoardQuery,
  CaseAction,
  IdentityCheck,
  ProtectionBoard,
  ProtectionCaseDetail,
  ProtectionService,
  ServiceInput,
  ShareTable,
  StaffMember,
  ZoneOption,
} from '../domain/protection';

/**
 * What the screens need. Two implementations:
 * - supabaseSource: the RPC functions of migration 020 (rights and masking applied by the server);
 * - demoSource: fictional data in memory (VITE_DEMO=1 in development only).
 */
export interface PortalDataSource {
  readonly kind: 'supabase' | 'demo';
  currentSession(): Promise<Session | null>;
  signIn(email: string, password: string): Promise<Session>;
  signOut(): Promise<void>;
  listSites(): Promise<SiteRef[]>;
  listCampaigns(): Promise<CampaignRef[]>;
  dashboard(scope: Scope): Promise<DashboardData>;
  /** page starts at 0. */
  responses(scope: Scope, filters: ResponseFilters, page: number, pageSize: number): Promise<ResponsePage>;
  responseDetail(id: string): Promise<ResponseDetail>;
  exportResponses(scope: Scope, filters: ResponseFilters): Promise<ResponseRow[]>;
  /** Every active planter of the site (the target flag of the campaign is no longer shown). */
  targetCandidates(campaignId: string, siteId: string): Promise<TargetCandidate[]>;

  // Administration (migration 021 + the admin-users server function). Administrator only.
  listUsers(): Promise<AdminUser[]>;
  createUser(input: NewUserInput): Promise<AdminUser>;
  saveUser(id: string, input: UserInput): Promise<AdminUser>;
  setUserPassword(id: string, password: string): Promise<void>;
  /** Field agent's sector, chef flag and cooperatives (migration 025); null removes it. */
  saveAssignment(userId: string, input: AssignmentInput | null): Promise<void>;
  createCampaign(input: { name: string; startsOn: string; endsOn: string }): Promise<CampaignRef>;
  closeCampaign(id: string): Promise<CampaignRef>;
  activity(accountId: string | null, limit: number): Promise<ActivityLine[]>;
  report(): Promise<CooperativeReport>;

  // Administration, lot 2 (migration 022; GPS checks: migration 015). Administrator only.
  adminSites(): Promise<AdminSite[]>;
  saveSite(id: string | null, input: { code: string; name: string; locality: string }): Promise<void>;
  archiveSite(id: string): Promise<void>;
  siteDetail(siteId: string): Promise<SiteDetail>;
  saveSiteCooperative(id: string | null, siteId: string, input: { code: string; name: string }): Promise<void>;
  archiveSiteCooperative(id: string): Promise<void>;
  saveSector(id: string | null, siteId: string, input: { code: string; name: string }): Promise<void>;
  archiveSector(id: string): Promise<void>;
  /** Raw stored settings ({} when never saved): read them with resolveMappingSettings. */
  mappingSettings(): Promise<Record<string, unknown>>;
  saveMappingSettings(settings: Record<string, unknown>): Promise<void>;
  mappingQualityReport(): Promise<MappingQualityReport>;
  trainings(siteId: string): Promise<TrainingData>;
  createTraining(siteId: string, theme: string, siteCooperativeId: string | null): Promise<void>;
  cancelTraining(id: string): Promise<void>;

  // Planters and plots, read-only: ADMIN, RESPONSABLE_DURABILITE, UTILISATEUR (migrations 027, 028, 031).
  /** Sites and campaigns of the header, for a profile that may not call listSites/listCampaigns. */
  fieldScope(): Promise<{ sites: SiteRef[]; campaigns: CampaignRef[] }>;
  planters(scope: Scope): Promise<PlanterProgress[]>;
  /** Mapped plots, of one site or of all; `outlines` false leaves the contours out. */
  parcelMap(siteId: string | null, outlines: boolean): Promise<MappedParcel[]>;

  // Phones (migration 023, administrator only).
  devices(): Promise<DeviceRow[]>;
  forgetDevice(installationId: string): Promise<void>;

  // Child protection (migrations 024 and 029): ADMIN, RESPONSABLE_DURABILITE, REFERENT_PROTECTION.
  /** Figures, zones and one page of the list, from one server query with the same filters. */
  protectionBoard(query: BoardQuery): Promise<ProtectionBoard>;
  /** Figures by zone, small numbers already hidden by the server. */
  protectionShare(ref: string | null): Promise<ShareTable>;
  protectionZones(): Promise<ZoneOption[]>;
  protectionServices(): Promise<ProtectionService[]>;
  protectionSaveService(id: string | null, input: ServiceInput): Promise<ProtectionService[]>;
  protectionCase(id: string): Promise<ProtectionCaseDetail>;
  /** null: the case went to the specialised circuit and this account may no longer read it. */
  protectionSave(id: string, version: number, action: CaseAction): Promise<ProtectionCaseDetail | null>;
  protectionStaff(): Promise<StaffMember[]>;
  protectionIdentities(): Promise<IdentityCheck[]>;
  protectionResolveIdentity(id: string, note: string): Promise<void>;
}

export class AccessDeniedError extends Error {
  constructor(message = 'Accès refusé pour votre profil.') {
    super(message);
    this.name = 'AccessDeniedError';
  }
}

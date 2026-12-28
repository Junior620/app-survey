import { AccessDeniedError, type PortalDataSource } from '../data/dataSource';
import { buildDashboard, scopeResponses } from '../domain/indicators';
import { hasPortalAccess, PORTAL_REFUSED_MESSAGE, portalProfileOf, type ResponseFilters, type ResponseRow, type Scope, type Session, type SiteRef } from '../domain/types';
import { maskPayload } from '../security/masking';
import { mayAdminister, mayExport, mayProtect, mayReadField, mayReadPlanterName, mayReadProtection, mayReadSurveysAndAccounts, sensitiveKeyList } from '../security/sensitiveKeys';
import { createProtectionDemo } from './protectionDemo';
import { builtInSnapshots } from '../survey/versionRegistry';
import {
  campaignInputError,
  newUserInputError,
  passwordError,
  resolveLoginEmail,
  userInputError,
  type AdminUser,
  type UserAssignment,
  type UserInput,
} from '../domain/admin';
import {
  ACTIVITY,
  CAMPAIGNS,
  DEMO_NOW,
  DEVICES,
  PLANTER_SITE_COOP,
  PLANTERS,
  PROFILE_REGIONS,
  PROFILES,
  PARCELS,
  QUALITY_REPORT,
  RESPONSES,
  SECTORS,
  SITE_COOPS,
  SITE_LOCALITIES,
  SITES,
  TARGETS,
  TRAININGS,
  type FixtureProfile,
} from './fixtures';
import { parseMappingQualityReport, siteInputError, type AssignedAgent } from '../domain/field';
import { parseParcelMap } from '../domain/parcels';
import { buildPlanterRows } from '../domain/planters';

/**
 * Demonstration source: fictional data in memory, same rules as the server functions
 * (scope, masking, rights). Only reachable when VITE_DEMO=1 in development.
 * Sign-in: any fictional address of fixtures.ts, no password check.
 */
export function createDemoSource(): PortalDataSource {
  let me: FixtureProfile | null = null;
  const targets = TARGETS.map((t) => ({ ...t }));
  // Mutable copies: the administration pages change them (lost on reload, like the session).
  type DemoProfile = FixtureProfile & { region: string | null; createdAt: string };
  // Only here: the test database (seed built from PROFILES) creates its reader in its own test.
  const reader: FixtureProfile = { id: '00000000-0000-4000-8000-0000000000c1', email: 'utilisateur@demo.test', fullName: 'Utilisateur Démo', role: 'UTILISATEUR', cooperativeId: PROFILES[0]!.cooperativeId, sites: [] };
  const profiles: DemoProfile[] = [...PROFILES, reader].map((p) => ({ ...p, sites: [...p.sites], region: PROFILE_REGIONS[p.id] ?? null, createdAt: '2026-09-15T08:00:00Z' }));
  const campaigns = CAMPAIGNS.map((c) => ({ ...c }));
  const sites = SITES.map((x) => ({ ...x, locality: SITE_LOCALITIES[x.id] ?? '', status: 'active' as 'active' | 'archived' }));
  const devices = DEVICES.map((d) => ({ ...d }));
  const siteCoops = SITE_COOPS.map((c) => ({ ...c }));
  const sectors = SECTORS.map((x) => ({ ...x }));
  const trainings = TRAININGS.map((t) => ({ ...t, presentIds: [...t.presentIds] }));
  // Agents by sector and cooperatives (migration 025): the agent of site Nord works on sector 1, cooperative A.
  type DemoAssignment = { siteId: string; secteurId: string; isChef: boolean; coopIds: string[] };
  const assignments = new Map<string, DemoAssignment>();
  const agentNord = PROFILES.find((p) => p.email === 'agent.nord@demo.test');
  if (agentNord) assignments.set(agentNord.id, { siteId: 'site-nord', secteurId: 'sec-n-1', isChef: false, coopIds: ['sc-nord-a'] });
  const assignmentOf = (profileId: string): UserAssignment | null => {
    const a = assignments.get(profileId);
    if (!a) return null;
    const sector = sectors.find((x) => x.id === a.secteurId);
    return {
      siteId: a.siteId,
      siteName: sites.find((s) => s.id === a.siteId)?.name ?? null,
      secteurId: a.secteurId,
      secteurName: sector?.name ?? null,
      isChef: a.isChef,
      cooperatives: siteCoops
        .filter((c) => c.siteId === a.siteId && c.status === 'active' && (a.isChef || a.coopIds.includes(c.id)))
        .map((c) => ({ id: c.id, name: c.name }))
        .sort((x, y) => x.name.localeCompare(y.name, 'fr')),
    };
  };
  const agentsWhere = (match: (a: DemoAssignment) => boolean): AssignedAgent[] =>
    [...assignments.entries()]
      .filter(([, a]) => match(a))
      .map(([id, a]) => ({ id, fullName: profiles.find((p) => p.id === id)?.fullName ?? id, isChef: a.isChef }))
      .sort((x, y) => Number(y.isChef) - Number(x.isChef) || x.fullName.localeCompare(y.fullName, 'fr'));
  let mapping: Record<string, unknown> = {};
  let nextId = 100;
  const sensitive = new Map(sensitiveKeyList(builtInSnapshots()).map((e) => [e.key, e.category]));

  const session = (p: FixtureProfile): Session => ({
    userId: p.id,
    fullName: p.fullName,
    role: p.role as Session['role'],
    profile: portalProfileOf(p.role)!,
  });
  const signedIn = () => {
    if (!me) throw new AccessDeniedError('Session expirée : reconnectez-vous.');
    return me;
  };
  /** Same as web_profile() on the server: the administrator, and nobody else. */
  const require = () => {
    const p = signedIn();
    if (!mayAdminister(portalProfileOf(p.role)!)) throw new AccessDeniedError('Réservé aux administrateurs.');
    return p;
  };
  /** Surveys received and list of the accounts, read-only for « Utilisateur » (migration 031). */
  const requireReader = () => {
    const p = signedIn();
    if (!mayReadSurveysAndAccounts(portalProfileOf(p.role)!)) throw new AccessDeniedError('Réservé aux administrateurs.');
    return p;
  };
  const requireProtectionReader = () => {
    const p = signedIn();
    if (!mayReadProtection(portalProfileOf(p.role)!)) throw new AccessDeniedError('Réservé à l’équipe de protection de l’enfant.');
    return p;
  };
  const requireProtection = () => {
    const p = signedIn();
    if (!mayProtect(portalProfileOf(p.role)!)) throw new AccessDeniedError('Réservé à l’équipe de protection de l’enfant.');
    return p;
  };
  /** Planters and plots (migrations 027 and 028); a site must be one of the cooperative. */
  const requireField = (siteId: string | null) => {
    const p = signedIn();
    if (!mayReadField(portalProfileOf(p.role)!)) throw new AccessDeniedError();
    if (siteId && !sites.some((s) => s.id === siteId && s.cooperativeId === p.cooperativeId)) throw new AccessDeniedError('Site inconnu.');
    return p;
  };
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? null;
  const protection = createProtectionDemo(DEMO_NOW.toISOString(), (id) => profiles.find((p) => p.id === id)?.fullName ?? null, siteName);
  const profileOf = () => portalProfileOf(requireReader().role)!;
  const requireAdmin = () => {
    const p = require();
    if (p.role !== 'ADMIN') throw new AccessDeniedError('Réservé aux administrateurs.');
    return p;
  };
  /** A site of the admin's cooperative; refused when archived unless archivedOk. */
  const adminSite = (siteId: string, archivedOk = false) => {
    const admin = requireAdmin();
    const site = sites.find((x) => x.id === siteId && x.cooperativeId === admin.cooperativeId);
    if (!site) throw new AccessDeniedError('Site inconnu.');
    if (!archivedOk && site.status === 'archived') throw new Error('Ce site est archivé.');
    return site;
  };
  const sitePlanters = (siteId: string) => PLANTERS.filter((p) => p.siteId === siteId);
  const userOf = (p: DemoProfile): AdminUser => ({
    id: p.id,
    email: p.email,
    fullName: p.fullName,
    role: p.role,
    region: p.region,
    siteIds: [...p.sites].sort(),
    assignment: assignmentOf(p.id),
    createdAt: p.createdAt,
  });
  const applyUser = (p: (typeof profiles)[number], input: UserInput) => {
    const problem = userInputError(input);
    if (problem) throw new Error(problem);
    const admin = requireAdmin();
    if (p.id === admin.id && input.role !== 'ADMIN') throw new Error('Vous ne pouvez pas retirer votre propre rôle d’administrateur.');
    const coopSites = new Set(sites.filter((s) => s.cooperativeId === admin.cooperativeId).map((s) => s.id));
    if (input.siteIds.some((id) => !coopSites.has(id))) throw new Error('Site inconnu.');
    p.fullName = input.fullName.trim();
    p.role = input.role;
    p.region = input.region.trim() || null;
    p.sites = [...new Set(input.siteIds)];
    p.cooperativeId = admin.cooperativeId;
    // An account that stops being a field agent loses its sector (trigger of 025).
    if (p.role !== 'AGENT_TERRAIN') assignments.delete(p.id);
  };
  const visibleSites = (): SiteRef[] => {
    const p = requireReader();
    const scoped = p.role === 'AGENT_TERRAIN' || p.role === 'RESPONSABLE_SITE';
    return sites.filter((s) => s.status === 'active' && s.cooperativeId === p.cooperativeId && (!scoped || p.sites.includes(s.id))).map(({ id, code, name }) => ({ id, code, name }));
  };
  const allowedScope = (scope: Scope): Scope => {
    if (scope.siteId && !visibleSites().some((s) => s.id === scope.siteId)) throw new AccessDeniedError('Ce site ne fait pas partie de vos sites.');
    return scope;
  };
  const rows = (): ResponseRow[] => {
    const p = requireReader();
    return responseRows(p.cooperativeId, new Set(visibleSites().map((s) => s.id)), mayReadPlanterName(profileOf()));
  };
  const responseRows = (cooperativeId: string, siteIds: ReadonlySet<string>, showName: boolean): ResponseRow[] =>
    RESPONSES.filter((r) => r.cooperativeId === cooperativeId && siteIds.has(r.siteId)).map((r) => {
      const planter = PLANTERS.find((pl) => pl.id === r.targetId);
      return {
        id: r.id,
        siteId: r.siteId,
        siteName: sites.find((s) => s.id === r.siteId)?.name ?? '',
        campaignId: r.campaignId,
        templateKey: r.templateKey,
        templateVersion: r.templateVersion,
        status: r.status,
        targetId: r.targetId,
        planterCode: planter?.code ?? null,
        planterName: showName && planter ? `${planter.nom} ${planter.prenoms}` : null,
        agentName: profiles.find((x) => x.id === r.agentId)?.fullName ?? null,
        receivedAt: r.receivedAt,
      };
    });
  const activeSites = (cooperativeId: string): SiteRef[] =>
    sites.filter((s) => s.status === 'active' && s.cooperativeId === cooperativeId).map(({ id, code, name }) => ({ id, code, name }));
  const campaignRefs = (cooperativeId: string) =>
    campaigns.filter((c) => c.cooperativeId === cooperativeId).map(({ id, name, startsOn, endsOn, status }) => ({ id, name, startsOn, endsOn, status }));
  const targetsBySite = (campaignId: string | null) => {
    const map = new Map<string, string[]>();
    for (const t of targets) {
      if (t.campaignId !== campaignId || t.cooperativeId !== require().cooperativeId) continue;
      map.set(t.siteId, [...(map.get(t.siteId) ?? []), t.planteurId]);
    }
    return map;
  };
  const delay = <T,>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 60));

  return {
    kind: 'demo',
    async currentSession() {
      return me ? session(me) : null;
    },
    async signIn(email) {
      const found = profiles.find((p) => p.email === email.trim().toLowerCase());
      if (!found) throw new Error('Compte de démonstration inconnu.');
      if (!hasPortalAccess(found.role)) throw new AccessDeniedError(PORTAL_REFUSED_MESSAGE);
      me = found;
      return session(found);
    },
    async signOut() {
      me = null;
    },
    async listSites() {
      require();
      return delay(visibleSites());
    },
    async listCampaigns() {
      return delay(campaignRefs(require().cooperativeId));
    },
    async dashboard(scope) {
      require();
      allowedScope(scope);
      return delay(buildDashboard({ rows: rows(), sites: visibleSites(), scope, targetsBySite: targetsBySite(scope.campaignId), now: DEMO_NOW }));
    },
    async responses(scope, filters, page, pageSize) {
      allowedScope(scope);
      const all = scopeResponses(rows(), scope, filters, DEMO_NOW).sort((x, y) => y.receivedAt.localeCompare(x.receivedAt));
      return delay({ rows: all.slice(page * pageSize, page * pageSize + pageSize), total: all.length });
    },
    async responseDetail(id) {
      const row = rows().find((r) => r.id === id);
      if (!row) throw new AccessDeniedError('Réponse introuvable ou hors de vos droits.');
      const source = RESPONSES.find((r) => r.id === id)!;
      const masked = maskPayload({ payload: source.payload, templateKey: source.templateKey, profile: profileOf(), sensitiveKeys: sensitive });
      return delay({ row, payload: masked.payload, maskedCategories: masked.maskedCategories });
    },
    async exportResponses(scope: Scope, filters: ResponseFilters) {
      if (!mayExport(profileOf())) throw new AccessDeniedError("L'export n'est pas ouvert à votre profil.");
      allowedScope(scope);
      return delay(scopeResponses(rows(), scope, filters, DEMO_NOW).sort((x, y) => y.receivedAt.localeCompare(x.receivedAt)));
    },
    async targetCandidates(campaignId, siteId) {
      if (!mayAdminister(profileOf())) throw new AccessDeniedError();
      allowedScope({ siteId, campaignId });
      const chosen = new Set(targets.filter((t) => t.campaignId === campaignId && t.siteId === siteId).map((t) => t.planteurId));
      return delay(
        PLANTERS.filter((p) => p.siteId === siteId && p.cooperativeId === require().cooperativeId).map((p) => ({
          id: p.id,
          code: p.code,
          name: `${p.nom} ${p.prenoms}`,
          targeted: chosen.has(p.id),
        }))
      );
    },
    async listUsers() {
      const reader = requireReader();
      return delay(profiles.filter((p) => p.cooperativeId === reader.cooperativeId).map(userOf).sort((a, b) => a.fullName.localeCompare(b.fullName, 'fr')));
    },
    async createUser(input) {
      const problem = newUserInputError(input);
      if (problem) throw new Error(problem);
      const admin = requireAdmin();
      const login = resolveLoginEmail(input.login);
      if (!login.ok) throw new Error(login.message);
      if (profiles.some((p) => p.email === login.email)) throw new Error('Cet identifiant est déjà utilisé.');
      const p: DemoProfile = { id: `demo-user-${nextId++}`, email: login.email, fullName: '', role: 'AGENT_TERRAIN', cooperativeId: admin.cooperativeId, sites: [], region: null, createdAt: DEMO_NOW.toISOString() };
      applyUser(p, input);
      profiles.push(p);
      return delay(userOf(p));
    },
    async saveUser(id, input) {
      const admin = requireAdmin();
      const p = profiles.find((x) => x.id === id && x.cooperativeId === admin.cooperativeId);
      if (!p) throw new AccessDeniedError('Compte hors de votre coopérative.');
      applyUser(p, input);
      if (me && me.id === p.id) me = p;
      return delay(userOf(p));
    },
    async setUserPassword(id, password) {
      const admin = requireAdmin();
      const problem = passwordError(password);
      if (problem) throw new Error(problem);
      if (!profiles.some((x) => x.id === id && x.cooperativeId === admin.cooperativeId)) throw new AccessDeniedError('Compte hors de votre coopérative.');
      // Demonstration: nothing is stored.
      await delay(null);
    },
    async saveAssignment(userId, input) {
      const admin = requireAdmin();
      const p = profiles.find((x) => x.id === userId && x.cooperativeId === admin.cooperativeId);
      if (!p) throw new AccessDeniedError('Compte hors de votre coopérative.');
      if (!input) {
        assignments.delete(p.id);
        return delay(undefined);
      }
      if (p.role !== 'AGENT_TERRAIN') throw new Error('Seul un agent de terrain est affecté à un secteur.');
      const sector = sectors.find((x) => x.id === input.secteurId && x.status === 'active' && sites.some((s) => s.id === x.siteId && s.cooperativeId === admin.cooperativeId));
      if (!sector) throw new Error('Secteur inconnu.');
      const coopIds = [...new Set(input.siteCooperativeIds)];
      if (coopIds.some((id) => !siteCoops.some((c) => c.id === id && c.siteId === sector.siteId && c.status === 'active'))) {
        throw new Error('Coopérative inconnue sur ce site.');
      }
      if (!input.isChef && coopIds.length === 0) throw new Error('Choisissez au moins une coopérative pour cet agent.');
      assignments.set(p.id, { siteId: sector.siteId, secteurId: sector.id, isChef: input.isChef, coopIds: input.isChef ? [] : coopIds });
      p.sites = [sector.siteId];
      return delay(undefined);
    },
    async createCampaign(input) {
      const admin = requireAdmin();
      const problem = campaignInputError(input);
      if (problem) throw new Error(problem);
      const c = { id: `demo-camp-${nextId++}`, name: input.name.trim(), startsOn: input.startsOn, endsOn: input.endsOn, status: 'active' as const, cooperativeId: admin.cooperativeId };
      campaigns.push(c);
      return delay({ id: c.id, name: c.name, startsOn: c.startsOn, endsOn: c.endsOn, status: c.status });
    },
    async closeCampaign(id) {
      const admin = requireAdmin();
      const c = campaigns.find((x) => x.id === id && x.cooperativeId === admin.cooperativeId);
      if (!c) throw new AccessDeniedError('Campagne inconnue.');
      (c as { status: 'active' | 'closed' }).status = 'closed';
      return delay({ id: c.id, name: c.name, startsOn: c.startsOn, endsOn: c.endsOn, status: c.status });
    },
    async activity(accountId, limit) {
      const admin = requireAdmin();
      return delay(
        ACTIVITY.filter((a) => a.cooperativeId === admin.cooperativeId && (!accountId || a.accountId === accountId))
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
          .slice(0, limit)
          .map((a) => ({ id: a.id, accountId: a.accountId, agentName: a.agentName, entityType: a.entityType, entityId: a.entityId, operation: a.operation, summary: a.summary, occurredAt: a.occurredAt }))
      );
    },
    async report() {
      const admin = requireAdmin();
      return delay({
        sitesActive: sites.filter((s) => s.status === 'active' && s.cooperativeId === admin.cooperativeId).length,
        agents: profiles.filter((p) => p.cooperativeId === admin.cooperativeId && p.role === 'AGENT_TERRAIN').length,
        responses: RESPONSES.filter((r) => r.cooperativeId === admin.cooperativeId).length,
        questionnairesPublished: builtInSnapshots().length,
      });
    },

    async adminSites() {
      const admin = requireAdmin();
      return delay(
        sites
          .filter((x) => x.cooperativeId === admin.cooperativeId)
          .map((x) => ({
            id: x.id,
            code: x.code,
            name: x.name,
            locality: x.locality,
            status: x.status,
            planters: sitePlanters(x.id).length,
            agents: profiles.filter((p) => (p.role === 'AGENT_TERRAIN' || p.role === 'RESPONSABLE_SITE') && p.sites.includes(x.id)).length,
            sectors: sectors.filter((c) => c.siteId === x.id && c.status === 'active').length,
            cooperatives: siteCoops.filter((c) => c.siteId === x.id && c.status === 'active').length,
            trainings: trainings.filter((t) => t.siteId === x.id && t.status !== 'cancelled').length,
          }))
          .sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived') || a.name.localeCompare(b.name, 'fr'))
      );
    },
    async saveSite(id, input) {
      const admin = requireAdmin();
      const problem = siteInputError(input);
      if (problem) throw new Error(problem);
      if (sites.some((x) => x.cooperativeId === admin.cooperativeId && x.code.toLowerCase() === input.code.trim().toLowerCase() && x.id !== id)) {
        throw new Error('Ce code de site existe déjà.');
      }
      if (id) {
        const site = adminSite(id);
        Object.assign(site, { code: input.code.trim(), name: input.name.trim(), locality: input.locality.trim() });
      } else {
        sites.push({ id: `demo-site-${nextId++}`, code: input.code.trim(), name: input.name.trim(), locality: input.locality.trim(), cooperativeId: admin.cooperativeId, status: 'active' });
      }
      await delay(null);
    },
    async archiveSite(id) {
      adminSite(id).status = 'archived';
      await delay(null);
    },
    async siteDetail(siteId) {
      adminSite(siteId, true);
      const active = new Set(siteCoops.filter((c) => c.siteId === siteId && c.status === 'active').map((c) => c.id));
      return delay({
        cooperatives: siteCoops
          .filter((c) => c.siteId === siteId)
          .map((c) => ({
            ...c,
            planters: sitePlanters(siteId).filter((p) => PLANTER_SITE_COOP[p.id] === c.id).length,
            agents: agentsWhere((a) => a.siteId === siteId && (a.isChef || a.coopIds.includes(c.id))),
          }))
          .sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived') || a.name.localeCompare(b.name, 'fr')),
        sectors: sectors
          .filter((x) => x.siteId === siteId)
          .map((x) => ({ ...x, agents: agentsWhere((a) => a.secteurId === x.id) }))
          .sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived') || a.name.localeCompare(b.name, 'fr')),
        plantersWithoutCooperative: sitePlanters(siteId).filter((p) => !active.has(PLANTER_SITE_COOP[p.id] ?? '')).length,
      });
    },
    async saveSiteCooperative(id, siteId, input) {
      adminSite(siteId);
      const name = input.name.trim();
      if (!name) throw new Error('Indiquez le nom de la coopérative.');
      if (siteCoops.some((c) => c.siteId === siteId && c.status === 'active' && c.name.toLowerCase() === name.toLowerCase() && c.id !== id)) {
        throw new Error('Une coopérative de ce site porte déjà ce nom.');
      }
      const code = input.code.trim().toUpperCase();
      const existing = id ? siteCoops.find((c) => c.id === id && c.siteId === siteId) : null;
      if (id && !existing) throw new AccessDeniedError('Coopérative inconnue.');
      if (existing) Object.assign(existing, { code, name, status: 'active' });
      else siteCoops.push({ id: `demo-sc-${nextId++}`, siteId, code, name, status: 'active' });
      await delay(null);
    },
    async archiveSiteCooperative(id) {
      const c = siteCoops.find((x) => x.id === id);
      if (!c) throw new AccessDeniedError('Coopérative inconnue.');
      adminSite(c.siteId, true);
      if (sitePlanters(c.siteId).some((p) => PLANTER_SITE_COOP[p.id] === id)) {
        throw new Error('Des planteurs appartiennent encore à cette coopérative : changez-les de coopérative avant de la retirer.');
      }
      c.status = 'archived';
      await delay(null);
    },
    async saveSector(id, siteId, input) {
      adminSite(siteId);
      const name = input.name.trim();
      if (!name) throw new Error('Indiquez le nom du secteur.');
      const existing = id ? sectors.find((x) => x.id === id && x.siteId === siteId) : null;
      if (id && !existing) throw new AccessDeniedError('Secteur inconnu.');
      if (existing) Object.assign(existing, { code: input.code.trim(), name });
      else sectors.push({ id: `demo-sec-${nextId++}`, siteId, code: input.code.trim(), name, status: 'active' });
      await delay(null);
    },
    async archiveSector(id) {
      const x = sectors.find((y) => y.id === id);
      if (!x) throw new AccessDeniedError('Secteur inconnu.');
      adminSite(x.siteId, true);
      x.status = 'archived';
      await delay(null);
    },
    async mappingSettings() {
      requireAdmin();
      return delay({ ...mapping });
    },
    async saveMappingSettings(settings) {
      requireAdmin();
      mapping = { ...settings };
      await delay(null);
    },
    async mappingQualityReport() {
      requireAdmin();
      return delay(parseMappingQualityReport(QUALITY_REPORT));
    },
    async fieldScope() {
      const { cooperativeId } = requireField(null);
      return delay({ sites: activeSites(cooperativeId), campaigns: campaignRefs(cooperativeId) });
    },
    async planters(scope) {
      const { cooperativeId } = requireField(scope.siteId);
      const chosen = activeSites(cooperativeId).filter((s) => !scope.siteId || s.id === scope.siteId);
      const annual = responseRows(cooperativeId, new Set(chosen.map((s) => s.id)), false).filter((r) => !scope.campaignId || r.campaignId === scope.campaignId);
      const lists = chosen.map((s) => ({
        siteId: s.id,
        siteName: s.name,
        candidates: sitePlanters(s.id).map((p) => ({ id: p.id, code: p.code, name: `${p.nom} ${p.prenoms}`, targeted: false })),
      }));
      return delay(
        buildPlanterRows(lists, annual).map(({ id, code, name, siteId, siteName, annual: state, lastReceivedAt, agentName }) => ({ id, code, name, siteId, siteName, annual: state, lastReceivedAt, agentName }))
      );
    },
    async parcelMap(siteId, outlines) {
      const reader = requireField(siteId);
      const plots = PARCELS.filter((p) => p.cooperativeId === reader.cooperativeId && (!siteId || p.siteId === siteId));
      return delay(
        parseParcelMap(
          plots.map((p) => {
            const planter = PLANTERS.find((x) => x.id === p.planterId);
            return {
              ...p,
              siteName: siteName(p.siteId) ?? '',
              planterCode: planter?.code,
              planterName: planter ? `${planter.nom} ${planter.prenoms}` : null,
              geometry: outlines ? p.geometry : null,
            };
          })
        )
      );
    },
    async trainings(siteId) {
      adminSite(siteId, true);
      const coops = siteCoops.filter((c) => c.siteId === siteId && c.status === 'active');
      const list = trainings.filter((t) => t.siteId === siteId);
      return delay({
        formations: list
          .map((t) => ({ id: t.id, title: t.theme, theme: t.theme, status: t.status, siteCooperativeId: t.siteCooperativeId, lieu: t.lieu, formateur: t.formateur, createdAt: t.createdAt, sessions: t.sessions, present: t.presentIds.length }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        planters: sitePlanters(siteId).map((p) => ({ id: p.id, cooperativeId: PLANTER_SITE_COOP[p.id] ?? null })),
        attendances: list.filter((t) => t.status !== 'cancelled').flatMap((t) => t.presentIds.map((planteurId) => ({ planteurId, theme: t.theme }))),
        cooperatives: coops.map((c) => ({ id: c.id, name: c.name })),
      });
    },
    async createTraining(siteId, theme, siteCooperativeId) {
      adminSite(siteId);
      if (!theme.trim()) throw new Error('Choisissez le thème de la formation.');
      if (siteCooperativeId && !siteCoops.some((c) => c.id === siteCooperativeId && c.siteId === siteId && c.status === 'active')) {
        throw new Error('Coopérative inconnue sur ce site.');
      }
      trainings.push({ id: `demo-fo-${nextId++}`, siteId, theme: theme.trim(), status: 'planned', siteCooperativeId, lieu: null, formateur: null, createdAt: DEMO_NOW.toISOString(), sessions: 0, presentIds: [] });
      await delay(null);
    },
    async cancelTraining(id) {
      const t = trainings.find((x) => x.id === id && x.status !== 'cancelled');
      if (!t) throw new AccessDeniedError('Formation inconnue ou déjà annulée.');
      adminSite(t.siteId, true);
      t.status = 'cancelled';
      await delay(null);
    },
    async devices() {
      const admin = requireAdmin();
      return delay(
        devices
          .filter((d) => d.cooperativeId === admin.cooperativeId)
          .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
          .map((device) => {
            const { cooperativeId, ...d } = device;
            void cooperativeId;
            const p = profiles.find((x) => x.id === d.accountId);
            return {
              ...d,
              fullName: p?.fullName ?? null,
              role: p?.role ?? null,
              siteNames: (p?.sites ?? []).map((id) => sites.find((s) => s.id === id)?.name ?? id).sort(),
            };
          })
      );
    },
    async forgetDevice(installationId) {
      const admin = requireAdmin();
      const i = devices.findIndex((d) => d.installationId === installationId && d.cooperativeId === admin.cooperativeId);
      if (i < 0) throw new Error('Appareil introuvable.');
      devices.splice(i, 1);
      await delay(null);
    },
    async protectionBoard(query) {
      return delay(protection.board(requireProtectionReader().cooperativeId, query));
    },
    async protectionShare() {
      requireProtectionReader();
      return delay(protection.share());
    },
    async protectionZones() {
      requireProtectionReader();
      return delay(protection.zones());
    },
    async protectionServices() {
      requireProtectionReader();
      return delay(protection.services());
    },
    async protectionSaveService(id, input) {
      return delay(protection.saveService(id, input, requireProtection().id));
    },
    async protectionCase(id) {
      const p = requireProtectionReader();
      const c = protection.detail(p.cooperativeId, id);
      if (mayProtect(portalProfileOf(p.role)!)) return delay(c);
      if (c.restricted) throw new AccessDeniedError('Dossier à accès restreint.');
      return delay({ ...c, may: { qualify: false, support: false, close: false } });
    },
    async protectionSave(id, version, action) {
      const p = requireProtection();
      return delay(protection.save(p.cooperativeId, id, version, action, p.id));
    },
    async protectionStaff() {
      const p = requireProtectionReader();
      return delay(protection.staff(profiles.filter((x) => x.cooperativeId === p.cooperativeId).map((x) => ({ id: x.id, fullName: x.fullName, role: x.role }))));
    },
    async protectionIdentities() {
      return delay(protection.identities(requireProtectionReader().cooperativeId));
    },
    async protectionResolveIdentity(id, note) {
      const p = requireProtection();
      protection.resolveIdentity(p.cooperativeId, id, note, p.id);
      await delay(null);
    },
  };
}

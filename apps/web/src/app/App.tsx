import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { usePortal } from '../data/portal';
import { Shell } from './Shell';
import { LoginPage } from '../features/login/LoginPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { ReaderHomePage } from '../features/dashboard/ReaderHomePage';
import { ResponsesPage } from '../features/responses/ResponsesPage';
import { ResponseDetailPage } from '../features/responses/ResponseDetailPage';
import { PlantersPage } from '../features/planters/PlantersPage';
import { UsersPage } from '../features/admin/UsersPage';
import { CampaignsPage } from '../features/admin/CampaignsPage';
import { ActivityPage } from '../features/admin/ActivityPage';
import { ReportsPage } from '../features/admin/ReportsPage';
import { SitesPage } from '../features/admin/SitesPage';
import { CooperativesPage } from '../features/admin/CooperativesPage';
import { MappingPage } from '../features/mapping/MappingPage';
import { TrainingsPage } from '../features/admin/TrainingsPage';
import { DevicesPage } from '../features/admin/DevicesPage';
import { ProtectionPage } from '../features/protection/ProtectionPage';
import { ProtectionCasePage } from '../features/protection/ProtectionCasePage';
import { ProtectionIdentitiesPage } from '../features/protection/ProtectionIdentitiesPage';
import { ProtectionServicesPage } from '../features/protection/ProtectionServicesPage';
import { ProtectionSharePage } from '../features/protection/ProtectionSharePage';
import { mayAdminister, mayProtect, mayReadField, mayReadProtection, mayReadSurveysAndAccounts } from '../security/sensitiveKeys';

export function App() {
  const { session, ready } = usePortal();
  const location = useLocation();

  if (!ready) {
    return (
      <p className="login" role="status">
        Chargement…
      </p>
    );
  }
  if (!session) {
    return (
      <Routes>
        <Route path="/connexion" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/connexion" replace state={{ from: location.pathname + location.search }} />} />
      </Routes>
    );
  }
  const protectionRoutes = mayReadProtection(session.profile) && (
    <>
      <Route path="protection" element={<ProtectionPage />} />
      <Route path="identites-a-verifier" element={<ProtectionIdentitiesPage />} />
      <Route path="protection/partage" element={<ProtectionSharePage />} />
      <Route path="protection/services" element={<ProtectionServicesPage />} />
      <Route path="protection/:id" element={<ProtectionCasePage />} />
    </>
  );
  const fieldRoutes = mayReadField(session.profile) && (
    <>
      <Route path="planteurs" element={<PlantersPage />} />
      <Route path="cartographie" element={<MappingPage />} />
    </>
  );
  const surveyRoutes = mayReadSurveysAndAccounts(session.profile) && (
    <>
      <Route path="reponses" element={<ResponsesPage />} />
      <Route path="reponses/:id" element={<ResponseDetailPage />} />
      <Route path="comptes" element={<UsersPage />} />
    </>
  );
  if (mayProtect(session.profile) && !mayAdminister(session.profile)) {
    // Référent protection: the protection area only. Durabilité et traçabilité: the planters and plots too.
    return (
      <Routes>
        <Route path="/connexion" element={<Navigate to="/protection" replace />} />
        <Route element={<Shell />}>
          {protectionRoutes}
          {fieldRoutes}
          <Route path="*" element={<Navigate to="/protection" replace />} />
        </Route>
      </Routes>
    );
  }
  if (!mayAdminister(session.profile)) {
    // Utilisateur: home, surveys, child protection, planters, plots and accounts, read-only.
    return (
      <Routes>
        <Route path="/connexion" element={<Navigate to="/" replace />} />
        <Route element={<Shell />}>
          <Route index element={<ReaderHomePage />} />
          {surveyRoutes}
          {protectionRoutes}
          {fieldRoutes}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="/connexion" element={<Navigate to="/" replace />} />
      <Route element={<Shell />}>
        {protectionRoutes}
        {fieldRoutes}
        <Route index element={<DashboardPage />} />
        {surveyRoutes}
        <Route path="campagnes" element={<CampaignsPage />} />
        <Route path="journal" element={<ActivityPage />} />
        <Route path="rapports" element={<ReportsPage />} />
        <Route path="sites" element={<SitesPage />} />
        <Route path="cooperatives" element={<CooperativesPage />} />
        <Route path="formations" element={<TrainingsPage />} />
        <Route path="appareils" element={<DevicesPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

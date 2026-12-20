import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { usePortal } from '../data/portal';
import { Shell } from './Shell';
import { LoginPage } from '../features/login/LoginPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { ResponsesPage } from '../features/responses/ResponsesPage';
import { ResponseDetailPage } from '../features/responses/ResponseDetailPage';
import { TargetsPage } from '../features/targets/TargetsPage';
import { PlantersPage } from '../features/planters/PlantersPage';
import { UsersPage } from '../features/admin/UsersPage';
import { CampaignsPage } from '../features/admin/CampaignsPage';
import { ActivityPage } from '../features/admin/ActivityPage';
import { ReportsPage } from '../features/admin/ReportsPage';
import { SitesPage } from '../features/admin/SitesPage';
import { MappingPage } from '../features/admin/MappingPage';
import { TrainingsPage } from '../features/admin/TrainingsPage';
import { DevicesPage } from '../features/admin/DevicesPage';
import { ProtectionPage } from '../features/protection/ProtectionPage';
import { ProtectionCasePage } from '../features/protection/ProtectionCasePage';
import { ProtectionIdentitiesPage } from '../features/protection/ProtectionIdentitiesPage';
import { mayAdminister, mayEditTargets, mayProtect, protectionOnly } from '../security/sensitiveKeys';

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
  const protectionRoutes = mayProtect(session.profile) && (
    <>
      <Route path="protection" element={<ProtectionPage />} />
      <Route path="identites-a-verifier" element={<ProtectionIdentitiesPage />} />
      <Route path="protection/:id" element={<ProtectionCasePage />} />
    </>
  );
  if (protectionOnly(session.profile)) {
    // Responsable Durabilité, Référent protection: the protection area and nothing else.
    return (
      <Routes>
        <Route path="/connexion" element={<Navigate to="/protection" replace />} />
        <Route element={<Shell />}>
          {protectionRoutes}
          <Route path="*" element={<Navigate to="/protection" replace />} />
        </Route>
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="/connexion" element={<Navigate to="/" replace />} />
      <Route element={<Shell />}>
        {protectionRoutes}
        <Route index element={<DashboardPage />} />
        <Route path="reponses" element={<ResponsesPage />} />
        <Route path="reponses/:id" element={<ResponseDetailPage />} />
        {mayEditTargets(session.profile) && <Route path="planteurs" element={<PlantersPage />} />}
        {mayEditTargets(session.profile) && <Route path="cibles" element={<TargetsPage />} />}
        {mayAdminister(session.profile) && (
          <>
            <Route path="comptes" element={<UsersPage />} />
            <Route path="campagnes" element={<CampaignsPage />} />
            <Route path="journal" element={<ActivityPage />} />
            <Route path="rapports" element={<ReportsPage />} />
            <Route path="sites" element={<SitesPage />} />
            <Route path="cartographie" element={<MappingPage />} />
            <Route path="formations" element={<TrainingsPage />} />
            <Route path="appareils" element={<DevicesPage />} />
          </>
        )}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

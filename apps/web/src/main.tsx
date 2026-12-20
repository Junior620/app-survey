import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app/App';
import { PortalProvider } from './data/portal';
import { createSupabaseSource } from './data/supabaseSource';
import type { PortalDataSource } from './data/dataSource';
import '@fontsource-variable/source-sans-3';
import './theme.css';

async function pickSource(): Promise<PortalDataSource | string> {
  // Demonstration: development server only (`npm run demo`). The production build refuses it
  // (vite.config.ts) and this branch is removed from the bundle because DEV is false.
  if (import.meta.env.DEV && (import.meta.env.MODE === 'demo' || import.meta.env.VITE_DEMO === '1')) {
    const { createDemoSource } = await import('./demo/demoSource');
    return createDemoSource();
  }
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !anon) {
    return 'Configuration manquante : VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY (clé publique « anon » seulement).';
  }
  return createSupabaseSource(url, anon);
}

const root = createRoot(document.getElementById('root')!);
pickSource().then((source) => {
  root.render(
    <StrictMode>
      {typeof source === 'string' ? (
        <main className="login">
          <div className="card" role="alert">
            <h1>SCPB Survey</h1>
            <p>{source}</p>
          </div>
        </main>
      ) : (
        <PortalProvider source={source}>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </PortalProvider>
      )}
    </StrictMode>
  );
});

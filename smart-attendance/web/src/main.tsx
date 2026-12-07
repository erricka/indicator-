import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router';
import { App } from './App';
import { ToastProvider } from './components/ui';
import { ApiError } from './lib/api';
import { AuthProvider } from './lib/auth';
import { refreshInterval } from './lib/live';
import './index.css';

/** `VITE_DEMO=1` builds a self-contained demo: API calls are answered in the browser. */
const DEMO = import.meta.env.VITE_DEMO === '1';
if (DEMO) {
  const { installDemoApi } = await import('./demo/install');
  installDemoApi();
}
const Router = DEMO ? HashRouter : BrowserRouter;

const client = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 20_000, refetchInterval: refreshInterval, refetchOnWindowFocus: false, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 },
  },
});

if (DEMO) {
  const { onDemoChange } = await import('./demo/install');
  onDemoChange(() => client.invalidateQueries());
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <Router>
        <ToastProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ToastProvider>
      </Router>
    </QueryClientProvider>
  </StrictMode>,
);

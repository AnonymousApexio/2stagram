import { startUpdates } from './services/live-updates';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import './styles/variables.css';
import './styles/reset.css';
import { LOGIN_PATH } from './components/RequireAuth';
import { createAppRouter } from './router';
import { setUnauthorizedHandler } from './services/api-client';

const ROOT_ELEMENT = document.getElementById('root');
if (!ROOT_ELEMENT) throw new Error('Point de montage React introuvable.');

const queryClient = new QueryClient();
const router = createAppRouter();
const stopUpdates = startUpdates(queryClient);
if (import.meta.hot) import.meta.hot.dispose(stopUpdates);

// An expired session on any request clears private data and goes back
// to the login page.
setUnauthorizedHandler(() => {
  queryClient.clear();
  void router.navigate(LOGIN_PATH, { replace: true });
});

createRoot(ROOT_ELEMENT).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);

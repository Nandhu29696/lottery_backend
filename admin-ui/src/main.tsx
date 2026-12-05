import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import enGB from 'antd/locale/en_GB';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError } from './api/client';
import { App } from './App';
import { AuthProvider } from './auth/AuthProvider';
import { DATA_VISIBILITY_KEY } from './auth/dataVisibility';
import './styles.css';
import { theme } from './theme';

const queryClient: QueryClient = new QueryClient({
  // 423 DATA_HIDDEN: the super admin has hidden the data; re-read the switch so the notice shows at once
  queryCache: new QueryCache({
    onError: (error) => {
      if (error instanceof ApiError && error.status === 423) {
        void queryClient.invalidateQueries({ queryKey: DATA_VISIBILITY_KEY });
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // never retry refusals (401/403/404/409/422); retry a busy or unreachable server twice
      retry: (count, error) =>
        count < 2 && (!(error instanceof ApiError) || error.status >= 500 || error.status === 429),
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider locale={enGB} theme={theme}>
      <AntApp>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <App />
          </AuthProvider>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
);

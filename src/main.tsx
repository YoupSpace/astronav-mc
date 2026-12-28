import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { FrontendErrorBoundary, installFrontendDiagnostics, reportFrontend } from './diagnostics';
import './styles/index.css';

installFrontendDiagnostics();
const client = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) =>
      reportFrontend(
        'error',
        `frontend query failed: ${JSON.stringify(query.queryKey)}`,
        error instanceof Error ? error.stack : JSON.stringify(error),
      ),
  }),
  defaultOptions: {
    queries: {
      retry: 1,
      // Every query goes to the app itself, so it also has to run without internet.
      networkMode: 'always',
      refetchInterval: query => (['scan', 'device'].includes(String(query.queryKey[0])) ? 5000 : false),
      refetchOnWindowFocus: true,
    },
    mutations: {
      networkMode: 'always',
      onError: error =>
        reportFrontend(
          'error',
          'frontend mutation failed',
          error instanceof Error ? error.stack : JSON.stringify(error),
        ),
    },
  },
});

const root = document.getElementById('root');
if (!root) {
  reportFrontend('error', 'frontend root element was not found');
  throw new Error('Frontend root element was not found');
}
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <FrontendErrorBoundary>
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </FrontendErrorBoundary>
  </React.StrictMode>,
);

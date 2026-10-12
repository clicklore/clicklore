import { ClickloreProvider } from '@clicklore/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import './styles.css';

// `?key=` lets tests and demos point the playground at any project without rebuilding.
const params = new URLSearchParams(location.search);
const key = params.get('key') ?? import.meta.env.VITE_CLICKLORE_KEY ?? 'cl_dev_playground';
const host = import.meta.env.VITE_CLICKLORE_HOST ?? 'http://localhost:7001';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ClickloreProvider projectKey={key} host={host} captureInputValues debug={import.meta.env.DEV}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ClickloreProvider>
  </StrictMode>,
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { t } from './i18n';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <main>
      <h1>{t('app.name')}</h1>
      <p>{t('app.demoBanner')}</p>
    </main>
  </StrictMode>,
);

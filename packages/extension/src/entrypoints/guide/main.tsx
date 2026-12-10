import '../../pages/page.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GuideApp } from './GuideApp';

const el = document.getElementById('root');
if (el)
  createRoot(el).render(
    <StrictMode>
      <GuideApp />
    </StrictMode>,
  );

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './theme.css';
import { App } from './App';
import { Hints } from './components/Hints';
import { Compare } from './compare/Compare';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {document.body.dataset.view === 'compare' ? <Compare /> : <App />}
    <Hints />
  </StrictMode>,
);

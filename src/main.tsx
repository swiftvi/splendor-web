import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { ensureCinzelFontLoaded } from './scene/textures/fontReady';
import App from './App';

// Kick off local 25KB Cinzel variable font load immediately so 3D canvas numerals render in one pass
void ensureCinzelFontLoaded();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

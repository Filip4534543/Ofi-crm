import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import App from './App';
import './pwa';
import './styles/tokens.css';
import './styles/components.css';

const saved = localStorage.getItem('ofi-crm-theme');
const theme = saved || (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
document.documentElement.dataset.theme = theme;

const updateSW = registerSW({
  onNeedRefresh() {
    const banner = document.createElement('button');
    banner.type = 'button';
    banner.textContent = 'Dostępna nowa wersja · Odśwież';
    banner.className = 'toast update-banner';
    banner.onclick = () => updateSW(true);
    document.body.appendChild(banner);
  },
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

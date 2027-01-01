import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Transparent canvas for floating pill, quick capture & overlays
const h = window.location.hash;
if (h.startsWith('#/blocker') || h.startsWith('#/break') || h.startsWith('#/pill') || h.startsWith('#/capture')) {
  document.documentElement.classList.add('overlay-root');
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

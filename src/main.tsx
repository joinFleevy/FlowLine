import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Transparent canvas for floating pill & overlays
if (window.location.hash.startsWith('#/blocker') || window.location.hash.startsWith('#/break')) {
  document.documentElement.classList.add('overlay-root');
  document.title = ' ';
} else if (window.location.hash.startsWith('#/pill')) {
  document.title = ' ';
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

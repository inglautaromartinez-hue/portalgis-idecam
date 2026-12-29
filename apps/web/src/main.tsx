import React from 'react';
import ReactDOM from 'react-dom/client';
import 'ol/ol.css';
import './styles.css';
import { App } from './App';
import { startAnalytics } from './analytics';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

if (import.meta.env.PROD) startAnalytics();

import './ui/font.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { startTranslator } from './ui/i18n';
import { applyPrefs, subscribePrefs } from './ui/prefs';
import './ui/styles.css';

applyPrefs();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
startTranslator((cb) => { subscribePrefs(cb); });

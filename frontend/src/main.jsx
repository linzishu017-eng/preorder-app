import { initializeLanguage } from "./i18n";
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import App, { ErrorBoundary } from './App';
import './styles.css';
initializeLanguage().finally(() => createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>));


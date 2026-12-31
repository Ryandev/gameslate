import './polyfills.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './app-styles.js';
import { guard } from '@mabelguide/sdk';

const rootElement = document.getElementById('app');
guard(rootElement, 'index.html is missing the #app mount element');
createRoot(rootElement).render(
    <StrictMode>
        <App />
    </StrictMode>,
);

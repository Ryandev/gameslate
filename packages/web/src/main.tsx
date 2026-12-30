import './polyfills.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles.css';
import './widgets/guide.css';
import './widgets/step-pictures.css';
import './manual/manual.css';
import './pad/pad.css';
import './panels/settings-shell.css';
import './panels/ai-setup.css';
import './panels/settings-plugins.css';
import './panels/needs-you.css';
import './panels/file-groups.css';
import './panels/settings-share.css';
import { guard } from '@mabelguide/sdk';

const rootElement = document.getElementById('app');
guard(rootElement, 'index.html is missing the #app mount element');
createRoot(rootElement).render(
    <StrictMode>
        <App />
    </StrictMode>,
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { postPageProblem, reportPageProblems } from './connection/page-problems.js';
import './styles.css';
import './widgets/guide.css';
import './widgets/step-pictures.css';
import './manual/manual.css';
import './pad/pad.css';
import './panels/settings-shell.css';
import './panels/settings-plugins.css';
import './panels/needs-you.css';
import { guard } from '@gameslate/sdk';

/* the page's own failures, as numbers only, for the tester's problem report (REPORTS-18) */
reportPageProblems(window, window.location.origin, postPageProblem);

const rootElement = document.getElementById('app');
guard(rootElement, 'index.html is missing the #app mount element');
createRoot(rootElement).render(
    <StrictMode>
        <App />
    </StrictMode>,
);

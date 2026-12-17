import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { postPageProblem, reportPageProblems } from './page-problems.js';
import './styles.css';
import './widgets/guide.css';

/* the page's own failures, as numbers only, for the tester's problem report (REPORTS-18) */
reportPageProblems(window, window.location.origin, postPageProblem);

const rootElement = document.getElementById('app');
if (!rootElement) throw new Error('index.html is missing the #app mount element');
createRoot(rootElement).render(
    <StrictMode>
        <App />
    </StrictMode>,
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles.css';
import './widgets/guide.css';

const rootElement = document.getElementById('app');
if (!rootElement) throw new Error('index.html is missing the #app mount element');
createRoot(rootElement).render(
    <StrictMode>
        <App />
    </StrictMode>,
);

import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { coreVersion } from '../../tools/core-version.mjs';
import { renderLicences } from '../../tools/third-party-licences.mjs';

/* MIT and friends ask that their notice travel with the code: list what the bundle includes */
function thirdPartyLicences(): Plugin {
    return {
        name: 'gameslate-third-party-licences',
        apply: 'build',
        generateBundle(_options, bundle) {
            const modules = Object.values(bundle).flatMap(chunk =>
                chunk.type === 'chunk' ? chunk.moduleIds : [],
            );
            this.emitFile({
                type: 'asset',
                fileName: 'THIRD_PARTY_LICENSES.txt',
                source: renderLicences('Packages bundled into the GameSlate web app.', modules),
            });
        },
    };
}

/* `vite build --mode demo`: the browser demo (docs/specs/demo-page.md), the same app with the demo
 * entry, in a folder of its own and with relative addresses (GitHub Pages serves a project site
 * below its name). */
const DEMO_BUILD = { outDir: 'dist-demo' } as const;

/* The demo's page is the app's own index.html with the demo's entry, shell and policy. */
const CSP = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
].join('; ');

/* the demo page's frame (docs/specs/demo-page.md, DEMO-13): one centred column, the game, then the
 * companion app in a device frame; the pieces in React mount into the first, second and last */
const DEMO_SHELL = `<div id="demo-shell">
<div id="demo-top"></div>
<div id="engine-pane"></div>
<section class="demo-companion" id="companion" aria-labelledby="companion-title">
<h2 id="companion-title" class="demo-h2">The companion app, reading it live</h2>
<p class="demo-cap">The same app you would run on a phone or a tablet beside your game. It reads the game on this page and sends nothing anywhere.</p>
<div class="demo-device"><div class="demo-screen"><div id="app"></div></div></div>
</section>
<div id="demo-foot"></div>
</div>`;

function demoPage(): Plugin {
    return {
        name: 'gameslate-demo-page',
        apply: 'build',
        transformIndexHtml: {
            order: 'pre',
            handler(html) {
                /* each change is checked on its own: a later change to index.html must not drop one */
                const swap = (from: string, to: string): string => {
                    if (!html.includes(from)) throw new Error(`the demo page found no ${from}`);
                    return to;
                };
                const page = html
                    .replace('/src/main.tsx', swap('/src/main.tsx', '/src/demo/main.tsx'))
                    .replace('<div id="app"></div>', swap('<div id="app"></div>', DEMO_SHELL))
                    .replace(
                        '<head>',
                        swap(
                            '<head>',
                            `<head>\n<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
                        ),
                    );
                return page;
            },
        },
    };
}

export default defineConfig(({ mode }) => ({
    plugins: [react(), thirdPartyLicences(), ...(mode === 'demo' ? [demoPage()] : [])],
    ...(mode === 'demo' ? { base: './' } : {}),
    /* the demo's extraction Worker is a module (it imports the sdk's core) */
    worker: { format: 'es' },
    /* the core's version, shown in Settings → About (src/version.ts) */
    define: { __GAMESLATE_VERSION__: JSON.stringify(coreVersion()) },
    build: {
        outDir: mode === 'demo' ? DEMO_BUILD.outDir : 'dist',
        emptyOutDir: true,
        target: 'es2022',
        /* the page's errors are named through these on the PC (docs/specs/reports.md, REPORTS-18,
         * 22): not linked from the scripts */
        sourcemap: 'hidden',
        /* positions only: the sources' text (ours, and the packages' without their licences beside
         * it) stays out of the maps */
        rollupOptions: {
            output: { sourcemapExcludeSources: true },
        },
    },
}));

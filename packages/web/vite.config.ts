import fs from 'node:fs';
import path from 'node:path';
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
            /* the returned id only looks the file's name up, and the name is fixed here */
            void this.emitFile({
                type: 'asset',
                fileName: 'THIRD_PARTY_LICENSES.txt',
                source: renderLicences('Packages bundled into the GameSlate web app.', modules),
            });
        },
    };
}

/* GameSlate's own licence, and the notices of the work in it that is others', go with the app
 * (LICENCE-04, LICENCE-08): Settings → About links it, the demo site
 * serves it, and an update on Windows, which replaces only app/, brings it to a PC whose top folder
 * still holds the MIT one. Our .md goes as .txt, which a browser shows. */
const OWN_LICENCE = [
    ['LICENSE', 'LICENSE.txt'],
    ['PLUGIN-EXCEPTION.md', 'PLUGIN-EXCEPTION.txt'],
    ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.txt'],
] as const;

function ownLicence(): Plugin {
    return {
        name: 'gameslate-own-licence',
        apply: 'build',
        generateBundle() {
            for (const [from, fileName] of OWN_LICENCE) {
                const source = fs.readFileSync(
                    path.join(import.meta.dirname, '../..', from),
                    'utf8',
                );
                /* the returned id only looks the file's name up, and the name is fixed here */
                void this.emitFile({ type: 'asset', fileName, source });
            }
        },
    };
}

/* `vite build --mode demo`: the browser demo (docs/specs/demo-page.md), the same app with the demo
 * entry, in a folder of its own and with relative addresses (GitHub Pages serves a project site
 * below its name). The demo is the site's `demo/`; the front page beside it is
 * tools/build-site.mjs's (docs/specs/site.md). */
const DEMO_BUILD = { outDir: 'dist-demo/demo' } as const;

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

/* the demo page's frame (docs/specs/demo-page.md, DEMO-13): a short header, then the game and the
 * companion app together (side by side on a wide screen, stacked tightly on a narrower one), then
 * the footer; the pieces in React mount into the header, the game's place and the footer */
const DEMO_SHELL = `<div id="demo-shell">
<div id="demo-top"></div>
<div class="demo-views">
<div id="engine-pane"></div>
<section class="demo-companion" id="companion" aria-labelledby="companion-title">
<div class="demo-col-head">
<h2 id="companion-title" class="demo-h2">The GameSlate app</h2>
<p class="demo-cap">Reading the game live, as it would on a phone or tablet beside your PC. It sends nothing anywhere.</p>
</div>
<div class="demo-device"><div class="demo-screen"><div id="app"></div></div></div>
</section>
</div>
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
    plugins: [
        react(),
        thirdPartyLicences(),
        ownLicence(),
        ...(mode === 'demo' ? [demoPage()] : []),
    ],
    ...(mode === 'demo' ? { base: './' } : {}),
    /* the demo's extraction Worker is a module (it imports the sdk's core) */
    worker: { format: 'es' },
    /* the core's version, shown in Settings → About (src/connection/version.ts) */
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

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
const DEMO_BUILD = { outDir: 'dist-demo', input: 'demo.html' } as const;

export default defineConfig(({ mode }) => ({
    plugins: [react(), thirdPartyLicences()],
    ...(mode === 'demo' ? { base: './' } : {}),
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
            ...(mode === 'demo' ? { input: DEMO_BUILD.input } : {}),
            output: { sourcemapExcludeSources: true },
        },
    },
}));

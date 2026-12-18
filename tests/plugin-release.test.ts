import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPlugin } from '../packages/sdk/build/build-plugin.mjs';
import { initPlugin } from '../packages/sdk/build/init-plugin.mjs';
import { SDK_API } from '../packages/sdk/src/index.js';
import {
    downloadBundle,
    fetchPluginSource,
    zipManifest,
    zipMismatch,
} from '../packages/daemon/src/install/fetch-plugin.js';
import { readZip } from '../packages/daemon/src/install/zip.js';
import { fakeFetch, type FakeRoute } from '../packages/daemon/src/testing/plugin-release.js';

/* The sdk writes a release (`gameslate-plugin build --release`) and the daemon installs it: the
 * zip writer and the zip reader, and the published manifest and the zip's own, must agree. */

const ROOT = path.resolve(__dirname, '..');
const alias = {
    '@gameslate/sdk/plugin': path.join(ROOT, 'packages/sdk/src/plugin/index.ts'),
    '@gameslate/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
    zod: path.join(ROOT, 'node_modules/zod'),
};
const BASE = 'https://github.com/o/gameslate-demo/releases/latest/download';
/* A real esbuild of the template plus a zip: under 1 s alone, but it passed vitest's 5 s
 * default twice in loaded full checks on 2026-12-12; the test is about the formats agreeing,
 * not the speed (testing.md, "Time under load"). */
const BUILD_AND_INSTALL_TIMEOUT_MS = 60_000;

describe("the template's release, as the daemon reads it", () => {
    it(
        'unzips, carries the published manifest, and installs from its URL',
        async () => {
            const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-release-')), 'p');
            initPlugin({
                dir,
                id: 'demo',
                name: 'Demo',
                sdkApi: SDK_API,
                sdkVersion: '9.9.9',
                coreVersion: '2.3.0',
            });
            const release = path.join(dir, 'release');
            await buildPlugin({
                srcDir: path.join(dir, 'plugin'),
                outDir: path.join(dir, 'dist/demo'),
                testedWith: ['2.3.0'],
                alias,
                release,
            });
            const zip = fs.readFileSync(path.join(release, 'demo-0.1.0.zip'));
            const inner = zipManifest(readZip(zip));
            expect(inner.id).toBe('demo');
            /* SETTINGS-65: the builder never stamps minSdk */
            expect(inner).not.toHaveProperty('minSdk');
            expect(
                JSON.parse(fs.readFileSync(path.join(release, 'manifest.json'), 'utf8')),
            ).not.toHaveProperty('minSdk');

            const routes = new Map<string, FakeRoute>([
                [
                    `${BASE}/manifest.json`,
                    fs.readFileSync(path.join(release, 'manifest.json'), 'utf8'),
                ],
                [`${BASE}/demo-0.1.0.zip`, zip],
            ]);
            const { fetch } = fakeFetch(routes);
            const fetched = await fetchPluginSource(fetch, `${BASE}/manifest.json`);
            expect(fetched.kind).toBe('manifest');
            if (fetched.kind !== 'manifest') return;
            expect(zipMismatch(fetched.manifest, inner)).toBeNull();
            expect(await downloadBundle(fetch, fetched.bundle)).toEqual(zip);
            fs.rmSync(path.dirname(dir), { recursive: true, force: true });
        },
        BUILD_AND_INSTALL_TIMEOUT_MS,
    );
});

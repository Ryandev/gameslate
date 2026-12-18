import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TESTER_FILES } from '../tools/package-windows-tester.mjs';

/* The source maps that name a crash's and a page error's frames are built and shipped
 * (docs/specs/reports.md, REPORTS-22). */

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe("the core's source maps", () => {
    it("REPORTS-22: the daemon's bundle gets a map without the sources' text, and the web build hidden ones", () => {
        expect(read('scripts/bundle-daemon.mjs')).toMatch(
            /sourcemap: 'external',\s*sourcesContent: false,/,
        );
        const vite = read('packages/web/vite.config.ts');
        expect(vite).toMatch(/sourcemap: 'hidden',/);
        expect(vite).toMatch(/sourcemapExcludeSources: true/);
    });

    it("REPORTS-22: the daemon's map goes to the PC and in the tester's zip, beside the bundle", () => {
        expect(read('tools/deploy-chimeraos.mjs')).toContain("'dist/gameslate.mjs.map'");
        expect(TESTER_FILES).toContainEqual(['dist/gameslate.mjs.map', 'app/gameslate.mjs.map']);
        /* the web maps travel with the web build, which both copy whole */
        expect(TESTER_FILES).toContainEqual(['packages/web/dist', 'app/web']);
        expect(read('tools/deploy-chimeraos.mjs')).toContain("'packages/web/dist'");
    });
});

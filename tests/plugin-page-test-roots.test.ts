import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * PluginPage.test.tsx renders questions whose 600 ms quiet timer (useQuietAfter) fires after
 * vitest has torn jsdom down if the tree is still mounted: CI failed with an unhandled
 * "window is not defined" (#885, 2026-12-28). Two tests made their own `createRoot`, which the
 * render helper's after-each unmount never saw. Every tree there goes through `render`.
 */
const FILE = path.resolve(import.meta.dirname, '..', 'packages/web/src/panels/PluginPage.test.tsx');

describe('PluginPage.test.tsx roots (#885)', () => {
    it('makes no root of its own: render() unmounts each one after its test', () => {
        const text = fs.readFileSync(FILE, 'utf8');
        expect(text).toContain("from '../testing/render.js'");
        expect(text).not.toMatch(/\bcreateRoot\b/);
    });
});

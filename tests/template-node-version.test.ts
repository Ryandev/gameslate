import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WORKFLOWS = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../packages/sdk/template/github/workflows',
);

/* the core needs 22.19 to open a plugin (LINUXINSTALL-77); 22 in a plugin's CI is the latest 22, but
 * the template follows audit.yml onto 24 */
describe('the plugin template workflows', () => {
    it.each(['ci.yml', 'release.yml', 'audit.yml'])('TEMPLATE-37: %s runs on Node 24', name => {
        const text = fs.readFileSync(path.join(WORKFLOWS, name), 'utf8');
        const versions = [...text.matchAll(/node-version:\s*['"]?([0-9.]+)['"]?/g)].map(m => m[1]);
        expect(versions.length).toBeGreaterThan(0);
        expect(versions.every(v => v === '24')).toBe(true);
    });
});

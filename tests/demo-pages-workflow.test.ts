import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const text = fs.readFileSync(
    path.resolve(import.meta.dirname, '../.github/workflows/pages.yml'),
    'utf8',
);

describe('the demo page workflow', () => {
    it('DEMO-11: every action is pinned by a full commit sha', () => {
        const uses = [...text.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map(m => m[1] ?? '');
        expect(uses.length).toBeGreaterThan(0);
        for (const u of uses) expect(u).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    });

    it('DEMO-11: it runs on main only, and takes no secret', () => {
        expect(text).toMatch(/^on:\n {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:\n/m);
        expect(text).not.toMatch(/pull_request/);
        expect(text).not.toMatch(/secrets\./);
        expect(text.match(/if: github\.ref == 'refs\/heads\/main'/g)).toHaveLength(2);
    });

    it('DEMO-11: it can write nothing by default, and only the deploy job writes Pages', () => {
        expect(text).toMatch(/^permissions:\n {2}contents: read\n/m);
        const grants = [...text.matchAll(/^\s+(\w[\w-]*): (write|read)$/gm)].map(m => m[0].trim());
        expect(grants.sort()).toEqual(['contents: read', 'id-token: write', 'pages: write']);
    });
});

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { appSheets, sheetsImportedBy } from './testing/appSheets.js';

const SRC = import.meta.dirname;
const DEMO_SHEET = 'demo/demo.css';
const TAKES_THEM = /^import '\.\.?\/app-styles\.js';$/m;
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).map(f =>
    f.split(path.sep).join('/'),
);

describe("the app's sheets come from one file (DEMO-80)", () => {
    it('DEMO-80: no other source file imports a sheet, but the demo its own', () => {
        const importing = files
            .filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
            .map(f => [f, sheetsImportedBy(f)] as const)
            .filter(([f, sheets]) => sheets.length > 0 && f !== 'app-styles.ts');
        expect(importing).toEqual([['demo/main.tsx', [DEMO_SHEET]]]);
    });

    it('DEMO-80: it takes every sheet there is, once', () => {
        const all = files.filter(f => f.endsWith('.css') && f !== DEMO_SHEET);
        expect(all.length).toBeGreaterThan(5);
        expect([...appSheets()].sort()).toEqual(all.sort());
    });

    it.each(['main.tsx', 'demo/main.tsx'])('DEMO-80: %s takes them from it', entry => {
        const code = readFileSync(path.join(SRC, entry), 'utf8');
        expect(code).toMatch(TAKES_THEM);
    });

    it('DEMO-80: the demo page takes its own sheet after them, as it changes what they draw', () => {
        const code = readFileSync(path.join(SRC, 'demo/main.tsx'), 'utf8');
        expect(code.indexOf("'./demo.css'")).toBeGreaterThan(code.search(TAKES_THEM));
    });
});

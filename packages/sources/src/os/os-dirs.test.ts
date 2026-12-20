import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { osFor } from './current.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const sources = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return sources(file);
        return file.endsWith('.ts') && !file.endsWith('.test.ts') ? [file] : [];
    });

describe('Os.dirs (OSDIR-)', () => {
    it('OSDIR-02: both OSes give the same three folders under home, which only home-dirs.ts names', () => {
        const linux = osFor('linux').dirs;
        const windows = osFor('win32').dirs;
        for (const dirs of [linux, windows]) {
            expect([dirs.configDir('/h'), dirs.dataDir('/h'), dirs.cacheDir('/h')]).toEqual([
                '/h/.config/gameslate',
                '/h/.local/share/gameslate',
                '/h/.cache/gameslate',
            ]);
        }
        const naming = sources(here).filter(file =>
            /['"`/]\.(config|local|cache)['"`/]/.test(fs.readFileSync(file, 'utf8')),
        );
        expect(naming.map(f => path.relative(here, f))).toEqual(['home-dirs.ts']);
    });
});

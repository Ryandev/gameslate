import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { changeFolderProblems, changeProblems } from '../tools/sdk-changes.mjs';

const GOOD = '- **NEXT** (MAP-191, #517): a map pin takes `cell`.\n';
const sdk = path.resolve(__dirname, '../packages/sdk');

describe('sdk change files', () => {
    it('SDKCHG-01: accepts a bullet, wrapped or not', () => {
        expect(changeProblems('MAP-191.md', GOOD)).toEqual([]);
        expect(
            changeProblems('overlap.md', '- **NEXT** (OVERLAP-05 to 07, #305): a\n  b\n  c\n'),
        ).toEqual([]);
    });

    it.each([
        ['a name that is not <ticket>.md', 'map_191.txt', GOOD],
        ['no final newline', 'a.md', GOOD.trimEnd()],
        ['a version instead of NEXT', 'a.md', '- **0.36.0** (MAP-1): x\n'],
        ['no brackets', 'a.md', '- **NEXT**: x\n'],
        ['brackets with no id', 'a.md', '- **NEXT** (soon): x\n'],
        ['two bullets', 'a.md', GOOD + GOOD],
        ['a blank line', 'a.md', GOOD + '\n'],
        ['a prose line after the bullet', 'a.md', GOOD + 'More.\n'],
        ['a README-style heading', 'a.md', '# Changes\n' + GOOD],
        ['an empty file', 'a.md', ''],
    ])('SDKCHG-01: refuses %s', (_why, name, text) => {
        expect(changeProblems(name, text).length).toBeGreaterThan(0);
    });

    it('SDKCHG-01: reads a folder, names the bad file, and tolerates a missing folder', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-changes-'));
        try {
            expect(changeFolderProblems(path.join(dir, 'none'))).toEqual([]);
            fs.writeFileSync(path.join(dir, 'MAP-191.md'), GOOD);
            fs.writeFileSync(path.join(dir, '.gitkeep'), '');
            expect(changeFolderProblems(dir)).toEqual([]);
            fs.writeFileSync(path.join(dir, 'bad.md'), 'prose\n');
            expect(changeFolderProblems(dir).map(p => p.split(':')[0])).toEqual(['bad.md']);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('SDKCHG-01: every file in the real packages/sdk/changes/ is a good one', () => {
        expect(changeFolderProblems(path.join(sdk, 'changes'))).toEqual([]);
    });

    it('SDKCHG-02: the npm package lists folders one by one, none holding changes/', () => {
        const pkg: { files: string[] } = JSON.parse(
            fs.readFileSync(path.join(sdk, 'package.json'), 'utf8'),
        );
        expect(pkg.files.length).toBeGreaterThan(0);
        for (const entry of pkg.files) {
            const e = entry.replace(/^\.\//, '').replace(/\/$/, '');
            expect(['.', '*', '**', 'changes'].includes(e) || e.startsWith('changes/')).toBe(false);
        }
    });
});

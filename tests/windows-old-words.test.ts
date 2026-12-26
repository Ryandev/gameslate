import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* WINGAME-18: the words that enforced the old rule ("only emulators") say the new one. */
const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const flat = (file: string) => read(file).replace(/\s+/g, ' ');

describe('WINGAME-18: the old words are gone', () => {
    it('WINGAME-18: the architecture note names a PC game on the list beside the emulators', () => {
        const text = flat('docs/extraction-and-maps.md');
        expect(text).not.toMatch(/and only a known emulator \(RetroArch, DuckStation\) is opened/);
        expect(text).toMatch(/or a PC game on the core's own list once the player has said yes/);
    });

    it('WINGAME-18: windows-memory.md points at no table windows-games.md does not have', () => {
        expect(flat('docs/specs/windows-memory.md')).not.toMatch(/has its own table/);
        expect(read('docs/specs/windows-games.md')).not.toMatch(/^\|/m);
    });

    it("WINGAME-18: the tester's README no longer says only two programs, never another", () => {
        const text = flat('deploy/windows/README-tester.md');
        expect(text).not.toMatch(/opens only RetroArch and DuckStation/);
        expect(text).not.toMatch(/never another program/);
        expect(text).toMatch(/a PC game only if it is on GameSlate's own list and you've said yes/);
    });
});

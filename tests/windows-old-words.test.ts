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

    /* a sentence in any doc that sends the reader to a table in windows-games.md, which has none */
    const pointsAtItsTable = (text: string) =>
        text
            .replace(/\s+/g, ' ')
            .split(/(?<=[.!?])\s/)
            .some(s => /windows-games(\.md)?/.test(s) && /\btable\b/i.test(s));
    const docs = (dir: string): string[] =>
        fs
            .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
            .flatMap(e =>
                e.isDirectory()
                    ? docs(`${dir}/${e.name}`)
                    : e.name.endsWith('.md')
                      ? [`${dir}/${e.name}`]
                      : [],
            );

    it('WINGAME-18: the pointer check finds a sentence that sends the reader to a table there', () => {
        expect(pointsAtItsTable('Its table is in docs/specs/windows-games.md.')).toBe(true);
        expect(pointsAtItsTable('windows-games.md has its own table')).toBe(true);
        expect(pointsAtItsTable('See windows-games.md. The security table is elsewhere.')).toBe(
            false,
        );
    });

    it('WINGAME-18: no doc points at a table in windows-games.md', () => {
        const pointing = docs('docs').filter(f => pointsAtItsTable(read(f)));
        expect(pointing).toEqual([]);
    });

    it("WINGAME-18: the tester's README no longer says only two programs, never another", () => {
        const text = flat('deploy/windows/README-tester.md');
        expect(text).not.toMatch(/opens only RetroArch and DuckStation/);
        expect(text).not.toMatch(/never another program/);
        expect(text).toMatch(/and you've said yes to that game/);
        /* the limited right opens it before the yes; what the yes lets GameSlate do is read */
        expect(text).toMatch(/reads the memory of a PC game only if it is on GameSlate's own list/);
    });
});

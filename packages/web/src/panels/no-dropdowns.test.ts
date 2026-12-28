import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * SETTINGS-359: one choice out of a short, fixed list is shown as rows (ChoiceRows), never a
 * dropdown. Settings' panels all live in this folder; the Map's floor and place pickers (the
 * maintainer, 2026-12-25) are in `map/`, outside it.
 */

const here = import.meta.dirname;

/** The panel sources that draw a `<select`, each with the line. */
export function dropdownsIn(files: ReadonlyMap<string, string>): string[] {
    return [...files].flatMap(([name, text]) =>
        text
            .split('\n')
            .flatMap((line, i) => (/<select(?![\w-])/.test(line) ? [`${name}:${i + 1}`] : [])),
    );
}

describe('no dropdowns in Settings', () => {
    it('SETTINGS-359: no panel draws a <select>', () => {
        const names = fs.readdirSync(here).filter(n => /\.tsx$/.test(n) && !/\.test\.tsx$/.test(n));
        expect(names.length).toBeGreaterThan(20);
        const files = new Map(names.map(n => [n, fs.readFileSync(path.join(here, n), 'utf8')]));
        expect(dropdownsIn(files)).toEqual([]);
    });

    it('SETTINGS-359: the check sees a select where one is drawn', () => {
        const seen = dropdownsIn(
            new Map([
                ['X.tsx', 'a\n  <select className="x">\n</select>'],
                ['Y.tsx', 'a\n<select\n  value={v}\n>'],
                ['Z.tsx', 'a\n<selection>'],
            ]),
        );
        /* a tag the formatter breaks across lines is `<select` ending its line */
        expect(seen).toEqual(['X.tsx:2', 'Y.tsx:2']);
    });
});

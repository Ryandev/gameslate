import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { criteriaIn, referencesIn, traceRepo, traceSpecs } from '../tools/spec-trace.mjs';

/*
 * The same file is the core's `tests/spec-trace.test.ts` and the plugin template's
 * `plugin/spec-trace.test.ts`; the template test fails when they differ.
 */

const spec = (text: string) => ({ file: 'docs/specs/demo.md', text });
const holder = (file: string, text: string) => ({ file, text });

describe('spec trace', () => {
    it('reads criteria only from their own lines', () => {
        expect(
            criteriaIn('# Demo\n\n- **DEMO-01** One.\n- **DEMO-02** Two.\nsee DEMO-03\n'),
        ).toEqual(['DEMO-01', 'DEMO-02']);
    });

    it('reads a prefix with digits after its first letter, in a spec and in a test', () => {
        const t = traceSpecs(
            [spec('- **RE4-01** Held.\n- **RE4-02** Not held.\n- **N64ICONS-01** Held.\n')],
            [holder('a.test.ts', "it('RE4-01: x') it('N64ICONS-01: y') it('RE4-09: gone')")],
        );
        expect([...t.defined.keys()]).toEqual(['RE4-01', 'RE4-02', 'N64ICONS-01']);
        expect(t.unheld).toEqual(['RE4-02']);
        expect(t.unknown).toEqual(['RE4-09 in a.test.ts']);
        expect(t.unreadable).toEqual([]);
    });

    it('finds ids with a known prefix only, once each', () => {
        expect(referencesIn("it('DEMO-01: …') /* DEMO-01 */ OTHER-02 XDEMO-03", ['DEMO'])).toEqual([
            'DEMO-01',
        ]);
    });

    it('reports a criterion no test names, an id no spec defines, and an id defined twice', () => {
        const t = traceSpecs(
            [spec('- **DEMO-01** Held.\n- **DEMO-02** Not held.\n- **DEMO-01** Again.\n')],
            [
                holder('a.test.ts', "it('DEMO-01: held')"),
                holder('b.test.ts', "it('DEMO-09: gone')"),
            ],
        );
        expect(t.unheld).toEqual(['DEMO-02']);
        expect(t.unknown).toEqual(['DEMO-09 in b.test.ts']);
        expect(t.duplicated).toEqual(['DEMO-01']);
    });

    it.each([
        '- **4RE-01** A digit first.',
        '- **demo-01** Small letters.',
        '- **DEMO-1** One digit.',
        '- **DEMO-01:** The colon inside.',
        '- **DEMO-01**No space.',
        '* **DEMO-01** Another bullet.',
        '  - **DEMO-01** Indented.',
        '1. **DEMO-01** Numbered.',
    ])('names the file and line of an id it cannot read: %s', line => {
        const t = traceSpecs([spec(`# Demo\n\n- **DEMO-02** Read.\n${line}\n`)], []);
        expect(t.unreadable).toEqual([`docs/specs/demo.md:4: ${line.trim()}`]);
    });

    it('takes a line about a criterion defined elsewhere, a date and plain bold words as they are', () => {
        const text =
            '- **DEMO-01** One.\n- **DEMO-01, 02:** how it is tested.\n' +
            '- **2026-12-30** a date.\n- **Two-part words** here.\n';
        expect(traceSpecs([spec(text)], []).unreadable).toEqual([]);
    });

    it('names a spec file with no criterion, but not one of promises not built yet', () => {
        const planned = { file: 'docs/specs/planned.md', text: '# P\n\n- _DEMO-09 Later._\n' };
        expect(traceSpecs([spec('# Demo\n\nWords only.\n'), planned], []).empty).toEqual([
            'docs/specs/demo.md',
        ]);
    });

    it("holds every criterion in this repo's specs with a test, and names none that don't exist", () => {
        const t = traceRepo(path.resolve(import.meta.dirname, '..'));
        const { unheld, unknown, duplicated, unreadable, empty } = t;
        expect({ unheld, unknown, duplicated, unreadable, empty }).toEqual({
            unheld: [],
            unknown: [],
            duplicated: [],
            unreadable: [],
            empty: [],
        });
    });
});

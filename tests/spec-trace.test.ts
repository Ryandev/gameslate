import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { criteriaIn, referencesIn, traceRepo, traceSpecs } from '../tools/spec-trace.mjs';

const spec = (text: string) => ({ file: 'docs/specs/demo.md', text });
const holder = (file: string, text: string) => ({ file, text });

describe('spec trace', () => {
    it('reads criteria only from their own lines', () => {
        expect(
            criteriaIn('# Demo\n\n- **DEMO-01** One.\n- **DEMO-02** Two.\nsee DEMO-03\n'),
        ).toEqual(['DEMO-01', 'DEMO-02']);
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

    it("holds every criterion in this repo's specs with a test, and names none that don't exist", () => {
        const t = traceRepo(path.resolve(import.meta.dirname, '..'));
        expect(t.defined.size).toBeGreaterThan(0);
        expect({ unheld: t.unheld, unknown: t.unknown, duplicated: t.duplicated }).toEqual({
            unheld: [],
            unknown: [],
            duplicated: [],
        });
    });
});

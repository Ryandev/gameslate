import { describe, expect, it } from 'vitest';
import { criteriaIn, referencesIn, traceSpecs } from '../tools/spec-trace.mjs';

/* Its own file: spec-trace.test.ts is shared with the plugin template and isn't a holder. */

describe('spec trace, ids of three or more digits', () => {
    it('TRACE-01: reads a criterion line of any width', () => {
        expect(criteriaIn('- **FAKE-99** a.\n- **FAKE-103** b.\n- **FAKE-1000** c.\n')).toEqual([
            'FAKE-99',
            'FAKE-103',
            'FAKE-1000',
        ]);
    });

    it('TRACE-01: reads references of any width, not a one-digit id', () => {
        expect(referencesIn("it('FAKE-103: x') FAKE-04 FAKE-1000 FAKE-1", ['FAKE'])).toEqual([
            'FAKE-103',
            'FAKE-04',
            'FAKE-1000',
        ]);
    });

    it('TRACE-01: a three-digit criterion no test names is untraced, and its prefix is read', () => {
        const t = traceSpecs(
            [
                {
                    file: 'docs/specs/demo.md',
                    text: '- **FAKE-04** Held.\n- **FAKE-103** Held.\n- **FAKE-109** Not held.\n',
                },
            ],
            [{ file: 'a.test.ts', text: "it('FAKE-04') it('FAKE-103') it('FAKE-110')" }],
        );
        expect(t.unheld).toEqual(['FAKE-109']);
        expect(t.unknown).toEqual(['FAKE-110 in a.test.ts']);
    });
});

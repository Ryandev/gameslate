import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criteriaIn, referencesIn, traceRepo, traceSpecs } from '../tools/spec-trace.mjs';

/* Its own file: spec-trace.test.ts is shared with the plugin template and isn't a holder. */

describe('spec trace, ids of three or more digits', () => {
    it('TRACE-01: reads a criterion line of any width', () => {
        expect(criteriaIn('- **FAKE-99** a.\n- **FAKE-103** b.\n- **FAKE-1000** c.\n')).toEqual([
            'FAKE-99',
            'FAKE-103',
            'FAKE-1000',
        ]);
    });

    it('TRACE-01: reads digits in a prefix, after its first letter', () => {
        expect(criteriaIn('- **FAKE4-01** a.\n- **F4KE-02** b.\n- **4FAKE-03** c.\n')).toEqual([
            'FAKE4-01',
            'F4KE-02',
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

describe('spec trace, files it can read nothing in', () => {
    /* a hook's GIT_* would point the trace's git at the outer repo */
    beforeEach(() => {
        for (const name of Object.keys(process.env))
            if (name.startsWith('GIT_')) vi.stubEnv(name, undefined);
    });
    afterEach(() => vi.unstubAllEnvs());

    /* a repo of its own, its spec files new and not yet committed */
    function traceOf(files: Record<string, string>) {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-trace-'));
        execFileSync('git', ['init', '-q', root]);
        fs.mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
        for (const [name, text] of Object.entries(files))
            fs.writeFileSync(path.join(root, 'docs/specs', name), text);
        return traceRepo(root);
    }

    it('TRACE-02: ids it cannot read are named by file and line, not passed over', () => {
        const t = traceOf({ 'game.md': '# Game\n\n- **4RE-01** One.\n- **RE4-2** Two.\n' });
        expect(t.unreadable).toEqual([
            'docs/specs/game.md:3: - **4RE-01** One.',
            'docs/specs/game.md:4: - **RE4-2** Two.',
        ]);
    });

    it('TRACE-03: a spec with no criterion is named, the README and a new repo are not', () => {
        expect(traceOf({ 'README.md': '# Specs\n', 'game.md': '# Game\n' }).empty).toEqual([
            'docs/specs/game.md',
        ]);
        expect(traceOf({ 'README.md': '# Specs\n' }).empty).toEqual([]);
    });
});

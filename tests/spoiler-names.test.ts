import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

/* SPOILERS-58 names the old words to say they are gone, so its own line is the one place left */
const OLD_NAME = /What['’]s left, not what it is/;
const OLD_LINE = /What['’]s left shows as/;
const NAMES_IT = new Set(['docs/specs/spoilers.md', 'tests/spoiler-names.test.ts']);

describe('SPOILERS-58: the middle level has one name', () => {
    it('SPOILERS-58: no tracked page, spec, test, README or skill says what the level was called, or what its pop-up line said', () => {
        const files = execFileSync(
            'git',
            ['ls-files', '--cached', '--others', '--exclude-standard'],
            {
                cwd: ROOT,
                encoding: 'utf8',
            },
        )
            .split('\n')
            .filter(
                f => /\.(md|ts|tsx|mjs|css|json)$/.test(f) && fs.existsSync(path.join(ROOT, f)),
            );
        const old = files.filter(f => {
            if (NAMES_IT.has(f)) return false;
            const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
            return OLD_NAME.test(text) || OLD_LINE.test(text);
        });
        expect(old).toEqual([]);
    });
});

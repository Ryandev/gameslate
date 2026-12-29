import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const THIS_FILE = 'tests/primary-device-words.test.ts';

/* a line break, with a comment's or a list's mark after it, may stand between the words */
const GAP = String.raw`[\s*/#>]+`;
const OLD_WORDS = [
    new RegExp(`\\bmain${GAP}devices?\\b`, 'i'),
    /\bmain-devices?\b/i,
    new RegExp(`\\bmake${GAP}main\\b`, 'i'),
    new RegExp(`\\bincluding${GAP}the${GAP}main${GAP}one\\b`, 'i'),
];
const TEXT_FILE = /\.(ts|tsx|mts|mjs|js|css|html|md|json|sh|yaml|yml|txt|iss|service)$/;

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer repo */
const outsideGit = () =>
    Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

/** The tracked files, and the new ones git doesn't ignore, that still say the old words. */
function oldWordsIn(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
        cwd: root,
        encoding: 'utf8',
        env,
        maxBuffer: 64 * 1024 * 1024,
    });
    return listed
        .split('\0')
        .filter(file => TEXT_FILE.test(file) && file !== THIS_FILE)
        .filter(file => fs.existsSync(path.join(root, file)))
        .filter(file => {
            const text = fs.readFileSync(path.join(root, file), 'utf8');
            return OLD_WORDS.some(words => words.test(text));
        });
}

describe('the primary device has one name (PAIRING-136)', () => {
    it('PAIRING-136: no file calls it by its old name', () => {
        expect(oldWordsIn(ROOT)).toEqual([]);
    });

    it.each([
        ['a sentence', 'The next one becomes the main device.'],
        ['a wrapped comment', '/* only the main\n * device may */'],
        ['a button', '<button>Make main</button>'],
        ['a code the page is sent', "code: 'no-main-device'"],
        ['the reset question', 'Every device is removed, including the main one.'],
    ])('PAIRING-136: the scan finds %s in a file not yet added', (_what, text) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-primary-words-'));
        try {
            execFileSync('git', ['init', '-q', root], { env: outsideGit() });
            fs.writeFileSync(path.join(root, 'new.ts'), text);
            fs.writeFileSync(path.join(root, 'fine.ts'), 'gameslate pairing main <id>');
            expect(oldWordsIn(root, outsideGit())).toEqual(['new.ts']);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });
});

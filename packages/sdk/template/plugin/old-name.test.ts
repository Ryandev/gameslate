import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
    ALLOWED_FILE,
    excusedPlaces,
    leftoversIn,
    leftoversInBuilt,
    OLD_NAME,
    readAllowed,
    repoFiles,
} from '../tools/old-name.mjs';

/*
 * Nothing says the project's old name but what `tools/old-name-allowed.json` lists:
 * docs/specs/display-name.md (in the core repo). That list's "on" switches the check of this repo;
 * the rest of this file proves the check on a made-up one, on or off.
 *
 * The same file is the core's `tests/old-name.test.ts` and the plugin template's
 * `plugin/old-name.test.ts`; the template test fails when they differ.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const Old = `${OLD_NAME.slice(0, 1).toUpperCase()}${OLD_NAME.slice(1)}`;

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts: on 2026-12-14 a check run inside a commit's hook failed on them) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

const dirs: string[] = [];
function folder(files: Record<string, string | Buffer>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-old-name-'));
    dirs.push(dir);
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        fs.writeFileSync(path.join(dir, file), text);
    }
    return dir;
}
/** A repo with `tracked` in its index and `fresh` beside it, not yet added. */
function repo(tracked: Record<string, string>, fresh: Record<string, string> = {}): string {
    const dir = folder(tracked);
    execFileSync('git', ['-C', dir, 'init', '-q'], { env: outsideGit });
    execFileSync('git', ['-C', dir, 'add', '-A'], { env: outsideGit });
    for (const [file, text] of Object.entries(fresh)) fs.writeFileSync(path.join(dir, file), text);
    return dir;
}
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const left = (dir: string, stays: Parameters<typeof leftoversIn>[1] = []) =>
    leftoversIn(dir, stays, outsideGit);

describe('the check for the old name', () => {
    it('BRAND-06: finds it in any case, in tracked and new files, in text and in names', () => {
        const dir = repo(
            {
                'a.ts': `one\nconst t = '${Old}';\n`,
                'sh.sh': `X=$${OLD_NAME.toUpperCase()}_PC\n`,
                [`${OLD_NAME}.service`]: 'ok\n',
                'clean.md': 'Mabel\n',
                '.gitignore': 'ignored.ts\n',
            },
            { 'new.ts': `my${Old}Thing()\n`, 'ignored.ts': OLD_NAME },
        );
        expect(left(dir).sort()).toEqual([
            'a.ts:2',
            `${OLD_NAME}.service: the file's own name`,
            'new.ts:1',
            'sh.sh:1',
        ]);
    });

    it('BRAND-06: a deleted file and the lock file are not read', () => {
        const dir = repo({ 'gone.ts': OLD_NAME, 'yarn.lock': OLD_NAME });
        fs.rmSync(path.join(dir, 'gone.ts'));
        expect(repoFiles(dir, outsideGit)).toEqual([]);
        expect(left(dir)).toEqual([]);
    });

    it('BRAND-07: an entry excuses its count of places in its file, and no more', () => {
        const dir = repo({ 'README.md': `Mabel, called ${Old} once\n`, 'b.md': `${Old}\n` });
        const stay = { file: 'README.md', count: 1, reason: 'old links lead here' };
        expect(left(dir, [stay])).toEqual(['b.md:1']);
        fs.appendFileSync(path.join(dir, 'README.md'), `${Old} again\n`);
        expect(left(dir, [stay])[0]).toBe(
            `README.md: ${ALLOWED_FILE} says 1 (old links lead here), found 2`,
        );
    });

    it('BRAND-07: quoted words excuse only themselves, however they are wrapped', () => {
        const words = `new ${OLD_NAME} plugins as needed`;
        const text = `/* "new\n * ${OLD_NAME} plugins\n * as needed": ${Old} */`;
        expect(excusedPlaces(text, { words: [words] })).toEqual([text.indexOf(OLD_NAME)]);
        const dir = repo({ 'a.ts': text });
        const stay = { file: 'a.ts', count: 1, reason: 'said', words: [words] };
        expect(left(dir, [stay])).toEqual(['a.ts:3']);
    });

    it('BRAND-07: an entry no longer needed fails: nothing left to excuse, or no such file', () => {
        const dir = repo({ 'a.md': 'Mabel\n' });
        const stays = ['a.md', 'gone.md'].map(file => ({ file, count: 1, reason: 'r' }));
        expect(left(dir, stays)).toEqual([
            `a.md: ${ALLOWED_FILE} says 1 (r), found 0`,
            `gone.md: ${ALLOWED_FILE} lists it, and there is no such file`,
        ]);
    });

    it.each([
        ['no switch', { stays: [] }, /needs "on"/],
        ['no reason', { on: true, stays: [{ file: 'a', count: 1 }] }, /no reason/],
        ['no count', { on: true, stays: [{ file: 'a', reason: 'r' }] }, /needs a count/],
        [
            'one file twice',
            { on: true, stays: [1, 2].map(count => ({ file: 'a', count, reason: 'r' })) },
            /lists a twice/,
        ],
    ])('BRAND-07: refuses a list with %s', (_, list, why) => {
        expect(() => readAllowed(folder({ [ALLOWED_FILE]: JSON.stringify(list) }))).toThrow(why);
    });

    it('BRAND-08: a built app is read byte by byte, a Windows program’s wide text too', () => {
        const dir = folder({
            'app/main.mjs': `say("${Old}")`,
            'app/Mabel.exe': Buffer.concat([
                Buffer.from([0xff, 0x00]),
                Buffer.from(Old, 'utf16le'),
            ]),
            'app/ok.html': 'Mabel',
            [`app/${Old}.cmd`]: 'ok',
        });
        const app = path.join(dir, 'app');
        expect(leftoversInBuilt(app)).toEqual([
            `${path.join(app, `${Old}.cmd`)}: the file's own name`,
            `${path.join(app, 'Mabel.exe')}: 1 in its text`,
            `${path.join(app, 'main.mjs')}: 1 in its text`,
        ]);
        expect(leftoversInBuilt(path.join(app, 'ok.html'))).toEqual([]);
        expect(() => leftoversInBuilt(path.join(dir, 'nothing'))).toThrow(/build first/);
    });

    it.each([
        ['a gzip', 'app.tar.gz', gzipSync(OLD_NAME)],
        ['a gzip under another name', 'data.bin', gzipSync(OLD_NAME)],
        ['a zip', 'Mabel.zip', Buffer.from('PK\u0003\u0004')],
        ['an archive known by its name alone', 'app.js.br', Buffer.from('?')],
        [
            'an installer',
            'Mabel-2.5.0-Setup.exe',
            Buffer.concat([Buffer.from('MZ'), Buffer.from('built with Inno Setup.', 'utf16le')]),
        ],
        ['an installer known by its name alone', 'Setup.exe', Buffer.from('MZ')],
    ])('BRAND-08: %s is a problem, not a clean file', (_, name, bytes) => {
        const dir = folder({ [name]: bytes, 'ok.html': 'Mabel' });
        expect(leftoversInBuilt(dir)).toEqual([
            `${path.join(dir, name)}: compressed: unpack it and check the folder`,
        ]);
    });

    it('BRAND-08: an installed folder’s own uninstaller is no packed file, and its text is read', () => {
        const made = Buffer.concat([Buffer.from('MZ'), Buffer.from('Inno Setup', 'utf16le')]);
        const dir = folder({ 'unins000.exe': made, 'unins001.exe': made });
        expect(leftoversInBuilt(dir)).toEqual([]);
        const old = path.join(dir, 'unins001.exe');
        fs.appendFileSync(old, Buffer.from(Old, 'utf16le'));
        const other = path.join(dir, 'my-unins000.exe');
        fs.writeFileSync(other, made);
        expect(leftoversInBuilt(dir)).toEqual([
            `${other}: compressed: unpack it and check the folder`,
            `${old}: 1 in its text`,
        ]);
    });
});

describe('this repo', () => {
    it('BRAND-06: says the old name only where the list lets it, once that is switched on', () => {
        const { on, stays } = readAllowed(ROOT);
        expect(on ? leftoversIn(ROOT, stays) : []).toEqual([]);
    });
});

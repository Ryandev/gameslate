import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ALLOWED_FILE } from '../tools/old-name.mjs';
import { ownersLeft, renameRepo, sortPlaces, unkeptQuotes } from '../tools/rename-to-mabel.mjs';

/* The one-off rename script, on lines like the real ones and on made-up repos. It goes with the
 * script. The proof on the whole repo is a trial in a throwaway clone. */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

const renamed = (text: string) => {
    const { taken, unknown } = sortPlaces(text);
    let out = text;
    for (const t of [...taken].reverse()) out = out.slice(0, t.start) + t.to + out.slice(t.end);
    return { out, kinds: [...new Set(taken.map(t => t.kind))], unknown: unknown.length };
};

describe('what each place becomes', () => {
    it.each([
        ['Open GameSlate’s Settings', 'Open Mabel’s Settings', 'what a person reads'],
        ['new GameSlateDaemon()', 'new MabelDaemon()', 'name in code'],
        ['isGameSlateProcess(p)', 'isMabelProcess(p)', 'name in code'],
        ["from '@gameslate/sdk/host'", "from '@mabelguide/sdk/host'", 'package'],
        ['registry.npmjs.org/@gameslate%2fsdk', 'registry.npmjs.org/@mabelguide%2fsdk', 'package'],
        [String.raw`/^@gameslate\/sources/`, String.raw`/^@mabelguide\/sources/`, 'package'],
        ['yarn gameslate-plugin build', 'yarn mabel-plugin build', 'command'],
        ['`gameslate certificate reset`', '`mabel certificate reset`', 'command'],
        ['bin/n64-gameslate', 'bin/n64-mabel', 'command'],
        [
            'https://github.com/Ryandev/gameslate/releases/',
            'https://github.com/mabelguide/mabelguide/releases/',
            'address',
        ],
        [
            'git@github.com:Ryandev/gameslate-n64.git',
            'git@github.com:mabelguide/mabelguide-n64.git',
            'address',
        ],
        [
            'https://ryandev.github.io/gameslate/',
            'https://mabelguide.github.io/mabelguide/',
            'address',
        ],
        [String.raw`Ryandev\/gameslate\/`, String.raw`mabelguide\/mabelguide\/`, 'address'],
        ['gameslate-ps1’s SotN rooms', 'mabelguide-ps1’s SotN rooms', 'repo'],
        ['_(gameslate#540)_', '_(mabelguide#540)_', 'repo'],
        ['../gameslate/tools', '../mabelguide/tools', 'repo'],
        ['`.../gameslate/node/bin/node`', '`.../mabel/node/bin/node`', 'folder'],
        ["tarEntry('../gameslate.mjs')", "tarEntry('../mabel.mjs')", 'folder'],
        ['/path/to/gameslate/dist', '/path/to/mabelguide/dist', 'repo'],
        ['`gameslate-psx-${bios.sha1}.bin`', '`mabel-psx-${bios.sha1}.bin`', 'file name'],
        [
            "path.join(os.tmpdir(), 'gameslate-psx-ra-')",
            "path.join(os.tmpdir(), 'mabel-psx-ra-')",
            'file name',
        ],
        ['the old gameslate-psx', 'the old mabelguide-psx', 'repo'],
        ['process.env.GAMESLATE_PC', 'process.env.MABEL_PC', 'variable'],
        ['"$GAMESLATE" drive', '"$MABEL" drive', 'variable'],
        ['export GAMESLATE=/x', 'export MABEL=/x', 'variable'],
        ['~/.config/gameslate/pairing.json', '~/.config/mabel/pairing.json', 'folder'],
        [
            "path.join(home, '.config', 'gameslate')",
            "path.join(home, '.config', 'mabel')",
            'folder',
        ],
        ['GameSlate-2.4.2-Setup.exe', 'Mabel-2.4.2-Setup.exe', 'file name'],
        ['gameslate-${version}.tar.gz', 'mabel-${version}.tar.gz', 'file name'],
        ['deploy/gameslate.service', 'deploy/mabel.service', 'folder'],
        ["'gameslate-release-key-v1'", "'mabel-release-key-v1'", 'signature label'],
        ["'gameslate-linux'", "'mabel-linux'", 'signature label'],
        ['`gameslate-<pc>.local`', '`mabel-<pc>.local`', 'host name'],
        ["createDebug('gameslate:map')", "createDebug('mabel:map')", 'key'],
        ['chimera.gameslate-app.yaml', 'chimera.mabel-app.yaml', 'command'],
        ['shortcuts.vdf.gameslate-backup', 'shortcuts.vdf.mabel-backup', 'command'],
        ['__Host-gameslate-device', '__Host-mabel-device', 'command'],
        ['`${file}.gameslate-new`', '`${file}.mabel-new`', 'command'],
        ["'gameslate-listing-look'", "'mabel-listing-look'", 'command'],
        ['`gameslate installer-offer` prints', '`mabel installer-offer` prints', 'command'],
        [
            String.raw`(?!github\.com\/(Ryandev|jrsoftware))`,
            String.raw`(?!github\.com\/(mabelguide|jrsoftware))`,
            'address',
        ],
    ])('%s', (old, now, kind) => {
        expect(renamed(old)).toEqual({ out: now, kinds: [kind], unknown: 0 });
        /* what it wrote is not touched by a second run */
        expect(renamed(now)).toEqual({ out: now, kinds: [], unknown: 0 });
    });

    it('is not decided where no rule fits: a new suffix, or the bare word in prose', () => {
        expect(renamed('gameslate-frobnicator').unknown).toBe(1);
        expect(renamed('we load gameslate quickly').unknown).toBe(1);
        expect(renamed('GameSlater').unknown).toBe(1);
        expect(renamed('@gameslate:sdk').unknown).toBe(1);
    });

    it('sees the old owner in an address no rule took, and not where it is a person', () => {
        const owners = (text: string) => ownersLeft(text, sortPlaces(text).taken).length;
        expect(owners("location.replace('/Ryandev/', '/NewOrg/')")).toBe(1);
        expect(owners('https://github.com/Ryandev/other-thing')).toBe(1);
        expect(owners('https://ryandev.github.io/')).toBe(1);
        expect(owners("const RELEASES_OF = 'Ryandev';")).toBe(1);
        expect(owners('https://github.com/Ryandev/gameslate/releases/')).toBe(0);
        expect(owners('"author": "Ryandev"')).toBe(0);
        expect(owners('<923567+Ryandev@users.noreply.github.com>')).toBe(0);
    });

    it('sees the name inside the maintainer’s dated words, and not in a label beside a date', () => {
        const said = '(the maintainer, 2026-12-12): "GameSlate stays http only"';
        const at = said.indexOf('GameSlate');
        expect(unkeptQuotes(said)).toEqual([at]);
        expect(unkeptQuotes(said, new Set([at]))).toEqual([]);
        expect(unkeptQuotes('_(the maintainer, 2026-12-12)_ "Open GameSlate"')).toEqual([]);
    });
});

const dirs: string[] = [];
function repo(files: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-rename-'));
    dirs.push(dir);
    execFileSync('git', ['-C', dir, 'init', '-q'], { env: outsideGit });
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        fs.writeFileSync(path.join(dir, file), text);
    }
    commit(dir);
    return dir;
}
/* an identity for this one call: never `git config`, which worktrees share */
const TESTER = { NAME: 't', EMAIL: 't@example.com' };
function commit(dir: string) {
    const env: NodeJS.ProcessEnv = { ...outsideGit };
    for (const who of ['AUTHOR', 'COMMITTER'])
        for (const [k, v] of Object.entries(TESTER)) env[`GIT_${who}_${k}`] = v;
    execFileSync('git', ['-C', dir, 'add', '-A'], { env });
    execFileSync('git', ['-C', dir, 'commit', '-q', '--allow-empty', '-m', 'x'], { env });
}
const filesOf = (dir: string) =>
    Object.fromEntries(
        fs
            .readdirSync(dir, { recursive: true, withFileTypes: true })
            .filter(e => e.isFile() && !path.relative(dir, e.parentPath).startsWith('.git'))
            .map(e => path.join(e.parentPath, e.name))
            .map(f => [path.relative(dir, f), fs.readFileSync(f, 'utf8')]),
    );
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const ROOT = path.resolve(import.meta.dirname, '..');
/* there only where the disk ignores case */
const CAPITALS = path.join(import.meta.dirname, 'RENAME-TO-MABEL.TEST.TS');
const rename = (dir: string, options: { dryRun?: boolean; finish?: boolean } = {}) =>
    renameRepo(dir, { env: outsideGit, ...options });

describe('a whole repo', () => {
    it('renames text and files, drops the folders it emptied, and a second run changes nothing', async () => {
        const dir = repo({
            'deploy/gameslate': 'exec node gameslate.mjs\n',
            'skills/build-gameslate-plugin/SKILL.md': '# GameSlate\n',
        });
        await rename(dir);
        const once = filesOf(dir);
        expect(once).toEqual({
            'deploy/mabel': 'exec node mabel.mjs\n',
            'skills/build-mabel-plugin/SKILL.md': '# Mabel\n',
        });
        expect(fs.readdirSync(path.join(dir, 'skills'))).toEqual(['build-mabel-plugin']);
        commit(dir);
        const again = await rename(dir);
        expect([again.edits, again.moves]).toEqual([[], []]);
        expect(filesOf(dir)).toEqual(once);
    });

    it('writes nothing when one place fits no rule, and names its file and line', async () => {
        const files = { 'a.md': 'GameSlate\n', 'b.md': 'ok\nthe gameslate thing\n' };
        const dir = repo(files);
        await expect(rename(dir)).rejects.toThrow('b.md:2: the gameslate thing');
        expect(filesOf(dir)).toEqual(files);
    });

    it('stops on the old owner’s name where no address rule took it', async () => {
        const dir = repo({
            'a.ts': "const OLD = '/Ryandev/gameslate/';\nat.replace('/Ryandev/', '/b/');\n",
        });
        await expect(rename(dir)).rejects.toThrow("the old owner: a.ts:2: at.replace('/Ryandev/'");
    });

    it('writes nothing over a file that is already there', async () => {
        const files = { 'gameslate.service': 'a\n', 'mabel.service': 'b\n' };
        const dir = repo(files);
        await expect(rename(dir)).rejects.toThrow('mabel.service is already there');
        expect(filesOf(dir)).toEqual(files);
    });

    it.each<[string, Record<string, string>, Record<string, string>, string]>([
        [
            'an ignored file',
            { 'gameslate.log': 'ours\n', '.gitignore': 'mabel.log\n' },
            { 'mabel.log': 'the player’s\n' },
            'gameslate.log: mabel.log is already there',
        ],
        [
            'a file whose name differs only in its capitals',
            { 'gameslate.log': 'ours\n', '.gitignore': 'Mabel.LOG\n' },
            { 'Mabel.LOG': 'the player’s\n' },
            'gameslate.log: Mabel.LOG is already there',
        ],
        [
            'a file where a folder goes',
            { 'gameslate-plugin/a.md': 'ours\n', '.gitignore': 'mabel-plugin\n' },
            { 'mabel-plugin': 'a file\n' },
            'gameslate-plugin/a.md: mabel-plugin is already there',
        ],
        [
            'another move',
            { 'gameslatePath.ts': 'one\n', 'gameSlatePath.ts': 'two\n' },
            {},
            'gameslatePath.ts: gameSlatePath.ts is moved to mabelPath.ts too',
        ],
        [
            'another move, but for its capitals',
            { 'GameSlate.log': 'one\n', 'gameslate.log': 'two\n' },
            {},
            'gameslate.log: GameSlate.log is moved to Mabel.log too',
        ],
        [
            'the folder of another move',
            { 'x/GameSlate/a.md': 'one\n', 'x/gameslate': 'two\n' },
            {},
            'x/gameslate: x/GameSlate/a.md is moved to x/Mabel/a.md too',
        ],
    ])('moves nothing over %s', async (_, tracked, ignored, why) => {
        /* a Mac's disk can't hold two names that differ only in their capitals */
        const oneCase = new Set(
            Object.keys(tracked).map(f => f.toLowerCase().replace('/a.md', '')),
        );
        if (oneCase.size < Object.keys(tracked).length && fs.existsSync(CAPITALS)) return;
        const dir = repo(tracked);
        for (const [file, text] of Object.entries(ignored))
            fs.writeFileSync(path.join(dir, file), text);
        const before = filesOf(dir);
        await expect(rename(dir)).rejects.toThrow(why);
        expect(filesOf(dir)).toEqual(before);
    });

    it.each([
        ['an edit', 'a.md'],
        ['a new file', 'new.md'],
    ])('refuses a tree with %s not committed, but for a dry run', async (_, file) => {
        const dir = repo({ 'a.md': 'GameSlate\n', 'b.md': 'GameSlate\n' });
        fs.writeFileSync(path.join(dir, file), 'GameSlate, edited\n');
        const before = filesOf(dir);
        await expect(rename(dir)).rejects.toThrow('has changes that are not committed');
        expect(filesOf(dir)).toEqual(before);
        expect((await rename(dir, { dryRun: true })).edits.length).toBeGreaterThan(1);
        expect(filesOf(dir)).toEqual(before);
    });

    it('finishes a stopped run when told to, moves and new files too', async () => {
        const dir = repo({
            'deploy/gameslate': 'a\n',
            'gameslate.service': 'GameSlate\n',
            'b.md': 'GameSlate\n',
        });
        /* stopped after one text and one move */
        fs.writeFileSync(path.join(dir, 'b.md'), 'Mabel\n');
        fs.renameSync(path.join(dir, 'deploy/gameslate'), path.join(dir, 'deploy/mabel'));
        await rename(dir, { finish: true });
        expect(filesOf(dir)).toEqual({
            'deploy/mabel': 'a\n',
            'mabel.service': 'Mabel\n',
            'b.md': 'Mabel\n',
        });
    });

    it('leaves what the list keeps, and changes the rest of the same file', async () => {
        const list = {
            on: false,
            stays: [{ file: 'a.md', count: 1, reason: 'said', words: ['when gameslate is busy'] }],
        };
        const dir = repo({
            'a.md': 'GameSlate: "when gameslate\nis busy"\n',
            [ALLOWED_FILE]: JSON.stringify(list),
        });
        await rename(dir);
        expect(filesOf(dir)['a.md']).toBe('Mabel: "when gameslate\nis busy"\n');
        expect(filesOf(dir)[ALLOWED_FILE]).toBe(JSON.stringify(list));
    });

    it('leaves the old owner alone too in what the list keeps, though it doesn’t say the old name', async () => {
        const said = String.raw`/github\.com\/(Ryandev|jrsoftware)/`;
        const list = { on: false, stays: [{ file: 'kept.ts', count: 1, reason: 'x' }] };
        const dir = repo({
            'kept.ts': `gameslate ${said}\n`,
            'other.ts': `${said}\n`,
            [ALLOWED_FILE]: JSON.stringify(list),
        });
        await rename(dir);
        expect(filesOf(dir)['kept.ts']).toBe(`gameslate ${said}\n`);
        expect(filesOf(dir)['other.ts']).toBe(`${said.replace('Ryandev', 'mabelguide')}\n`);
    });

    it('leaves the import released plugins ask for, by the list this repo has', async () => {
        const core = 'packages/sdk/src/host/wasm-core.ts';
        const real = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
        const dir = repo({ [core]: real(core), [ALLOWED_FILE]: real(ALLOWED_FILE) });
        await rename(dir);
        expect(filesOf(dir)[core]).toContain("['gameslate', 'mabel']");
    });

    it('lays out what got shorter, where the repo has prettier’s settings', async () => {
        const code = `const a = [\n    '${'x'.repeat(75)}',\n    'GameSlate',\n];\n`;
        const joined = `const a = ['${'x'.repeat(75)}', 'Mabel'];\n`;
        const withSettings = repo({
            'a.ts': code,
            '.prettierrc': '{ "printWidth": 100, "singleQuote": true, "tabWidth": 4 }',
        });
        await rename(withSettings);
        expect(filesOf(withSettings)['a.ts']).toBe(joined);
        /* a plugin repo has none: its own files keep their lines, its copies of ours don't */
        const plugin = repo({ 'plugin/a.ts': code, 'tools/check-and-commit.mjs': code });
        await rename(plugin);
        expect(filesOf(plugin)).toEqual({
            'plugin/a.ts': code.replace('GameSlate', 'Mabel'),
            'tools/check-and-commit.mjs': joined,
        });
    });

    it('keeps the right side of a drawn box where it was', async () => {
        const dir = repo({ 'a.md': '│ gameslate daemon │\n│ gameslate-registry  │\n' });
        await rename(dir);
        expect(filesOf(dir)['a.md']).toBe('│ mabel daemon     │\n│ mabelguide-registry │\n');
    });

    it('a dry run says what it would do and writes nothing', async () => {
        const dir = repo({ 'a.md': 'GameSlate\n' });
        expect((await rename(dir, { dryRun: true })).edits.map(e => e.file)).toEqual(['a.md']);
        expect(filesOf(dir)).toEqual({ 'a.md': 'GameSlate\n' });
    });
});

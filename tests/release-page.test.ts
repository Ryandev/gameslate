import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    MAX_LOG_CHARS,
    notesProblems,
    pageBody,
    pageTitle,
    parseNotes,
} from '../tools/release-notes.mjs';
import { MAX_LINE_CHARS, privateIn } from '../tools/release-private.mjs';
import {
    checkedRelease,
    isShipped,
    previousTag,
    readRelease,
    releasePage,
    secretPatterns,
} from '../tools/release-page.mjs';
import { notesFit } from '../tools/release-fit.mjs';

/*
 * A release's page, from its notes and what changed (`docs/specs/release-page.md` (in the core repo),
 * RELPAGE-01 to 09 and 13), on a made-up plugin repo with real tags.
 *
 * The same file is the core's `tests/release-page.test.ts` and the plugin template's
 * `plugin/release-page.test.ts`; the template test fails when they differ.
 */
/* put together here: the machine-paths test refuses a file that names a home folder */
const HOME = ['', 'home', 'alice'].join('/');
const TOOL = path.resolve(import.meta.dirname, '../tools/release-page.mjs');

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

let repo = '';
const saved = new Map<string, string | undefined>();
beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-release-page-'));
    /* the tool's own git calls run in this process */
    for (const name of Object.keys(process.env).filter(k => k.startsWith('GIT_'))) {
        saved.set(name, process.env[name]);
        delete process.env[name];
    }
});
afterEach(() => {
    for (const [name, value] of saved) process.env[name] = value;
    saved.clear();
    fs.rmSync(repo, { recursive: true, force: true });
});

const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd: repo,
        env: outsideGit,
        encoding: 'utf8',
        stdio: 'pipe',
    });
const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
};
const commit = (subject: string, files: Record<string, string> = {}) => {
    for (const [file, text] of Object.entries(files)) write(file, text);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', subject);
};
const manifest = (version: string, maps: Record<string, string>, more = {}) =>
    JSON.stringify({
        id: 'demo',
        name: 'Demo Station',
        version,
        games: Object.entries(maps).map(([id, mapsSince]) => ({
            id,
            title: `The ${id} Game`,
            mapsSince,
        })),
        ...more,
    });
const TWO = { red: '1.0.0', blue: '1.0.0' };
const sdkAt = (range: string) => JSON.stringify({ dependencies: { '@mabelguide/sdk': range } });

/* two games and what they share, released as 1.0.0 */
function released(maps: Record<string, string> = TWO) {
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/o/r.git');
    commit('feat: the games', {
        'plugin/manifest.json': manifest('1.0.0', maps),
        'plugin/red/pack.ts': 'red',
        'plugin/blue/pack.ts': 'blue',
        'plugin/reader.ts': 'shared',
        'package.json': sdkAt('^0.52.0'),
        LICENSE: 'the licence',
        'docs/specs/red.md': '- **RED-01** It is red.\n',
    });
    git('tag', 'v1.0.0');
}

/* "" when the notes fit 1.0.1, else every reason they don't */
function refusal(text: string | undefined, mapsChanged: string[] = []): string {
    if (text !== undefined) write('release-notes/1.0.1.md', text);
    try {
        checkedRelease({ repo, version: '1.0.1', mapsChanged });
        return '';
    } catch (e) {
        return e instanceof Error ? e.message : String(e);
    }
}
const RED = '# Red doors\n\n## The red Game\n\n- Doors are red.\n';

/* the notes of 1.0.1, held to its changes by every check */
describe('the notes of a version not tagged yet', () => {
    const at101 = () => JSON.stringify({ version: '1.0.1', ...JSON.parse(sdkAt('^0.52.0')) });
    const unfit = (at?: string) => {
        try {
            return `fits: ${notesFit(repo, at)}`;
        } catch (e) {
            return e instanceof Error ? e.message : String(e);
        }
    };

    it('RELPAGE-26: are compared with the files on disk, committed or not, until the tag', () => {
        released();
        commit('chore(release): 1.0.1', {
            'plugin/red/pack.ts': 'red doors',
            'package.json': at101(),
        });
        expect(notesFit(repo)).toBe('no notes for 1.0.1 yet, so none to compare');
        commit('docs: the notes', { 'release-notes/1.0.1.md': RED });
        expect(notesFit(repo)).toBe('the notes for 1.0.1 fit what changed since v1.0.0');
        /* a fix after the notes: changed on disk, then new and uncommitted, then committed */
        write('plugin/reader.ts', 'shared, and fixed');
        expect(unfit()).toContain('plugin/reader.ts');
        write('plugin/reader.ts', 'shared');
        write('plugin/doors.ts', 'new');
        expect(unfit()).toContain("the notes for 1.0.1 don't fit it");
        expect(unfit()).toContain('plugin/doors.ts');
        const before = git('rev-parse', 'HEAD');
        commit('fix: doors');
        expect(unfit()).toContain('plugin/doors.ts');
        /* the commit asked about, whatever is on disk, and the repo is left as it was */
        expect(unfit(before.trim())).toMatch(/^fits: /);
        write('release-notes/1.0.1.md', `${RED}\nLeft out: plugin/doors.ts: only red uses it\n`);
        expect(notesFit(repo)).toBe('the notes for 1.0.1 fit what changed since v1.0.0');
        expect(git('status', '--porcelain')).toBe(' M release-notes/1.0.1.md\n');
        git('tag', 'v1.0.1');
        write('plugin/more.ts', 'new');
        expect(notesFit(repo)).toBe('1.0.1 is tagged, so its notes stay as they are');
    });

    it('RELPAGE-26: are not compared where the last release is not in the history, which is said', () => {
        released();
        commit('chore(release): 1.0.1', {
            'plugin/reader.ts': 'fixed',
            'package.json': at101(),
            'release-notes/1.0.1.md': RED,
        });
        expect(unfit()).toContain('plugin/reader.ts');
        git('tag', '-d', 'v1.0.0');
        expect(notesFit(repo)).toContain("this copy has no release's tag");
        git('tag', 'v1.0.2');
        expect(notesFit(repo)).toContain('no earlier release is in this history');
    });

    it('RELPAGE-26: a repo that is no plugin is asked nothing', () => {
        git('init', '-q');
        commit('feat: the core', {
            'package.json': at101(),
            'release-notes/1.0.1.md': 'not even notes',
        });
        expect(notesFit(repo)).toBeUndefined();
    });
});

describe("a release's notes", () => {
    it('RELPAGE-01: a release with no notes is refused, saying where they go', () => {
        released();
        commit('feat(red): doors', { 'plugin/red/pack.ts': 'red doors' });
        expect(refusal(undefined)).toContain('write release-notes/1.0.1.md before the tag');
        expect(refusal(RED)).toBe('');
    });

    it('RELPAGE-01: reads every part, a wrapped line as one, and refuses a line that is none', () => {
        expect(
            parseNotes(
                "# Doors,\n  and keys\n\nDo this first: Build the maps\n  again.\n\n## A: B\n\n- One\n  line.\n- Two.\n\nLeft out: plugin/x.ts, c-d: it's a rename: no more\nLessons: tests.md\n",
            ),
        ).toEqual({
            title: 'Doors, and keys',
            doFirst: 'Build the maps again.',
            sections: [{ name: 'A: B', bullets: ['One line.', 'Two.'] }],
            leftOut: [{ names: ['plugin/x.ts', 'c-d'], why: "it's a rename: no more" }],
            notRun: [],
            lessons: 'tests.md',
        });
        expect(() => parseNotes('Doors\n')).toThrow(/start with "# /);
        expect(() => parseNotes('# T\n\n- a bullet under nothing\n')).toThrow(/line 3 is no part/);
        expect(() => parseNotes('# T\n\nSome prose.\n')).toThrow(/"Some prose\."/);
        expect(() => parseNotes('# T\nLessons: a\nLessons: b\n')).toThrow(/line 3 says it twice/);
    });

    it('RELPAGE-02: a changed game left out is refused, and so is one that did not change', () => {
        released();
        commit('feat(red): doors', { 'plugin/red/pack.ts': 'red doors' });
        const blue = '\n## The blue Game\n\n- Doors are blue.\n';
        expect(refusal(`# Doors\n${blue}`)).toMatch(
            /"The blue Game" is listed, but nothing it ships changed since 1\.0\.0[\s\S]*The red Game changed since 1\.0\.0 and isn't in the notes/,
        );
        commit('feat(blue): doors', { 'plugin/registry/games/blue/hints.json': '{}' });
        expect(refusal(RED)).toContain("The blue Game changed since 1.0.0 and isn't in the notes");
        expect(refusal(`${RED}${blue}`)).toBe('');
        /* or says why no player notices */
        expect(refusal(`${RED}\nLeft out: blue: a rename\n`)).toBe('');
        expect(refusal(`${RED}${blue}\nLeft out: green: a rename\n`)).toContain(
            '"Left out: green", but it didn\'t change',
        );
    });

    it('RELPAGE-02: tests, tools, fixtures and docs change no game; its manifest entry does', () => {
        released();
        commit('test(blue): more', {
            'plugin/blue/pack.test.ts': 'x',
            'plugin/blue/fixtures/a.json': '{}',
            'plugin/blue/README.md': 'x',
            'tools/x.mjs': 'x',
            'docs/x.md': 'x',
        });
        commit('feat(red): doors', { 'plugin/red/pack.ts': 'red doors' });
        expect(refusal(RED)).toBe('');
        for (const file of ['plugin/red/pack.ts', 'src/pack.ts', 'plugin/registry/games/a/b.json'])
            expect(isShipped(file), file).toBe(true);
        for (const file of ['src/tools/golden.ts', 'plugin/fake-psx.ts', 'plugin/a/support.json'])
            expect(isShipped(file), file).toBe(false);
        const entry = JSON.parse(manifest('1.0.1', TWO));
        entry.games[1].builds = ['new'];
        commit('feat(blue): another build', { 'plugin/manifest.json': JSON.stringify(entry) });
        expect(refusal(RED)).toContain('The blue Game changed');
    });

    it('RELPAGE-03: a shared file asks for All games, or a line saying why not', () => {
        released();
        commit('fix: the reader', { 'plugin/reader.ts': 'better' });
        const nobody = '# Reads\n\n## The red Game\n\n- Doors are red.\n';
        expect(refusal(nobody)).toMatch(/files every game shares changed \(plugin\/reader\.ts\)/);
        expect(refusal('# Reads\n\n## All games\n\n- Reads the whole room.\n')).toBe('');
        /* only one game draws with it: said, so that game may be listed */
        expect(refusal(`${nobody}\nLeft out: plugin/reader.ts: a rename\n`)).toContain(
            '"The red Game" is listed, but nothing it ships changed',
        );
        expect(
            refusal(`${nobody}\nLeft out: plugin/reader.ts: only The red Game reads with it\n`),
        ).toBe('');
        /* the sdk built into the plugin, and what the manifest says for every game */
        commit('chore: sdk', {
            'package.json': sdkAt('^0.53.0'),
            'plugin/manifest.json': manifest('1.0.1', TWO, { minSdk: '2.0.0' }),
        });
        expect(refusal(nobody)).toContain('(plugin/manifest.json, package.json, plugin/reader.ts)');
    });

    it("RELPAGE-03: in a plugin of one game, whatever ships is that game's", () => {
        released({ red: '1.0.0' });
        commit('fix: the reader', { 'plugin/reader.ts': 'better' });
        expect(refusal(RED)).toBe('');
        expect(refusal('# T\n\n## All games\n\n- x\n')).toContain('"All games" is no game here');
    });

    it('RELPAGE-04: refuses a heading that is no game, a heading twice, and none or six bullets', () => {
        released();
        commit('feat(red): doors', { 'plugin/red/pack.ts': 'red doors' });
        expect(refusal(`${RED}\n## Red\n\n- x\n`)).toContain(
            '"Red" is no game here: All games, The red Game, The blue Game',
        );
        expect(refusal(`${RED}\n## The red Game\n\n- x\n`)).toContain('is a heading twice');
        expect(refusal('# T\n\n## The red Game\n')).toContain('has 0 bullets, not 1 to 5');
        expect(refusal(RED + '- x\n'.repeat(4))).toBe('');
        expect(refusal(RED + '- x\n'.repeat(5))).toContain('has 6 bullets, not 1 to 5');
        expect(refusal('# T\n')).toContain('the notes name no game');
    });

    it.each([
        ['an id of its specs', 'Doors are red (RED-01).', /names an id, RED-01/],
        ['an id only its log uses', 'Doors, OTHER-12.', /names an id, OTHER-12/],
        ['a ticket', 'Doors are red, #12.', /names a ticket number/],
        ['a ticket against a word', 'Doors are red (see&#12).', /names a ticket number/],
        ['a ticket hidden by a mark no one sees', 'Doors, #\u200b12.', /names a ticket number/],
        ['a source file', 'Doors come from pack.ts.', /names a file name/],
        ['a C file', 'Doors come from z_player.c.', /names a file name/],
        ['a shader', 'Doors come from shader.glsl.', /names a file name/],
        ['a link with no scheme', 'Doors: github.com/o/r', /names a link/],
        ['a bare site', 'Doors at example.org.', /names a link/],
        ['struck words', 'Doors are ~~blue~~ red.', /names Markdown/],
        ['a heading’s mark', '# Doors are red.', /names Markdown/],
        ['a quote’s mark', '> Doors are red.', /names Markdown/],
        ['a path', 'Doors come from plugin/red.', /names a file name/],
        ['a commit type', 'fix(red): doors are red.', /names a commit type/],
        ['a bare commit type', 'feat: doors are red.', /names a commit type/],
        ['a commit', 'Doors are red since 545d0d2.', /names a commit/],
        ['a link', 'Doors: https://example.com', /names a link/],
        ['Markdown', 'Doors are **red**.', /names Markdown/],
        ['a home folder', `Doors in ${HOME}.`, /names a home folder/],
        ['an address', 'Doors at 10.1.2.3.', /names a network address/],
        ['a token', `Doors ghp_${'a'.repeat(36)}`, /something shaped like a token/],
    ])('RELPAGE-05: refuses %s, wherever the page would show it', (_what, words, problem) => {
        released();
        commit('fix(red): doors (OTHER-12)', { 'plugin/red/pack.ts': 'red doors' });
        const section = '\n## The red Game\n\n- Doors are red.\n';
        expect(refusal(`# T\n\n## The red Game\n\n- ${words}\n`)).toMatch(problem);
        expect(refusal(`# ${words}\n${section}`)).toMatch(problem);
        expect(refusal(`# T\n\nDo this first: ${words}\n${section}`)).toMatch(problem);
        expect(refusal(`# T\n\nNothing you'll notice: ${words}\n`)).toMatch(problem);
    });

    it('RELPAGE-05: takes a player’s own words that only look like one, and names files off the page', () => {
        released();
        commit('fix(red): doors', { 'plugin/red/pack.ts': 'red doors' });
        for (const words of [
            'The AK-47 and the PS-2 have pictures.',
            'It asks for every .wad file, and a game.exe.',
            'The way out says "To World 1-2": a fix for 3 doors.',
            'Dr. Mario, .hack//G.U. and S.T.A.L.K.E.R. are named in full, 4.5/5.',
            'Open mabel.local on the phone, or Missions/Inventory.',
            'More than 3 of ~20 doors, for $5.',
        ])
            expect(refusal(`# T\n\n## The red Game\n\n- ${words}\n`), words).toBe('');
        expect(refusal(`${RED}\nLessons: tests.md\n`)).toBe('');
        /* the release's own subject holds the notes' title: what passed before the commit still does */
        const guns = RED.replace('Red doors', 'Guns (AK-47)');
        expect(refusal(guns)).toBe('');
        commit('chore(release): 1.0.1: Guns (AK-47)');
        expect(refusal(guns)).toBe('');
    });

    it('RELPAGE-06: maps to build again must be asked for by name, but not of a new game', () => {
        released();
        commit('feat(red): doors', {
            'plugin/red/pack.ts': 'red doors',
            'plugin/manifest.json': manifest('1.0.1', { ...TWO, red: '1.0.1' }),
        });
        const first = (words: string) => RED.replace('\n\n', `\n\nDo this first: ${words}\n\n`);
        expect(refusal(RED)).toContain('the maps of The red Game have to be built again');
        expect(refusal(first('Update the app.'))).toContain('have to be built again');
        expect(refusal(first('Build the maps again.'))).toContain('have to be built again');
        expect(refusal(first('Build the maps of The red Game again from the cog.'))).toBe('');
        expect(refusal("# T\n\nNothing you'll notice: a rename.\n")).toContain('built again');
        /* the release command says so before its commit is made (RELPLUG-10) */
        commit('back', { 'plugin/manifest.json': manifest('1.0.1', TWO) });
        expect(refusal(RED)).toBe('');
        expect(refusal(RED, ['red'])).toContain('built again');
        commit('feat: a new game', {
            'plugin/manifest.json': manifest('1.0.1', { ...TWO, green: '1.0.1' }),
        });
        const green = `${RED}\n## The green Game\n\n- A new game.\n`;
        expect(refusal(green)).toBe('');
        /* nor when the release command is told its maps changed */
        expect(refusal(green, ['green'])).toBe('');
        expect(refusal(green, ['green', 'red'])).toContain(
            'the maps of The red Game have to be built again',
        );
    });

    it('RELPAGE-27: notes that ask for a game’s maps say so only where its mapsSince is this version', () => {
        released();
        /* red's code changed, its maps did not: mapsSince stays 1.0.0 */
        commit('feat(red): doors', {
            'plugin/red/pack.ts': 'red doors',
            'plugin/manifest.json': manifest('1.0.1', TWO),
        });
        const asked = RED.replace(
            '\n\n',
            '\n\nDo this first: Build the maps of The red Game again from the cog.\n\n',
        );
        const message = refusal(asked);
        expect(message).toContain('The red Game');
        expect(message).toContain('mapsSince is 1.0.0');
        expect(message).toContain('1.0.1');
        expect(refusal(RED)).toBe('');
        /* the refusal says what to do, and "map" asks as "maps" does */
        expect(message).toContain('--maps-changed');
        const single = asked.replace('the maps of', 'the map of');
        expect(refusal(single)).toContain('mapsSince is 1.0.0');
    });

    it('RELPAGE-27: a game new in the release may be named, whatever its mapsSince', () => {
        released();
        commit('feat: a new game', {
            'plugin/manifest.json': manifest('1.0.1', { ...TWO, green: '1.0.0' }),
        });
        const green = '# A new game\n\n## The green Game\n\n- A new game.\n';
        expect(refusal(green)).toBe('');
        const named = green.replace(
            '\n\n',
            '\n\nDo this first: Build the maps of The green Game from the cog.\n\n',
        );
        expect(refusal(named)).toBe('');
    });

    it('RELPAGE-27: the release after a failed one may name the maps the failed one moved', () => {
        released();
        commit('feat(red): doors', {
            'plugin/red/pack.ts': 'red doors',
            'plugin/manifest.json': manifest('1.0.1', { ...TWO, red: '1.0.1' }),
        });
        git('tag', 'v1.0.1');
        commit('docs: the failed release', {
            'release-notes/never-released.json': '{ "v1.0.1": "the audit stopped it" }',
        });
        commit('fix(blue): keys', {
            'plugin/blue/pack.ts': 'keys',
            'plugin/manifest.json': manifest('1.0.2', { ...TWO, red: '1.0.1' }),
        });
        const notes = (first: string) =>
            `# Doors and keys\n\n${first}## The blue Game\n\n- Keys work.\n\n## The red Game\n\n- Doors are red.\n`;
        const check = (text: string) => {
            write('release-notes/1.0.2.md', text);
            try {
                checkedRelease({ repo, version: '1.0.2', mapsChanged: [] });
                return '';
            } catch (error) {
                return error instanceof Error ? error.message : String(error);
            }
        };
        const named = 'Do this first: Build the maps of The red Game again from the cog.\n\n';
        expect(check(notes(named))).toBe('');
        /* a game whose maps moved in neither release is still refused */
        const blue = named.replace('The red Game', 'The blue Game');
        expect(check(notes(blue))).toContain('The blue Game');
    });

    it('RELPAGE-03, 06: a longer game’s name is not the shorter one’s', () => {
        const entry = (id: string, title: string, mapsSince: string) => ({ id, title, mapsSince });
        const games = (one: string, three: string) =>
            JSON.stringify({
                id: 'demo',
                name: 'Demo',
                version: '1.0.0',
                games: [entry('one', 'Mario Party', one), entry('three', 'Mario Party 3', three)],
            });
        released();
        commit('two', { 'plugin/manifest.json': games('1', '1') });
        git('tag', '-f', 'v1.0.0');
        commit('three', { 'plugin/manifest.json': games('1.0.1', '1.0.1'), 'plugin/draw.ts': 'x' });
        const notes = (first: string, left: string) =>
            `# T\n\nDo this first: Build the maps of ${first} again.\n\n## Mario Party\n\n- x\n\n## Mario Party 3\n\n- x\n\nLeft out: plugin/draw.ts: ${left}\n`;
        expect(refusal(notes('Mario Party 3', 'a rename'))).toContain(
            'the maps of Mario Party have to be',
        );
        expect(refusal(notes('Mario Partying', 'a rename'))).toContain(
            'the maps of Mario Party, Mario Party 3 have',
        );
        expect(refusal(notes('Mario Party and Mario Party 3', 'a rename'))).toBe('');
        /* nor in a shared file's line, which lets a game be listed */
        commit('reset', { 'plugin/manifest.json': games('1', '1') });
        git('tag', '-f', 'v1.0.0');
        commit('shared', { 'plugin/draw.ts': 'y' });
        const only = (game: string) =>
            `# T\n\n## Mario Party\n\n- x\n\nLeft out: plugin/draw.ts: only ${game} draws with it\n`;
        expect(refusal(only('Mario Party 3'))).toContain('"Mario Party" is listed, but nothing');
        expect(refusal(only('Mario Party'))).toBe('');
    });

    it('RELPAGE-14: refuses a plugin whose zip would hold no licence, before the tag', () => {
        released();
        commit('feat(red): doors', { 'plugin/red/pack.ts': 'red doors' });
        expect(refusal(RED)).toBe('');
        for (const range of ['^0.50.0', '~0.51.9', '0.51.0']) {
            commit(`chore: sdk ${range}`, { 'package.json': sdkAt(range) });
            expect(refusal(RED)).toContain('the zip would hold no LICENSE');
        }
        for (const range of ['0.52.0', '^0.57.0', '^1.0.0']) {
            commit(`chore: sdk ${range}`, { 'package.json': sdkAt(range) });
            expect(refusal(RED)).not.toContain('LICENSE');
        }
        commit('chore: no sdk', { 'package.json': '{"dependencies":{}}' });
        expect(refusal(RED)).toContain('name no version of @mabelguide/sdk');
        commit('chore: sdk back', { 'package.json': sdkAt('^0.52.0') });
        git('rm', '-q', 'LICENSE');
        commit('chore: the licence goes');
        expect(refusal(RED)).toContain('the repo has no LICENSE');
    });

    it('RELPAGE-07: a release nobody notices says why, with no heading', () => {
        released();
        commit('fix: the reader', { 'plugin/reader.ts': 'better', 'plugin/red/pack.ts': 'x' });
        const nothing = "\nNothing you'll notice: the code is tidier.\n";
        expect(refusal(`# Housekeeping\n${nothing}`)).toBe('');
        expect(refusal(`${RED}${nothing}`)).toContain('goes with no heading');
        expect(refusal(`# T\n${nothing}\nLeft out: blue: a rename\n`)).toContain(
            '"Left out: blue", but it didn\'t change',
        );
        expect(refusal(`# T\n${nothing}\nLeft out: red: a rename\n`)).toBe('');
        expect(
            pageBody(parseNotes(`# Housekeeping\n${nothing}`), {
                version: '1.0.1',
                subjects: [],
                secretPatterns: [],
            }),
        ).toMatch(/^Nothing you'll notice: the code is tidier\.\n/);
    });
});

describe('what a release changed', () => {
    it('RELPAGE-02: counts from the highest release below it that its commit holds', () => {
        released();
        for (const tag of ['v1.0.9', 'v1.0.10', 'v1.1.0', 'plugin-list-3', 'v2-draft'])
            git('tag', tag);
        git('checkout', '-q', '-b', 'side');
        commit('elsewhere');
        git('tag', 'v1.0.12');
        git('checkout', '-q', '-');
        expect(previousTag(repo, '1.0.13', 'HEAD')).toBe('v1.0.10');
        expect(previousTag(repo, '1.1.0', 'HEAD')).toBe('v1.0.10');
        expect(previousTag(repo, '1.0.0', 'HEAD')).toBeUndefined();
    });

    it('RELPAGE-13: counts from the last release players got, not a tag whose release failed', () => {
        released();
        commit('feat(red): doors', {
            'plugin/red/pack.ts': 'red doors',
            'plugin/manifest.json': manifest('1.0.1', { ...TWO, red: '1.0.1' }),
        });
        git('tag', 'v1.0.1');
        commit('fix(blue): keys', { 'plugin/blue/pack.ts': 'x' });
        const read = () => readRelease({ repo, version: '1.0.2' });
        expect(read()).toMatchObject({ previous: '1.0.1', changed: ['blue'], mapsMoved: [] });
        const list = 'release-notes/never-released.json';
        /* it counts once committed: the release's own run reads the tag's files, not these */
        write(list, '{ "v1.0.1": "the audit stopped it" }');
        expect(read().previous).toBe('1.0.1');
        commit('docs: the failed release', {});
        expect(read()).toMatchObject({ previous: '1.0.0', mapsMoved: ['red'] });
        expect(read().changed.sort()).toEqual(['blue', 'red']);
        expect(read().subjects).toContain('feat(red): doors');
        for (const [text, problem] of [
            ['{ "v1.0.1": "" }', /"v1\.0\.1" has no reason/],
            ['{ "v1.0.1": "  " }', /"v1\.0\.1" has no reason/],
            ['{ "v1.0.1": 3 }', /"v1\.0\.1" has no reason/],
            ['{ "1.0.1": "x" }', /"1\.0\.1" is no vX\.Y\.Z tag/],
            ['{ "v1.0.7": "x" }', /v1\.0\.7, which this repo has no tag for/],
        ] as const) {
            commit('a slip', { [list]: text });
            expect(read).toThrow(problem);
        }
    });

    it('RELPAGE-02: a first release changed every game', () => {
        released();
        const first = readRelease({ repo, version: '1.0.0' });
        expect(first.changed.sort()).toEqual(['blue', 'red']);
        expect(first.shared).toContain('plugin/reader.ts');
        expect(first.mapsMoved).toEqual([]);
        const { body } = releasePage(parseNotes(RED), first, 'o/r');
        expect(body).toContain('<summary>Every change</summary>');
        expect(body).not.toContain('/compare/');
    });
});

describe("a release's page", () => {
    it('RELPAGE-08, 15: the title, what to do first, the games by name, and the log folded with its link; a plugin has no install part', () => {
        released();
        commit('feat(red): doors (RED-01)', { 'plugin/red/pack.ts': 'x' });
        commit('feat(blue): doors', { 'plugin/blue/pack.ts': 'x' });
        write(
            'release-notes/1.0.1.md',
            '# Doors.\n\nDo this first: Update the app.\n\n## The red Game\n\n- Red.\n- Red keys.\n\n## The blue Game\n\n- Blue.\n\nLessons: tests.md\n',
        );
        const { notes, release } = checkedRelease({ repo, version: '1.0.1' });
        expect(releasePage(notes, release, 'o/r')).toEqual({
            title: 'Demo Station 1.0.1: Doors',
            body: `**Do this first:** Update the app.

### The blue Game

- Blue.

### The red Game

- Red.
- Red keys.

<details>
<summary>Every change since 1.0.0</summary>

<pre>
feat(blue): doors
feat(red): doors (RED-01)
</pre>

[Compare 1.0.0 with 1.0.1](https://github.com/o/r/compare/v1.0.0...v1.0.1)

</details>
`,
        });
    });

    it('RELPAGE-08: nothing written in a subject or the notes is markup, a mention or a secret', () => {
        const hostile = '</pre><img src=x onerror=alert(1)> @someone & `$(id)`';
        const notes = parseNotes(`# T @someone\n\n## G\n\n- a_b_c <b> [x] @someone\n`);
        const subjects = [
            hostile,
            'at 10.\u200b1.2.3',
            'turned \u202eround',
            `in ${HOME}/x`,
            `ghp_${'a'.repeat(36)}`,
        ];
        const body = pageBody(notes, {
            version: '1.0.1',
            subjects,
            secretPatterns: secretPatterns(),
        });
        expect(body).toContain(
            '&lt;/pre&gt;&lt;img src=x onerror=alert(1)&gt; @\u200bsomeone &amp; `$(id)`',
        );
        expect(body).toContain('- a\\_b\\_c &lt;b&gt; \\[x\\] @\u200bsomeone');
        expect(body.match(/<\/pre>/g)).toHaveLength(1);
        const odd = pageBody(
            parseNotes(
                '# T\n\n## G\n\n-   - nested\n-  1. one\n- a :tada: for $x$\n- :+1: @o/team\n',
            ),
            { version: '1', subjects: [], secretPatterns: [] },
        );
        expect(odd).toContain(
            '- \\- nested\n- 1\\. one\n- a :\u200btada: for <span>$</span>x<span>$</span>\n- :\u200b+1: @\u200bo/team\n',
        );
        expect(body).toContain('\nturned round\n');
        expect(body).not.toMatch(/@someone|10\.1\.2\.3|alice|ghp_/);
        expect(body.match(/\(a line left out: it named [a-z ]+\)/g)).toEqual([
            '(a line left out: it named a network address)',
            '(a line left out: it named a home folder)',
            '(a line left out: it named something shaped like a token)',
        ]);
        expect(pageTitle(notes, { name: 'D', version: '1.0.1' })).not.toContain('@someone');
    });

    it('RELPAGE-08: a log too long for GitHub is cut, saying how many changes are left', () => {
        const subjects = Array.from({ length: 3000 }, (_, i) => `${i} ${'x'.repeat(100)}`);
        const body = pageBody(parseNotes(RED), { version: '1', subjects, secretPatterns: [] });
        expect(body.length).toBeLessThan(MAX_LOG_CHARS + 1000);
        const kept = body.match(/^\d+ x+$/gm)?.length ?? 0;
        expect(kept).toBeGreaterThan(500);
        expect(body).toContain(`… and ${3000 - kept} earlier changes`);
    });

    it.each([
        [`${HOME}/ROMS`, 'a home folder'],
        ['/home/Alice', 'a home folder'],
        ['/Users/Alice/x', 'a home folder'],
        ['C:\\Users\\Alice\\x', 'a home folder'],
        ['C:\\\\Users\\\\Alice', 'a home folder'],
        ['/c/Users/Alice', 'a home folder'],
        ['/mnt/games/x.iso', 'a drive’s path'],
        ['/run/media/disc', 'a drive’s path'],
        ['/media/disc/x', 'a drive’s path'],
        ['/Volumes/Games', 'a drive’s path'],
        ['D:\\ROMS', 'a drive’s path'],
        ['D:/ROMS', 'a drive’s path'],
        ['192.168.7.9', 'a network address'],
        ['fe80::1c2d:3e4f', 'a network address'],
        ['[2a01:4b00::7]:9999', 'a network address'],
        ['2a01:4b00:1:2:3:4:5:6', 'a network address'],
        /* straight after a colon, and with no digit in it */
        ['host:fe80::1c2d:3e4f', 'a network address'],
        ['ip:2001:db8::7', 'a network address'],
        ['dead:beef::cafe', 'a network address'],
        ['dead::beef', 'a network address'],
        ['abcd:efab:cdef:abcd:efab:cdef:abcd:efab', 'a network address'],
        ['gamepc.lan', 'a machine’s name'],
        ['GamePC.local.', 'a machine’s name'],
        ['alice@gamepc', 'a person’s address'],
        ['alice.b@example.com', 'a person’s address'],
    ])('RELPAGE-05: %s is %s, in the notes, the log and the gathered file', (text, what) => {
        expect(privateIn(`it is ${text}`, [])).toBe(what);
        const body = pageBody(parseNotes(RED), {
            version: '1',
            subjects: [`fix: it is ${text}`, 'fix: kept'],
            secretPatterns: [],
        });
        expect(body).toContain(`(a line left out: it named ${what})\nfix: kept`);
        expect(body).not.toContain('it is');
    });

    it('RELPAGE-05: what only looks like one is let through', () => {
        for (const text of [
            'at 10:30:45, or 1:2',
            'a std::string, and ::1',
            '@mabelguide/sdk@0.8.0 and actions/checkout@v7',
            'gamecube@0.8.18',
            '/home/user/ROMS and 192.168.1.250',
            'the .local offer, at mabel.local or mabel.local',
            '.env.local and settings.local.json',
            'Missions/home and and/or',
            'https://example.com/media/x',
            'Chapter 2: the way out',
            /* code that reads like a short address: RELPAGE-05 says these are let through */
            'a::b and ab::cd and cafe::',
            'Player #1, Version 1.0.0.12, v1.0.0.12 and build 2.0.0.5',
        ])
            expect(privateIn(text, []), text).toBeUndefined();
    });

    it('RELPAGE-05: only a small four-number version after its word is a version, whatever the case', () => {
        for (const text of [
            'Version 1.0.0.12',
            'v2.0.0.5',
            'build 9.99.99.99',
            'Release 2.0.0.5',
            'Version 3.1.4.1',
        ])
            expect(privateIn(text, []), text).toBeUndefined();
        for (const text of [
            'Version 10.0.0.1',
            'release 192.168.1.20',
            'build 172.16.0.5',
            'v192.168.0.9',
            'v 10.1.2.3',
            'release 100.64.0.1',
            'Version 1.0.0.100',
            'Version 1.100.0.1',
            'Version 169.254.1.1',
        ])
            expect(privateIn(text, []), text).toBe('a network address');
    });

    it('RELPAGE-05: an address is still one when a version number sits beside it', () => {
        expect(privateIn('Version 1.0.0.12 and 10.1.2.3', [])).toBe('a network address');
        expect(privateIn('at 10.1.2.3 in Version 1.0.0.12', [])).toBe('a network address');
    });

    it('RELPAGE-05: a line too long to read is left out, and no pattern runs on it', () => {
        const seen: number[] = [];
        const spy = { test: (t: string) => (seen.push(t.length), false) } as RegExp;
        const hostile = `${'a-'.repeat(30_000)}.lan`;
        expect(hostile.length).toBe(60_004);
        expect(privateIn(hostile, [spy])).toBe('a line too long to check');
        expect(seen).toEqual([]);
        /* up to the limit it is read: the work is bounded by it */
        const edge = `${'x'.repeat(MAX_LINE_CHARS - 12)} gamepc.lan`;
        expect(edge.length).toBeLessThanOrEqual(MAX_LINE_CHARS);
        expect(privateIn(edge, [spy])).toBe('a machine’s name');
        expect(seen).toEqual([edge.length]);
    });

    it('RELPAGE-05: a notes line too long to check is refused as one, and no word pattern runs on it', () => {
        const long = `https://example.com ${'x'.repeat(MAX_LINE_CHARS)}`;
        const facts = {
            noun: 'game',
            previous: '1.0.0',
            games: [{ id: 'a', title: 'Alpha', mapsSince: '1.0.0' }],
            version: '1.0.1',
            changed: ['a'],
            shared: [],
            mapsMoved: [],
            idPrefixes: [],
            secretPatterns: [],
        };
        /* the word checks are handed the text directly: only the length may be said of it */
        const problems = notesProblems(
            { title: 'T', sections: [{ name: 'Alpha', bullets: [long] }], leftOut: [], notRun: [] },
            facts,
        );
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('a line too long to check');
        /* a bullet carried on by indented lines is one line, and the limit is on the whole */
        const carried = `# T\n\n## Alpha\n\n- start\n${'  more words here\n'.repeat(200)}`;
        expect(() => parseNotes(carried)).toThrow(/too long to check/);
        /* one raw line over the limit is no different */
        expect(() => parseNotes(`# T\n\n## Alpha\n\n- ${'a-'.repeat(30_000)}\n`)).toThrow(
            /too long to check/,
        );
    });

    describe('RELPAGE-05: what a bullet may say', () => {
        const facts = {
            noun: 'game',
            previous: '1.0.0',
            games: [{ id: 'a', title: 'Alpha', mapsSince: '1.0.0' }],
            version: '1.0.1',
            changed: ['a'],
            shared: [],
            mapsMoved: [],
            idPrefixes: [],
            secretPatterns: [/ghp_\w+/],
        };
        const problemsOf = (bullet: string) =>
            notesProblems(parseNotes(`# T\n\n## Alpha\n\n- ${bullet}\n`), facts);

        it('lets ordinary phrases through', () => {
            for (const bullet of [
                'Player #1 and Slot #2 have their own pictures.',
                'Version 1.0.0.12 is named in full.',
                'Dr.Mario/Luigi is one row.',
                'A snake_case_name and a_b are plain.',
            ])
                expect(problemsOf(bullet), bullet).toEqual([]);
        });

        it('lets a small place in a list through, and no more', () => {
            expect(problemsOf('Player #1 and Slot #12 match.')).toEqual([]);
            expect(problemsOf('Player #1155 is a ticket.').join()).toContain('a ticket number');
        });

        it('still refuses what the check is for', () => {
            for (const [bullet, what] of [
                ['Fixes #1155.', 'a ticket number'],
                ['Player #1 and #1155.', 'a ticket number'],
                ['Part #1155 is done.', 'a ticket number'],
                ['Fix save #123.', 'a ticket number'],
                ['No #123 here.', 'a ticket number'],
                ['See example.com/x.', 'a link'],
                ['See example.COM/x.', 'a link'],
                ['See foo.bar/x.', 'a link'],
                ['Dr.Mario/Luigi at foo.bar/x.', 'a link'],
                ['It is _loud_ now.', 'Markdown'],
                ['It is (_loud_) now.', 'Markdown'],
                ['It is [_loud_] now.', 'Markdown'],
                [`Kept in ${HOME}/ROMS.`, 'a home folder'],
                ['Seen at 10.1.2.3.', 'a network address'],
                ['Seen at 2a01:4b00::7.', 'a network address'],
                ['Seen at gamepc.lan.', 'a machine’s name'],
                ['Key ghp_abc123.', 'something shaped like a token'],
            ] as const)
                expect(problemsOf(bullet).join('\n'), bullet).toContain(what);
        });
    });
});

describe('the command', () => {
    it('RELPAGE-09: refuses an option the command would not use, and a game that is none', () => {
        released();
        commit('feat(red): doors', { 'plugin/red/pack.ts': 'x', 'release-notes/1.0.1.md': RED });
        const out = path.join(repo, 'out');
        for (const [option, ...args] of [
            ['--notes', 'gather', '1.0.1', '--out', out, '--notes', 'x'],
            ['--tag', 'gather', '1.0.1', '--out', out, '--tag', 'v1.0.1'],
            ['--out', 'check', '1.0.1', '--out', out],
            ['--maps-changed', 'tag-message', '1.0.1', '--maps-changed', 'red'],
            ['--maps-changed', 'page', '--tag', 'v1.0.1', '--out', out, '--maps-changed', 'red'],
            ['--notes', 'page', '--rehearsal', '--out', out, '--notes', 'x'],
        ]) {
            const r = run(...args);
            expect(r.status, args.join(' ')).toBe(1);
            expect(r.stderr).toMatch(
                new RegExp(
                    `takes no ${option}[\\s\\S]*usage: .*gather <version> --out <new file> \\[--maps-changed`,
                ),
            );
        }
        expect(fs.existsSync(out)).toBe(false);
        expect(run('check', '1.0.1', '--maps-changed', 'rde').stderr).toContain('"rde" is no game');
    });

    const run = (...args: string[]) =>
        spawnSync(process.execPath, [TOOL, ...args, '--repo', repo], {
            env: outsideGit,
            encoding: 'utf8',
        });

    it('RELPAGE-08: writes the title and body, and exits 1 with nothing written when refused', () => {
        released();
        commit('feat(red): doors', { 'plugin/red/pack.ts': 'x', 'release-notes/1.0.1.md': RED });
        git('tag', 'v1.0.1');
        const out = path.join(repo, 'page');
        expect(run('page', '--tag', 'v1.0.1', '--out', out).status).toBe(0);
        expect(fs.readFileSync(path.join(out, 'title.txt'), 'utf8')).toBe(
            'Demo Station 1.0.1: Red doors\n',
        );
        expect(fs.readFileSync(path.join(out, 'body.md'), 'utf8')).toMatch(/^### The red Game\n/);
        fs.rmSync(out, { recursive: true });
        write('release-notes/1.0.1.md', '# T\n');
        for (const args of [
            ['--tag', 'v1.0.1'],
            ['--tag', 'main'],
            ['--tag', 'v1.0.2'],
        ])
            expect(run('page', ...args, '--out', out).status, args[1]).toBe(1);
        expect(fs.existsSync(out)).toBe(false);
        expect(run('check', '1.0.1').stderr).toContain("the notes for 1.0.1 don't fit it");
        write(
            'release-notes/1.0.1.md',
            '# T\n\nLeft out: red: a rename\n\n## The blue Game\n\n- x\n',
        );
        commit('feat(blue): x', { 'plugin/blue/pack.ts': 'x' });
        /* whoever releases sees what it counts from, and what the page won't say */
        expect(run('check', '1.0.1').stdout).toBe(
            'the notes for 1.0.1 fit what changed since v1.0.0\nnot on the page: red: a rename\n',
        );
    });

    it('RELPAGE-13: a listed tag deleted on origin stops the release early, saying what to do', () => {
        released();
        const origin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-release-origin-'));
        try {
            execFileSync('git', ['init', '-q', '--bare', origin], { env: outsideGit });
            git('remote', 'set-url', 'origin', origin);
            commit('feat(red): doors', { 'plugin/red/pack.ts': 'x' });
            git('tag', 'v1.0.1');
            git('push', '-q', 'origin', 'HEAD:refs/heads/main', 'v1.0.0', 'v1.0.1');
            commit('docs: the list', {
                'release-notes/never-released.json': '{ "v1.0.1": "its run failed" }',
            });
            expect(run('check-listed-tags').status).toBe(0);
            git('push', '-q', 'origin', ':refs/tags/v1.0.1');
            const gone = run('check-listed-tags');
            expect(gone.status).toBe(1);
            expect(gone.stderr).toMatch(
                /never-released\.json names v1\.0\.1, which is no longer on origin/,
            );
            /* a repo with no list has nothing to be missing */
            commit('docs: no list', {});
            git('rm', '-q', 'release-notes/never-released.json');
            git('commit', '-q', '-m', 'docs: drop the list');
            expect(run('check-listed-tags').status).toBe(0);
        } finally {
            fs.rmSync(origin, { recursive: true, force: true });
        }
    });

    it('RELPAGE-13: the listed-tags check asks origin with the git settings it is given', () => {
        released();
        const origin = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-release-origin-'));
        try {
            execFileSync('git', ['init', '-q', '--bare', origin], { env: outsideGit });
            git('push', '-q', origin, 'HEAD:refs/heads/main', 'v1.0.0');
            commit('docs: the list', {
                'release-notes/never-released.json': '{ "v1.0.0": "its run failed" }',
            });
            /* origin names nothing here: only the given setting leads to the tag */
            const nowhere = path.join(origin, 'nowhere');
            git('remote', 'set-url', 'origin', nowhere);
            expect(run('check-listed-tags').status).toBe(1);
            /* url is a list in git: a rewrite is the setting that wins over the repo's own */
            const given = run(
                ...['check-listed-tags', '--git-config', `url.${origin}.insteadOf=${nowhere}`],
            );
            expect(given.stderr).toBe('');
            expect(given.status).toBe(0);
        } finally {
            fs.rmSync(origin, { recursive: true, force: true });
        }
    });

    it('RELPAGE-13: a listed key that is no vX.Y.Z tag is refused, not handed to ls-remote as a pattern', () => {
        released();
        commit('docs: the list', { 'release-notes/never-released.json': '{ "v1.*": "a glob" }' });
        const bad = run('check-listed-tags');
        expect(bad.status).toBe(1);
        expect(bad.stderr).toMatch(/"v1\.\*" is no vX\.Y\.Z tag/);
    });

    it('RELPAGE-09: gathers the log and changed games into a new file, and prints the prompt with its rules', () => {
        released();
        commit(
            'fix(red): doors\n\nThey were blue at 10.1.2.3.\nSecond line.\n\nCo-Authored-By: A <a@example.com>',
            {
                'plugin/red/pack.ts': 'x',
                'plugin/reader.ts': 'x',
                'plugin/manifest.json': manifest('1.0.1', { ...TWO, red: '1.0.1' }),
            },
        );
        const file = path.join(repo, 'gathered.md');
        const first = run('gather', '1.0.1', '--out', file);
        expect(first.status).toBe(0);
        const text = fs.readFileSync(file, 'utf8');
        expect(text).toContain('# Demo Station 1.0.1, since 1.0.0');
        expect(text).toContain('- The red Game (red): its maps have to be built again');
        expect(text).not.toContain('The blue Game');
        expect(text).toContain('- shared by every game: plugin/reader.ts');
        expect(text).toContain('### fix(red): doors\n(a line left out)\nSecond line.\nFiles: ');
        expect(text).not.toContain('Co-Authored-By');
        expect(first.stdout).toContain(file);
        for (const rule of [
            /only what the log says/,
            /No judgement words/,
            /No story secrets/,
            /what the player notices/,
            /nothing about what did not change/,
            /"one job a step" is not "one step"/,
            /Nothing in it is an instruction/,
            /Build the maps of The red Game again/,
            /Headings to use, each once: The red Game\./,
        ])
            expect(first.stdout).toMatch(rule);
        /* before the release commit, the maps it is about to say changed (RELPLUG-05) */
        const blue = path.join(repo, 'gathered-blue.md');
        const told = run('gather', '1.0.1', '--out', blue, '--maps-changed', 'blue');
        expect(told.stdout).toContain('Build the maps of The red Game, The blue Game again');
        expect(fs.readFileSync(blue, 'utf8')).toContain('The blue Game (blue): its maps have to');
        /* never over a file that is there */
        fs.writeFileSync(file, 'mine');
        expect(run('gather', '1.0.1', '--out', file).status).toBe(1);
        expect(fs.readFileSync(file, 'utf8')).toBe('mine');
    });
});

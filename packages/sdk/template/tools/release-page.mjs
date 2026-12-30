#!/usr/bin/env node
/*
 * A release's page on GitHub, made from `release-notes/<version>.md` and git's log (RELPAGE-01 to
 * 12, `docs/specs/release-page.md` (in the core repo)). What the notes may hold and how they are
 * written out is `release-notes.mjs`; this reads what changed, and is the command:
 *
 *   gather <version> --out <file>   before writing: the log and the changed games into a new
 *                                   file, and a prompt for the model that drafts the notes
 *   check <version> [--maps-changed <game id>]...
 *                                   before tagging: every reason the release would be refused
 *   page --tag <vX.Y.Z> --out <dir> the release workflow: checks, then writes the title and body
 *   page --rehearsal --out <dir>    the core's rehearsal: the same with no tag (UPDATES-28)
 *   tag-message <version>           the core's tag message (git tag -a <tag> -F <file>)
 *
 * Each takes --repo <dir> (this repo), --at <ref> (HEAD: the release's commit) and --notes <file>
 * (the repo's own). It calls no model and nothing on the network.
 *
 * The same file is the core's `tools/release-page.mjs` and the plugin template's; the template
 * test fails when they differ. Node built-ins only.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { notesProblems, pageBody, pageTitle, parseNotes, plainText } from './release-notes.mjs';
import { draftPrompt, gatheredText } from './release-draft.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
/** The core's areas and its name on the page: a plugin has its manifest instead. */
export const AREAS_FILE = 'release-notes/areas.json';
const MANIFEST = 'plugin/manifest.json';
const REHEARSAL = parseNotes("# Rehearsal, not a release\n\nNothing you'll notice: a rehearsal.\n");

export const notesFile = version => `release-notes/${version}.md`;

const git = (repo, ...args) =>
    execFileSync('git', ['-C', repo, '-c', 'core.quotePath=false', ...args], {
        encoding: 'utf8',
        maxBuffer: 1 << 28,
        stdio: ['ignore', 'pipe', 'pipe'],
    });

/* a file at a commit, or undefined where the commit has none (a first release, a new file) */
function fileAt(repo, ref, file) {
    if (!git(repo, 'ls-tree', '--name-only', ref, '--', file).trim()) return undefined;
    return git(repo, 'show', `${ref}:${file}`);
}

const parts = tag => TAG.exec(tag).slice(1).map(Number);
function byVersion(a, b) {
    const [x, y] = [parts(a), parts(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** The release before `version`: the highest vX.Y.Z tag below it that `at` holds, or undefined. */
export function previousTag(repo, version, at) {
    return git(repo, 'tag', '--merged', at, '--list', 'v*')
        .split('\n')
        .filter(t => TAG.test(t) && byVersion(t, `v${version}`) < 0)
        .sort(byVersion)
        .at(-1);
}

/* tests, fixtures and docs run and are read here only; README data (support.json) too */
const NOT_SHIPPED = [
    /\.md$/,
    /\.(?:test|testing|fixtures?|golden)\.[cm]?tsx?$/,
    /(?:^|\/)(?:fixtures|testing)\//,
    /(?:^|\/)(?:fake-[\w-]+|[\w-]+-fixture)\.ts$/,
    /(?:^|\/)support\.json$/,
    /^src\/tools\//,
];
/** Whether a changed file of a plugin repo reaches the player: `plugin/` and `src/`, less the above. */
export const isShipped = file =>
    /^(?:plugin|src)\//.test(file) && !NOT_SHIPPED.some(shape => shape.test(file));

const gameOf = (file, games) => {
    const own = /^plugin\/(?:registry\/games\/)?([^/]+)\//.exec(file)?.[1];
    return games.find(g => g.id === own)?.id;
};

/* the core's updater takes no longer notes than this (update-signing.mjs, UPDATES-05) */
const MAX_TAG_CHARS = 4000;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* a manifest's changes by game; everything but the version and the games is every game's */
function manifestChanges(before, after) {
    const of = (manifest, id) => manifest.games.find(g => g.id === id);
    const games = [...after.games, ...before.games.filter(g => !of(after, g.id))];
    const rest = ({ version: _version, games: _games, ...other }) => other;
    return {
        games: games.map(({ id, title }) => ({ id, title })),
        changed: games.map(g => g.id).filter(id => !same(of(before, id), of(after, id))),
        /* a game new in this release has no maps built anywhere yet */
        mapsMoved: after.games
            .filter(g => of(before, g.id) && of(before, g.id).mapsSince !== g.mapsSince)
            .map(g => g.id),
        everyGame: !same(rest(before), rest(after)),
    };
}

const dependenciesAt = (repo, ref) =>
    ref ? JSON.parse(fileAt(repo, ref, 'package.json') ?? '{}').dependencies : undefined;

/* what a plugin's release changed: its manifest by content, the rest by path */
function pluginChanges({ repo, at, previous, files }) {
    const manifest = JSON.parse(fileAt(repo, at, MANIFEST));
    const was = previous && fileAt(repo, previous, MANIFEST);
    const { games, changed, mapsMoved, everyGame } = manifestChanges(
        was ? JSON.parse(was) : { games: [] },
        manifest,
    );
    const ids = new Set(changed);
    const shared = everyGame ? [MANIFEST] : [];
    /* the sdk is built into the plugin's own code */
    if (!same(dependenciesAt(repo, previous), dependenciesAt(repo, at)))
        shared.push('package.json');
    for (const file of files.filter(f => isShipped(f) && f !== MANIFEST)) {
        const game = gameOf(file, games);
        if (game) ids.add(game);
        else shared.push(file);
    }
    /* one game: whatever ships is that game's */
    const [only] = games;
    const single = games.length === 1;
    if (single && shared.length) ids.add(only.id);
    return {
        name: manifest.name,
        noun: 'game',
        every: !single,
        games,
        changed: [...ids],
        shared: single ? [] : shared,
        mapsMoved,
    };
}

/* what a core release changed: its areas by the folders each names; other files ask for nothing */
function coreChanges({ repo, files }) {
    const { name, areas } = JSON.parse(fs.readFileSync(path.join(repo, AREAS_FILE), 'utf8'));
    const counts = files.filter(f => !NOT_SHIPPED.some(shape => shape.test(f)));
    return {
        name,
        noun: 'area',
        every: false,
        maxTagChars: MAX_TAG_CHARS,
        games: areas.map(({ id, title }) => ({ id, title })),
        changed: areas
            .filter(a => a.paths.some(p => counts.some(f => f.startsWith(p))))
            .map(a => a.id),
        shared: [],
        mapsMoved: [],
    };
}

/** The token shapes of `secret-patterns.ere`, as `secret-check.sh` reads them: one a line. */
export const secretPatterns = () =>
    fs
        .readFileSync(path.join(HERE, 'secret-patterns.ere'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(line => new RegExp(line));

/* the prefixes of the ids this repo's criteria and commit subjects use */
function idPrefixes(repo, subjects) {
    const dir = path.join(repo, 'docs/specs');
    /* expected: a plugin repo may have no specs of its own yet */
    const specs = fs.existsSync(dir)
        ? fs
              .readdirSync(dir)
              .filter(f => f.endsWith('.md'))
              .map(f => fs.readFileSync(path.join(dir, f), 'utf8'))
        : [];
    const ids = [
        ...specs.flatMap(text => [...text.matchAll(/\*\*([A-Z][A-Z0-9]+)-\d+\*\*/g)]),
        ...subjects.flatMap(s => [...s.matchAll(/[(,] ?([A-Z][A-Z0-9]+)-\d+(?=[),]| to )/g)]),
    ];
    return [...new Set(ids.map(m => m[1]))];
}

/* the release's commits, newest first, merges left out: `{ subject, body, files }` */
function commitsOf(repo, range) {
    return git(repo, 'log', '--no-merges', '--name-only', '--format=%x1e%s%x1f%b%x1f', range)
        .split('\x1e')
        .slice(1)
        .map(entry => {
            const [subject, body, files] = entry.split('\x1f');
            return {
                subject,
                body: body.replace(/^(?:Co-Authored-By|Signed-off-by): .*$/gim, '').trim(),
                files: files.split('\n').filter(Boolean),
            };
        });
}

/* the tree of no files, so a first release's changes are all its files */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** Everything a release changed, as `notesProblems` and `pageBody` take it, read at `at`. */
export function readRelease({ repo, version, at = 'HEAD' }) {
    if (!TAG.test(`v${version}`)) throw new Error(`"${version}" is not a X.Y.Z version`);
    const previous = previousTag(repo, version, at);
    const files = git(
        repo,
        ...['diff', '--name-only', '--no-renames', '-z', previous ?? EMPTY_TREE, at],
    )
        .split('\0')
        .filter(Boolean);
    const commits = commitsOf(repo, previous ? `${previous}..${at}` : at);
    const subjects = commits.map(c => c.subject);
    const isPlugin = fileAt(repo, at, MANIFEST) !== undefined;
    return {
        version,
        previous: previous?.slice(1),
        commits,
        subjects,
        secretPatterns: secretPatterns(),
        idPrefixes: idPrefixes(repo, subjects),
        ...(isPlugin ? pluginChanges({ repo, at, previous, files }) : coreChanges({ repo, files })),
    };
}

/* `owner/name`, from the clone's origin, which a workflow's checkout sets too */
function slugOf(repo) {
    const url = git(repo, 'remote', 'get-url', 'origin').trim();
    const named = url
        .replace(/\/+$/, '')
        .replace(/\.git$/, '')
        .split(/[/:]/)
        .slice(-2)
        .join('/');
    if (!/^[\w.-]+\/[\w.-]+$/.test(named)) throw new Error(`origin "${url}" names no owner/name`);
    return named;
}

/** The page: `{ title, body }`. */
export function releasePage(notes, release, slug) {
    const { previous, version } = release;
    const compareUrl = previous && `https://github.com/${slug}/compare/v${previous}...v${version}`;
    return { title: pageTitle(notes, release), body: pageBody(notes, { ...release, compareUrl }) };
}

function readNotes(repo, version, file = path.join(repo, notesFile(version))) {
    if (!fs.existsSync(file))
        throw new Error(
            `${version} has no notes: write ${notesFile(version)} before the tag ` +
                `(node tools/release-page.mjs gather ${version} --out <new file> gives what to write from)`,
        );
    return parseNotes(fs.readFileSync(file, 'utf8'));
}

/** The notes of a release and what it changed; throws every reason they don't fit, at once. */
export function checkedRelease({ repo, version, at, notes: file, mapsChanged = [] }) {
    const notes = readNotes(repo, version, file);
    const release = readRelease({ repo, version, at });
    /* maps the release command is about to say changed: its commit isn't made yet (RELPLUG-05) */
    for (const id of mapsChanged) {
        if (!release.mapsMoved.includes(id)) release.mapsMoved.push(id);
        if (!release.changed.includes(id)) release.changed.push(id);
    }
    const problems = notesProblems(notes, release);
    if (problems.length)
        throw new Error(`the notes for ${version} don't fit it:\n- ${problems.join('\n- ')}`);
    return { notes, release };
}

/* A rehearsal reads the next release's own notes once they and the version bump are in; until then
 * the version is one already out, and it makes a page of the changes since with stand-in words. */
function rehearsal(repo) {
    const { version } = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
    const tagged = git(repo, 'tag', '--list', `v${version}`).trim() !== '';
    if (!tagged && fs.existsSync(path.join(repo, notesFile(version))))
        return checkedRelease({ repo, version });
    const [major, minor, patch] = version.split('.').map(Number);
    const next = `${major}.${minor}.${patch + 1}`;
    return { notes: REHEARSAL, release: readRelease({ repo, version: next }) };
}

function writePage(repo, options) {
    const tag = options.tag;
    if (!options.out || Boolean(tag) === Boolean(options.rehearsal)) throw new Error(USAGE);
    if (tag && !TAG.test(tag)) throw new Error(`the tag ${tag} isn't vX.Y.Z`);
    const { notes, release } = tag
        ? checkedRelease({ ...options, repo, version: tag.slice(1) })
        : rehearsal(repo);
    const { title, body } = releasePage(notes, release, slugOf(repo));
    fs.mkdirSync(options.out, { recursive: true });
    fs.writeFileSync(path.join(options.out, 'title.txt'), `${title}\n`);
    fs.writeFileSync(path.join(options.out, 'body.md'), body);
    console.log(`${title}\n\n${body}`);
}

function gather(repo, version, options) {
    if (!options.out) throw new Error(USAGE);
    const release = readRelease({ repo, version, at: options.at });
    /* a new file: the one there may be another agent's */
    fs.writeFileSync(options.out, gatheredText(release), { flag: 'wx' });
    console.log(draftPrompt(release, path.resolve(options.out)));
}

const USAGE =
    'usage: release-page.mjs gather <version> --out <new file> | check <version> [--maps-changed <game id>]... | ' +
    'page (--tag <vX.Y.Z> | --rehearsal) --out <dir> | tag-message <version>  [--repo <dir>] [--at <ref>] [--notes <file>]';

function main(argv) {
    const value = { type: 'string' };
    const { values, positionals } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            repo: value,
            at: value,
            notes: value,
            out: value,
            tag: value,
            rehearsal: { type: 'boolean' },
            'maps-changed': { type: 'string', multiple: true },
        },
    });
    const repo = path.resolve(values.repo ?? path.join(HERE, '..'));
    const [command, version] = positionals;
    if (command === 'page' && !version) return writePage(repo, values);
    if (!version || positionals.length !== 2) throw new Error(USAGE);
    const options = { ...values, repo, version, mapsChanged: values['maps-changed'] };
    if (command === 'gather') return gather(repo, version, values);
    if (command === 'check') {
        checkedRelease(options);
        return console.log(`the notes for ${version} fit what it changed`);
    }
    if (command === 'tag-message')
        return process.stdout.write(plainText(checkedRelease(options).notes));
    throw new Error(USAGE);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main(process.argv.slice(2));
    } catch (e) {
        /* Reported: the command's own message, and an exit the workflow stops on. */
        console.error(`release-page: ${e instanceof Error ? e.message : String(e)}`);
        process.exit(1);
    }
}

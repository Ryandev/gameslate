#!/usr/bin/env node
/*
 * A release's page on GitHub, made from `release-notes/<version>.md` and git's log (RELPAGE-01 to
 * 15, `docs/specs/release-page.md` (in the core repo)). What the notes may hold and how they are
 * written out is `release-notes.mjs`; this reads what changed, and is the command:
 *
 *   gather <version> --out <file> [--maps-changed <game id>]...
 *                                   before writing: the log and the changed games into a new
 *                                   file, and a prompt for the model that drafts the notes
 *   check <version> [--maps-changed <game id>]...
 *                                   before tagging: every reason the release would be refused
 *   page --tag <vX.Y.Z> --out <dir> the release workflow: checks, then writes the title and body
 *   page --rehearsal --out <dir>    the core's rehearsal: the same with no tag (UPDATES-28)
 *   tag-message <version>           the core's tag message (git tag -a <tag> -F <file>)
 *   check-listed-tags               every tag never-released.json names is still on origin (the one
 *                                   command that asks the network)
 *
 * Each takes --repo <dir> (this repo) and, but for a rehearsal, --at <ref> (HEAD: the release's
 * commit); check, page --tag and tag-message take --notes <file> (the repo's own). It calls no model, and only `check-listed-tags` asks the network.
 *
 * The same file is the core's `tools/release-page.mjs` and the plugin template's; the template
 * test fails when they differ. Node built-ins only.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
    EVERY_GAME,
    installWays,
    notesProblems,
    pageBody,
    pageTitle,
    parseNotes,
    plainText,
} from './release-notes.mjs';
import { draftPrompt, gatheredText } from './release-draft.mjs';
import { requireGatedTests } from './gated-tests.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
/** The core's areas and its name on the page: a plugin has its manifest instead. */
export const AREAS_FILE = 'release-notes/areas.json';
export const MANIFEST = 'plugin/manifest.json';
/** Tags whose release failed, so nobody got them, each with why: `{ "v1.2.3": "…" }` (RELPAGE-13). */
export const NEVER_RELEASED = 'release-notes/never-released.json';
/** The core's download button on its page, linked at the release's own tag (RELPAGE-15). */
export const DOWNLOAD_PICTURE = 'docs/pictures/download-windows.png';
const REHEARSAL = parseNotes("# Rehearsal, not a release\n\nNothing you'll notice: a rehearsal.\n");

export const notesFile = version => `release-notes/${version}.md`;

export const git = (repo, ...args) =>
    execFileSync('git', ['-C', repo, '-c', 'core.quotePath=false', ...args], {
        encoding: 'utf8',
        maxBuffer: 1 << 28,
        stdio: ['ignore', 'pipe', 'pipe'],
    });

export const holds = (repo, ref, file) =>
    git(repo, 'ls-tree', '--name-only', ref, '--', file).trim() !== '';

/* a file at a commit, or undefined where the commit has none (a first release, a new file) */
export function fileAt(repo, ref, file) {
    if (!holds(repo, ref, file)) return undefined;
    return git(repo, 'show', `${ref}:${file}`);
}

const parts = tag => TAG.exec(tag).slice(1).map(Number);
function byVersion(a, b) {
    const [x, y] = [parts(a), parts(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/* as committed at `at`, which is what the release's own run reads */
export function neverReleased(repo, at) {
    /* expected: a repo whose every tag was released has no list */
    const list = JSON.parse(fileAt(repo, at, NEVER_RELEASED) ?? '{}');
    const tags = Object.keys(list);
    for (const tag of tags) {
        if (!TAG.test(tag)) throw new Error(`${NEVER_RELEASED}: "${tag}" is no vX.Y.Z tag`);
        if (typeof list[tag] !== 'string' || !list[tag].trim())
            throw new Error(
                `${NEVER_RELEASED}: "${tag}" has no reason: say why its release failed`,
            );
        if (!git(repo, 'tag', '--list', tag).trim())
            throw new Error(`${NEVER_RELEASED} names ${tag}, which this repo has no tag for`);
    }
    return tags;
}

/**
 * Throws when a tag the list names is no longer on origin: the release's own run checks out what
 * origin has and would refuse it then, after the tag was pushed (RELPAGE-13). Needs the network.
 */
export function checkListedTags(repo, at = 'HEAD', gitConfig = []) {
    const list = JSON.parse(fileAt(repo, at, NEVER_RELEASED) ?? '{}');
    /* a key is a ref name for ls-remote, which reads "v1.*" as a pattern: only a real tag goes */
    for (const tag of Object.keys(list))
        if (!TAG.test(tag)) throw new Error(`${NEVER_RELEASED}: "${tag}" is no vX.Y.Z tag`);
    /* the caller's own login (`yarn release-plugins` gives the one its pull and push use), and
     * never a prompt nobody sees */
    const settings = gitConfig.flatMap(setting => ['-c', setting]);
    for (const tag of Object.keys(list)) {
        const found = execFileSync(
            'git',
            ['-C', repo, ...settings, 'ls-remote', '--tags', 'origin', `refs/tags/${tag}`],
            {
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
                env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
            },
        );
        if (!found.trim())
            throw new Error(
                `${NEVER_RELEASED} names ${tag}, which is no longer on origin: a tag deleted there needs no entry, so remove it from the list (and commit) before releasing`,
            );
    }
}

/** The release before `version`: the highest vX.Y.Z tag below it that `at` holds and players
 * got, or undefined. */
export function previousTag(repo, version, at) {
    const failed = neverReleased(repo, at);
    return git(repo, 'tag', '--merged', at, '--list', 'v*')
        .split('\n')
        .filter(t => TAG.test(t) && byVersion(t, `v${version}`) < 0 && !failed.includes(t))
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
        games: games.map(({ id, title, mapsSince }) => ({ id, title, mapsSince })),
        changed: games.map(g => g.id).filter(id => !same(of(before, id), of(after, id))),
        /* a game new in this release has no maps built anywhere yet */
        mapsMoved: after.games
            .filter(g => of(before, g.id) && of(before, g.id).mapsSince !== g.mapsSince)
            .map(g => g.id),
        newGames: after.games.filter(g => !of(before, g.id)).map(g => g.id),
        everyGame: !same(rest(before), rest(after)),
    };
}

const dependenciesAt = (repo, ref) =>
    ref ? JSON.parse(fileAt(repo, ref, 'package.json') ?? '{}').dependencies : undefined;

/* what a plugin's release changed: its manifest by content, the rest by path */
function pluginChanges({ repo, at, previous, files }) {
    const manifest = JSON.parse(fileAt(repo, at, MANIFEST));
    const was = previous && fileAt(repo, previous, MANIFEST);
    const { games, changed, mapsMoved, newGames, everyGame } = manifestChanges(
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
        every: single ? undefined : EVERY_GAME,
        games,
        changed: [...ids],
        shared: single ? [] : shared,
        mapsMoved,
        newGames,
    };
}

/* what a player's copy of the core is made of: not the developer tools, nor a new plugin's files */
const inCore = file =>
    /^(?:packages\/(?!drive\/|sdk\/template\/)|deploy\/)/.test(file) &&
    !NOT_SHIPPED.some(shape => shape.test(file));

/* what a core release changed: its areas by the folders each names. A file outside them all lets
 * the general heading be there, and never asks for it */
function coreChanges({ repo, files }) {
    const { name, areas } = JSON.parse(fs.readFileSync(path.join(repo, AREAS_FILE), 'utf8'));
    const counts = files.filter(inCore);
    const inArea = file => areas.some(a => a.paths.some(p => file.startsWith(p)));
    return {
        name,
        installs: true,
        noun: 'area',
        every: counts.every(inArea) ? undefined : `Everywhere in ${name}`,
        maxTagChars: MAX_TAG_CHARS,
        games: areas.map(({ id, title }) => ({ id, title })),
        changed: areas
            .filter(a => a.paths.some(p => counts.some(f => f.startsWith(p))))
            .map(a => a.id),
        shared: [],
        mapsMoved: [],
        newGames: [],
    };
}

/** The token shapes of `secret-patterns.ere`, as `secret-check.sh` reads them: one a line. */
export const secretPatterns = () =>
    fs
        .readFileSync(path.join(HERE, 'secret-patterns.ere'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(line => new RegExp(line));

/* the prefixes of the ids this repo's criteria and commit subjects use; a release's own subject
 * holds its notes' title, whose words aren't ids */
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
        ...subjects
            .filter(s => !s.startsWith('chore(release)'))
            .flatMap(s => [...s.matchAll(/[(,] ?([A-Z][A-Z0-9]+)-\d+(?=[),]| to )/g)]),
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

/* maps the release command is about to say changed: its commit isn't made yet (RELPLUG-05) */
function withMapsChanged(release, ids) {
    const { games, newGames, changed, mapsMoved } = release;
    const none = ids.find(id => !games.some(g => g.id === id));
    if (none !== undefined) throw new Error(`--maps-changed: "${none}" is no ${release.noun} here`);
    /* nobody has built a new game's maps */
    const moved = ids.filter(id => !newGames.includes(id));
    return {
        ...release,
        games: games.map(g => (moved.includes(g.id) ? { ...g, mapsSince: release.version } : g)),
        changed: [...new Set([...changed, ...ids])],
        mapsMoved: [...new Set([...mapsMoved, ...moved])],
    };
}

/** Everything a release changed, as `notesProblems` and `pageBody` take it, read at `at`. */
export function readRelease({ repo, version, at = 'HEAD', mapsChanged = [] }) {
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
    const release = {
        version,
        previous: previous?.slice(1),
        commits,
        subjects,
        secretPatterns: secretPatterns(),
        idPrefixes: idPrefixes(repo, subjects),
        ...(isPlugin ? pluginChanges({ repo, at, previous, files }) : coreChanges({ repo, files })),
    };
    return withMapsChanged(release, mapsChanged);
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

/** The page: `{ title, body }`. `pictureAt` is the tag or commit its button's picture is linked at. */
export function releasePage(notes, release, slug, pictureAt = `v${release.version}`) {
    const { previous, version } = release;
    const compareUrl = previous && `https://github.com/${slug}/compare/v${previous}...v${version}`;
    const install = release.installs && {
        ...installWays({ slug, version }),
        pictureUrl: `https://raw.githubusercontent.com/${slug}/${pictureAt}/${DOWNLOAD_PICTURE}`,
    };
    return {
        title: pageTitle(notes, release),
        body: pageBody(notes, { ...release, compareUrl, install }),
    };
}

/* the page of a release being made: its own commit holds the picture, or the button would be broken */
export function requirePicture(repo, release, at = 'HEAD') {
    if (release.installs && !holds(repo, at, DOWNLOAD_PICTURE))
        throw new Error(`${at} has no ${DOWNLOAD_PICTURE}, which the page's button is drawn from`);
}

function readNotes(repo, version, file = path.join(repo, notesFile(version))) {
    if (!fs.existsSync(file))
        throw new Error(
            `${version} has no notes: write ${notesFile(version)} before the tag ` +
                `(node tools/release-page.mjs gather ${version} --out <new file> gives what to write from)`,
        );
    return parseNotes(fs.readFileSync(file, 'utf8'));
}

/* the sdk whose build first puts the repo's LICENSE in the zip */
const LICENCE_SDK = [0, 52, 0];

const olderThan = (a, b) => {
    const i = a.findIndex((n, k) => n !== b[k]);
    return i !== -1 && a[i] < b[i];
};

/** Throws when a plugin's zip would hold no licence, which the core refuses to pin (LICENCE-05): found
 * before the tag, while nobody has the release (RELPAGE-14). */
function requireLicence(repo, at = 'HEAD') {
    if (fileAt(repo, at, MANIFEST) === undefined) return;
    if (fileAt(repo, at, 'LICENSE') === undefined)
        throw new Error('the repo has no LICENSE, which its zip must hold: add it');
    const range = dependenciesAt(repo, at)?.['@mabelguide/sdk'];
    const least = /(\d+)\.(\d+)\.(\d+)/
        .exec(range ?? '')
        ?.slice(1)
        .map(Number);
    if (!least)
        throw new Error(
            `package.json's dependencies name no version of @mabelguide/sdk ("${range}")`,
        );
    if (olderThan(least, LICENCE_SDK))
        throw new Error(
            `the zip would hold no LICENSE, and the core refuses to pin it: @mabelguide/sdk is ${range}, move it to ${LICENCE_SDK.join('.')} or later`,
        );
}

/** The notes of a release and what it changed; throws every reason they don't fit, at once. */
export function checkedRelease({ repo, version, at, notes: file, text, mapsChanged }) {
    requireLicence(repo, at);
    const notes = text === undefined ? readNotes(repo, version, file) : parseNotes(text);
    const release = readRelease({ repo, version, at, mapsChanged });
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
    requirePicture(repo, release, options.at);
    const { title, body } = releasePage(notes, release, slugOf(repo));
    fs.mkdirSync(options.out, { recursive: true });
    fs.writeFileSync(path.join(options.out, 'title.txt'), `${title}\n`);
    fs.writeFileSync(path.join(options.out, 'body.md'), body);
    console.log(`${title}\n\n${body}`);
}

function gather(options) {
    if (!options.out) throw new Error(USAGE);
    const release = readRelease(options);
    /* a new file: the one there may be another agent's */
    fs.writeFileSync(options.out, gatheredText(release), { flag: 'wx' });
    console.log(draftPrompt(release, path.resolve(options.out)));
}

const USAGE =
    'usage: release-page.mjs gather <version> --out <new file> [--maps-changed <game id>]... | check <version> [--maps-changed <game id>]... | ' +
    'page (--tag <vX.Y.Z> | --rehearsal) --out <dir> | tag-message <version> | check-listed-tags [--git-config <key=value>]...  [--repo <dir>] [--at <ref>] [--notes <file>]';

/* an option a command ignored would read as heard */
const TAKES = {
    gather: ['at', 'out', 'maps-changed'],
    check: ['at', 'notes', 'maps-changed'],
    'page --tag': ['at', 'notes', 'tag', 'out'],
    'page --rehearsal': ['rehearsal', 'out'],
    'check-listed-tags': ['at', 'git-config'],
    'tag-message': ['at', 'notes'],
};
function refuseUnused(command, values) {
    const name = command === 'page' ? `page --${values.rehearsal ? 'rehearsal' : 'tag'}` : command;
    const takes = TAKES[name];
    if (!takes) throw new Error(USAGE);
    const unused = Object.keys(values).find(o => o !== 'repo' && !takes.includes(o));
    if (unused) throw new Error(`${name} takes no --${unused}. ${USAGE}`);
}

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
            'git-config': { type: 'string', multiple: true },
        },
    });
    const repo = path.resolve(values.repo ?? path.join(HERE, '..'));
    const [command, version] = positionals;
    refuseUnused(command, values);
    if (command === 'page' && !version) return writePage(repo, values);
    if (command === 'check-listed-tags' && positionals.length === 1)
        return checkListedTags(repo, values.at, values['git-config']);
    if (!version || positionals.length !== 2) throw new Error(USAGE);
    const options = { ...values, repo, version, mapsChanged: values['maps-changed'] };
    if (command === 'gather') return gather(options);
    if (command === 'check') {
        const { notes, release } = checkedRelease(options);
        requirePicture(repo, release, options.at);
        requireGatedTests({ repo, at: options.at, notes, release });
        const since = release.previous ? `since v${release.previous}` : 'in a first release';
        console.log(`the notes for ${version} fit what changed ${since}`);
        for (const { names, why } of notes.leftOut)
            console.log(`not on the page: ${names.join(', ')}: ${why}`);
        return undefined;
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

#!/usr/bin/env node
/*
 * Releases plugin repos and pins them in the core, in one command. It refuses to start while
 * the core's lock or manifest copies have uncommitted changes (pinsInProgress). For each named
 * plugin, in the order given, in its repo beside the core's main checkout (`../<repo name>` from
 * plugins.lock.json, also when run from a worktree; or the folder under the repo's other prefix,
 * when its origin is that repo, `plugin-repo-names.mjs`): pulls,
 * installs, bumps the patch version in `package.json` and `plugin/manifest.json`, commits them with
 * the release's notes (`release-plugins-notes.mjs`) through `check-and-commit`, tags `vX.Y.Z`,
 * pushes, and waits for the tag's `release.yml` run to succeed. Then it pins every release with `pin-plugin.mjs`, builds the core and runs
 * `yarn ui:demo` on the pins (the hook refuses pins the demo hasn't passed on, demo-stamp.mjs),
 * and commits the pins through `check-and-commit`. It stops at the first step that fails,
 * saying what was released and how to pin it. Once the releases are out it has the website look for them
 * (docs/specs/site.md, SITE-54). It doesn't push the core, verify or deploy: `yarn verify && yarn deploy:chimeraos` stay separate, the deploy with its own guard.
 *
 * Why: on 2026-12-16 the chain was typed by hand about eight times, and a pin loop over
 * "id version" pairs under zsh passed a pair as one word (testing.md).
 *
 * When a release's asset code differs from the pinned one's, every game of the plugin must be
 * declared with `--maps <id>/<game>=changed|same` (maps changed, or maps the same): `changed` sets
 * the game's `mapsSince` to the new version, so players are asked to rebuild that game's maps and
 * no other's (docs/specs/release-plugins.md, RELPLUG-03 to 05).
 *
 *   yarn release-plugins --summary "<what the pins bring>" [--trailer "<line>"]... <id>...
 *   e.g. yarn release-plugins --summary "rewards on their own line" \
 *            --trailer "Co-Authored-By: …" gamecube ps1
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIRST_HINT, lockEntry } from './pin-plugin.mjs';
import { NEVER_RELEASED, notesFile } from './release-page.mjs';
import { PUSH_AUTH, checkFirst, checkNotes, releaseSubject } from './release-plugins-notes.mjs';
import {
    INDEX_PATH,
    addFirst,
    checkFirstManifest,
    pinAndCheckMaps,
    pinWordsOf,
    sayHandLines,
    withFirsts,
} from './release-plugins-pins.mjs';
import { followReleases } from './release-plugins-site.mjs';
import { folderNamesOf, repoOfOrigin, sameRepoName } from './plugin-repo-names.mjs';
import { commitRelease } from './release-plugins-commit.mjs';
import {
    checkMapsAgainstManifest,
    checkMapsNames,
    parseMapsDeclaration,
    withMapsSince,
} from './release-maps.mjs';

export { mapsDeclarationProblem, withMapsSince } from './release-maps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const PLUGIN_ID = /^[a-z0-9][a-z0-9-]*$/;
const VERSIONED_FILES = ['package.json', 'plugin/manifest.json'];
/* the release workflow builds, audits and uploads in about 3 minutes; 30 leaves room for a queue */
export const RELEASE_WAIT_MS = 30 * 60 * 1000;
export const POLL_MS = 15 * 1000;
const USAGE =
    'usage: release-plugins [--remote] --summary "<text>" [--trailer "<line>"]... [--maps <id>/<game>=changed|same]... [--first <id>=<owner>/<repo>]... <id>...';

/** `{ releases: [{ id }], summary, trailers, maps }` from the command line; throws on a bad
 * one. `maps` is `[{ id, game, changed }]`, from `--maps <id>/<game>=changed|same` (RELPLUG-03). */
export function parseArgs(argv) {
    const releases = [];
    const trailers = [];
    const maps = [];
    const firsts = new Map();
    let summary;
    let remote = false;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        /* the demo on the pins and the pin commit's check run on the gaming PC (docs/remote-check.md) */
        if (arg === '--remote') {
            remote = true;
            continue;
        }
        if (arg === '--maps') {
            maps.push(parseMapsDeclaration(argv[++i], USAGE));
            continue;
        }
        if (arg === '--first') {
            addFirst(firsts, argv[++i] ?? '', USAGE);
            continue;
        }
        if (arg === '--summary' || arg === '--trailer') {
            const value = argv[++i];
            if (!value) throw new Error(`${arg} needs a value. ${USAGE}`);
            if (arg === '--summary') summary = value;
            else trailers.push(value);
            continue;
        }
        if (!PLUGIN_ID.test(arg))
            throw new Error(
                `"${arg}" is not a plugin's id. Its notes go in its own repo, ${notesFile('<version>')}. ${USAGE}`,
            );
        if (releases.some(r => r.id === arg)) throw new Error(`"${arg}" is named twice`);
        releases.push({ id: arg });
    }
    if (!releases.length) throw new Error(`name at least one plugin. ${USAGE}`);
    checkSummary(summary);
    checkMapsNames(maps, releases, USAGE);
    return { releases: withFirsts(releases, firsts, USAGE), summary, trailers, maps, remote };
}

/* the pin commit's note: given, and not the subject over again (RELPLUG-02) */
function checkSummary(summary) {
    if (!summary) throw new Error(`--summary is required (the pin commit's note). ${USAGE}`);
    if (/^(pin |chore\()/i.test(summary.trim()))
        throw new Error(
            `--summary "${summary}" repeats the pin commit's subject. The subject is made here ` +
                '("chore(plugins): pin <id> <version> (<summary>)"); the summary is only the note ' +
                `in the brackets, what the pins bring. ${USAGE}`,
        );
}

/** Throws unless every release's id is in the lock (the lock's id, not the repo's name), or is a
 * first release the lock doesn't hold (RELPLUG-13). */
export function checkReleaseIds({ releases }, lock) {
    for (const { id, first } of releases) {
        if (first === undefined) lockEntry(lock, id, FIRST_HINT);
        else if (lock.plugins.some(pin => pin.id === id))
            throw new Error(`"${id}" is already in plugins.lock.json: release it without --first`);
    }
}

/** Set on the re-run under wait-for-quiet, so arguments are checked once, before the wait. */
export const VALIDATED_ENV = 'MABEL_RELEASE_ARGS_CHECKED';

/** The next patch version: 0.8.18 → 0.8.19. */
export function nextPatch(version) {
    const m = VERSION.exec(version);
    if (!m) throw new Error(`"${version}" is not a X.Y.Z version`);
    return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

/** `text` with its one `"version": "<from>"` set to `to`, formatting kept; throws otherwise. */
export function withVersion(text, from, to, file) {
    const field = `"version": "${from}"`;
    const count = text.split(field).length - 1;
    if (count !== 1) throw new Error(`${file} has ${count} ${field} lines, not one`);
    return text.replace(field, `"version": "${to}"`);
}

/** A commit message: subject, then the trailers after a blank line. */
export const commitMessage = (subject, trailers) =>
    trailers.length ? `${subject}\n\n${trailers.join('\n')}` : subject;

/**
 * The plugin's lock entry, and its repo's folder in `reposDir` (where the main checkout sits). A
 * folder named for the repo's other prefix counts only when its origin is that repo, under either
 * name: a release pushes there (RELPLUG-08). `deps`: `exists(dir)` and `originOf(dir)`. `first` is the
 * repo of a plugin the lock doesn't hold yet (RELPLUG-13).
 */
export function findRepo(lock, id, reposDir, { exists, originOf, first }) {
    const entry = first === undefined ? lockEntry(lock, id, FIRST_HINT) : { repo: first };
    const name = entry.repo.split('/')[1];
    if (!name) throw new Error(`plugins.lock.json's repo for "${id}" is not owner/name`);
    const names = folderNamesOf(name);
    const found = names.find(n => exists(path.join(reposDir, n)));
    if (!found) throw new Error(`${id}: no folder ${names.join(' or ')} in ${reposDir}`);
    const dir = path.join(reposDir, found);
    if (first !== undefined) {
        /* a first release pushes to the folder's own origin and then waits on the repo given: they must be one */
        const url = originOf(dir).trim();
        if (repoOfOrigin(url).toLowerCase() !== first.toLowerCase())
            throw new Error(`${id}: ${dir}'s origin is ${url}, not ${first}`);
    } else if (found !== name) {
        const url = originOf(dir).trim();
        const origin = url.replace(/\/+$/, '').split(/[/:]/).pop() ?? '';
        if (!sameRepoName(origin.replace(/\.git$/, ''), name))
            throw new Error(`${id}: ${dir}'s origin is ${url}, not ${entry.repo}`);
    }
    return { slug: entry.repo, dir };
}

/* what pinning writes: anything uncommitted here before a release starts is someone else's pin */
export { INDEX_PATH };
export const PIN_PATHS = ['plugins.lock.json', 'tests/fixtures/plugin-manifests', INDEX_PATH];

/**
 * Why the core's pins can't be touched now, or null: `git status` lines for PIN_PATHS. The pin
 * commit takes the whole lock, which the demo ran on whole, so pins already on disk would go in
 * under this release's name. Why: on 2026-12-18 an n64 release in the main checkout committed
 * another agent's three uncommitted pins (4ea88139) without their manifest copies, and the core's
 * CI failed until 7287dc79.
 */
export function pinsInProgress(statusText) {
    const lines = statusText.split('\n').filter(l => l.trim());
    if (!lines.length) return null;
    return (
        `the core has uncommitted pin changes:\n${lines.join('\n')}\n` +
        'They may be another agent pinning in this checkout, or a run of yours that stopped ' +
        'before its pin commit. The pin commit would take them with yours: commit or drop them ' +
        'first, or release from a worktree of your own (git worktree add <dir> HEAD, then its ' +
        'own yarn install) and land its commit on main'
    );
}

/** Output safe to print: gh's credential helper can echo a `token=` line. */
const printable = text =>
    (text ?? '')
        .split('\n')
        .filter(l => !l.includes('token='))
        .join('\n');

/**
 * Says, before anything is released, which of these repos are out of step with the sdk template
 * and the core's own copies (`plugin-claude-sync.mjs`'s report: its exit 1), and how to update
 * them. It warns and goes on: an edited copy or a companion file can't be fixed by a release
 * (PCSYNC-11). Why: until 2026-12-26 a repo sat on old copies of the core's checks for weeks
 * and nothing that ran said so (#658).
 */
export function warnIfOutOfStep(repos, { run, log, coreDir }) {
    const sync = run(
        'node',
        ['tools/plugin-claude-sync.mjs', ...repos.flatMap(r => ['--repo', r.dir])],
        { cwd: coreDir },
    );
    if (sync.status === 0) return;
    log(
        `warning: plugin repos out of step with the template (exit ${sync.status}); ` +
            `yarn plugins:claude --write updates the older copies:\n${printable(`${sync.stdout}\n${sync.stderr}`).trim()}`,
    );
}

/**
 * Runs every step; `deps` gives `run(cmd, args, { cwd })` → `{ status, stdout, stderr }`,
 * `exists(dir)`, `readFile`, `writeFile`, `sleep(ms)`, `now()`, `log(line)`, and `coreDir`, `reposDir` (the plugin repos' folder), `lock`.
 */
export async function releasePlugins(
    { releases, summary, trailers, maps = [], remote = false },
    deps,
) {
    const { run, exists, readFile, writeFile, removeFile, log, coreDir, reposDir, lock } = deps;
    const must = (what, cmd, args, cwd) => {
        const result = run(cmd, args, { cwd });
        if (result.status !== 0) {
            const tail = printable(`${result.stdout}\n${result.stderr}`).trim().split('\n');
            throw new Error(`${what} failed (exit ${result.status}): ${tail.slice(-5).join('\n')}`);
        }
        return result.stdout ?? '';
    };
    const repos = findRepos(releases, { lock, reposDir, exists, must });
    /* before releasing, and again before pinning: the releases take minutes */
    const refuseOtherPins = () => {
        const status = must(
            'git status of the pins',
            'git',
            ['status', '--porcelain', '--untracked-files=all', '--', ...PIN_PATHS],
            coreDir,
        );
        const busy = pinsInProgress(status);
        if (busy) throw new Error(busy);
    };
    refuseOtherPins();
    checkMapsFirst(repos, maps, readFile);
    warnIfOutOfStep(repos, { run, log, coreDir });
    for (const repo of repos) {
        /* RELPLUG-10: on what its origin has, before the first release */
        pull(repo, must);
        refuseUncommitted(repo, must);
        const { version } = JSON.parse(readFile(path.join(repo.dir, VERSIONED_FILES[0])));
        if (repo.first !== undefined) checkFirstManifest(repo, readFile);
        const next = repo.first === undefined ? nextPatch(version) : version;
        checkFirst({ ...repo, version: next, maps }, { must, coreDir, log });
    }
    const released = await releaseEach(repos, { ...deps, must, trailers, maps });
    const pins = released.map(p => `${p.id}@${p.version}`);
    const pinWords = pinWordsOf(repos, released);
    try {
        refuseOtherPins();
    } catch (err) {
        log(`released, not pinned: node tools/pin-plugin.mjs ${pinWords.join(' ')}`);
        throw err;
    }
    pinAndCheckMaps(
        { released, pins: pinWords, maps, repos },
        { must, readFile, writeFile, removeFile, log, coreDir },
    );
    const paths = [
        'plugins.lock.json',
        INDEX_PATH,
        ...released.map(p => `tests/fixtures/plugin-manifests/${p.id}.json`),
    ];
    const subject = `chore(plugins): pin ${released.map(p => `${p.id} ${p.version}`).join(', ')} (${summary})`;
    const onPc = remote ? ['--remote'] : [];
    const commit = ['check-and-commit', ...onPc, '-m', commitMessage(subject, trailers), ...paths];
    try {
        must('building the core on the pins', 'yarn', ['build'], coreDir);
        must('yarn ui:demo on the pins', 'yarn', ['ui:demo', ...onPc], coreDir);
        /* a demo that passed on other builds (a local plugin) records nothing: say so now, not
         * after the check, when the hook would refuse the commit */
        must('the demo stamp of the pins', 'node', ['tools/demo-stamp.mjs', 'check-lock'], coreDir);
    } catch (err) {
        log(
            `pinned, not committed: once yarn build && yarn ui:demo pass, yarn check-and-commit -m "<message>" ${paths.join(' ')}`,
        );
        throw err;
    }
    must('the pin commit', 'yarn', commit, coreDir);
    log(`pinned and committed ${pins.join(' ')}; push the core when ready`);
    sayHandLines(
        repos.filter(repo => repo.first !== undefined),
        log,
    );
    return released;
}

/* every release in turn. What came out before a failure is on GitHub all the same, so the website is
 * made again for it too */
async function releaseEach(repos, deps) {
    const released = [];
    try {
        for (const repo of repos) {
            const maps = deps.maps.filter(m => m.id === repo.id);
            released.push(await releaseOne(repo, { ...deps, maps }));
        }
    } catch (err) {
        const done = pinWordsOf(repos, released).join(' ');
        if (done)
            deps.log(`released before the failure, not pinned: node tools/pin-plugin.mjs ${done}`);
        throw err;
    } finally {
        if (released.length > 0) followReleases(deps);
    }
    return released;
}

/* each release with its repo and folder, all found before anything is released */
function findRepos(releases, { lock, reposDir, exists, must }) {
    const originOf = dir =>
        must(`git remote in ${dir}`, 'git', ['remote', 'get-url', 'origin'], dir);
    return releases.map(release => ({
        ...release,
        ...findRepo(lock, release.id, reposDir, { exists, originOf, first: release.first }),
    }));
}

/* RELPLUG-06: what was said of the maps is held to each plugin's manifest before the first release,
 * so a wrong flag stops the run with nothing released */
function checkMapsFirst(repos, maps, readFile) {
    for (const repo of repos) {
        const own = maps.filter(m => m.id === repo.id);
        if (own.length)
            checkMapsAgainstManifest(
                own,
                readFile(path.join(repo.dir, VERSIONED_FILES[1])),
                `${repo.id}'s ${VERSIONED_FILES[1]}`,
            );
    }
}

const pull = ({ id, dir }, must) =>
    must(`${id}: git pull`, 'git', [...PUSH_AUTH, 'pull', '-q', '--ff-only'], dir);

/* the notes are checked against what is committed, so nothing they count on may be waiting */
function refuseUncommitted({ id, dir }, must) {
    const files = [...VERSIONED_FILES, NEVER_RELEASED];
    const status = ['status', '--porcelain', '--', ...files];
    if (must(`${id}: git status`, 'git', status, dir).trim())
        throw new Error(`${id}: ${files.join(' or ')} has uncommitted changes`);
}

async function releaseOne(
    { id, slug, dir, first },
    { must, readFile, writeFile, sleep, now, log, trailers, maps, coreDir },
) {
    pull({ id, dir }, must);
    refuseUncommitted({ id, dir }, must);
    must(`${id}: yarn install`, 'yarn', ['install'], dir);
    const texts = VERSIONED_FILES.map(f => readFile(path.join(dir, f)));
    const from = JSON.parse(texts[0]).version;
    const manifestVersion = JSON.parse(texts[1]).version;
    if (manifestVersion !== from)
        throw new Error(
            `${id}: package.json says ${from}, plugin/manifest.json ${manifestVersion}`,
        );
    /* a first release keeps the version its files say (RELPLUG-13) */
    const version = first === undefined ? nextPatch(from) : from;
    /* again: the pull may have brought more than the notes were checked on */
    checkNotes({ id, dir, version, maps }, { must, coreDir, log });
    const bumped = VERSIONED_FILES.map((f, i) =>
        first === undefined ? withVersion(texts[i], from, version, `${id}'s ${f}`) : texts[i],
    );
    const manifestFile = `${id}'s ${VERSIONED_FILES[1]}`;
    /* again, as the pull may have brought a newer manifest than the one checked before the first release */
    checkMapsAgainstManifest(maps, bumped[1], manifestFile);
    const raised = [];
    for (const m of maps.filter(d => d.changed)) {
        const was = JSON.parse(bumped[1]).games.find(g => g.id === m.game)?.mapsSince;
        raised.push({ game: m.game, was });
        bumped[1] = withMapsSince(bumped[1], m.game, version, manifestFile);
    }
    VERSIONED_FILES.forEach((f, i) => writeFile(path.join(dir, f), bumped[i]));
    const subject = releaseSubject(version, readFile(path.join(dir, notesFile(version))));
    const message = commitMessage(subject, trailers);
    const paths = [...VERSIONED_FILES, notesFile(version)];
    commitRelease({ id, dir, first, paths, message }, must);
    must(`${id}: git tag`, 'git', ['tag', `v${version}`], dir);
    must(
        `${id}: git push`,
        'git',
        [...PUSH_AUTH, 'push', '-q', 'origin', 'main', `v${version}`],
        dir,
    );
    log(`${id} ${version}: pushed, waiting for its release run`);
    const conclusion = await waitForRelease(slug, `v${version}`, dir, { must, sleep, now });
    if (conclusion !== 'success')
        throw new Error(
            `${id} ${version}: the release run ended ${conclusion} (gh run list --repo ${slug}). ` +
                `Nobody got v${version}: once it is dealt with, list it with why in ${NEVER_RELEASED} ` +
                'so the next release counts its changes',
        );
    log(`${id} ${version}: released`);
    return { id, version, raised, ...(first === undefined ? {} : { first: true }) };
}

/** The conclusion of the tag's release.yml run, once it completes; throws past RELEASE_WAIT_MS. */
export async function waitForRelease(slug, tag, dir, { must, sleep, now }) {
    const deadline = now() + RELEASE_WAIT_MS;
    for (;;) {
        const runs = JSON.parse(
            must(
                `${tag}: gh run list`,
                'gh',
                [
                    'run',
                    'list',
                    '--repo',
                    slug,
                    '--workflow',
                    'release.yml',
                    '--limit',
                    '10',
                    '--json',
                    'headBranch,status,conclusion',
                ],
                dir,
            ),
        );
        const mine = runs.find(r => r.headBranch === tag);
        if (mine?.status === 'completed') return mine.conclusion;
        if (now() >= deadline)
            throw new Error(
                `${slug} ${tag}: no completed release run after ${RELEASE_WAIT_MS / 60000} min`,
            );
        await sleep(POLL_MS);
    }
}

/** The core's main checkout, also from a worktree of it: the plugin repos sit beside that. */
export function mainCheckout(dir, env = process.env) {
    const common = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
        cwd: dir,
        encoding: 'utf8',
        env,
    });
    if (common.status !== 0) throw new Error(`git rev-parse --git-common-dir failed in ${dir}`);
    return path.dirname(common.stdout.trim());
}

/*
 * Arguments are checked here, before the wait: this tool re-runs itself under wait-for-quiet,
 * so a bad id or summary fails at once and not after a queue behind other agents' checks (#241).
 * `--no-wait` is passed on to wait-for-quiet.
 */
async function main(argv) {
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8'));
    const args = parseArgs(argv.filter(a => a !== '--no-wait'));
    checkReleaseIds(args, lock);
    if (!process.env[VALIDATED_ENV]) {
        const self = fileURLToPath(import.meta.url);
        const waiting = spawnSync(
            process.execPath,
            [path.join(ROOT, 'tools/wait-for-quiet.mjs'), '--', process.execPath, self, ...argv],
            { stdio: 'inherit', env: { ...process.env, [VALIDATED_ENV]: '1' } },
        );
        process.exit(waiting.status ?? 1);
    }
    await releasePlugins(args, {
        /* no stdin: a background shell's SIGHUP reaches a check through it (check-and-commit.mjs) */
        run: (cmd, cmdArgs, { cwd }) =>
            spawnSync(cmd, cmdArgs, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
        exists: dir => fs.existsSync(dir),
        readFile: f => fs.readFileSync(f, 'utf8'),
        writeFile: (f, text) => fs.writeFileSync(f, text),
        removeFile: file => fs.rmSync(file, { force: true }),
        sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
        now: () => Date.now(),
        log: line => console.log(line),
        coreDir: ROOT,
        reposDir: path.dirname(mainCheckout(ROOT)),
        lock,
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2)).catch(err => {
        console.error(err instanceof Error ? err.message : err);
        process.exit(1);
    });
}

#!/usr/bin/env node
/*
 * Releases plugin repos and pins them in the core, in one command. It refuses to start while
 * the core's lock or manifest copies have uncommitted changes (pinsInProgress). For each named
 * plugin, in the order given, in its repo beside the core's main checkout (`../<repo name>` from
 * plugins.lock.json, as `plugins:claude` finds them, also when run from a worktree): pulls,
 * installs, bumps the patch version in `package.json` and `plugin/manifest.json`, commits them
 * through `check-and-commit`, tags `vX.Y.Z`, pushes, and waits for the tag's `release.yml` run
 * to succeed. Then it pins every release with `pin-plugin.mjs`, builds the core and runs
 * `yarn ui:demo` on the pins (the hook refuses pins the demo hasn't passed on, demo-stamp.mjs),
 * and commits the pins through `check-and-commit`. It stops at the first step that fails,
 * saying what was released and how to pin it. It doesn't push the core, verify or deploy: `yarn verify && yarn deploy:chimeraos` stay separate, the deploy with its own guard.
 *
 * Why: on 2026-12-16 the chain was typed by hand about eight times, and a pin loop over
 * "id version" pairs under zsh passed a pair as one word (testing.md).
 *
 * When a release's asset code differs from the pinned one's, every game of the plugin must be
 * declared with `--maps <id>/<game>=changed|same` (maps changed, or maps the same): `changed` sets
 * the game's `mapsSince` to the new version, so players are asked to rebuild that game's maps and
 * no other's (docs/specs/release-plugins.md, RELPLUG-03 to 05).
 *
 *   yarn release-plugins --summary "<what the pins bring>" [--trailer "<line>"]... <id>="<note>"...
 *   e.g. yarn release-plugins --summary "rewards on their own line" \
 *            --trailer "Co-Authored-By: …" gamecube="the guide's amounts" ps1="tiers"
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lockEntry } from './pin-plugin.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const PLUGIN_ID = /^[a-z0-9][a-z0-9-]*$/;
const VERSIONED_FILES = ['package.json', 'plugin/manifest.json'];
/* the release workflow builds, audits and uploads in about 3 minutes; 30 leaves room for a queue */
export const RELEASE_WAIT_MS = 30 * 60 * 1000;
export const POLL_MS = 15 * 1000;
/*
 * Push with gh's login, as pin-plugin's `gh` calls use: the global helper here is Windows'
 * credential manager, which waits on a dialog no one sees from an agent's shell.
 */
const PUSH_AUTH = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'];
const USAGE =
    'usage: release-plugins [--remote] --summary "<text>" [--trailer "<line>"]... [--maps <id>/<game>=changed|same]... <id>="<release note>"...';

/** `{ releases: [{ id, note }], summary, trailers, maps }` from the command line; throws on a bad
 * one. `maps` is `[{ id, game, changed }]`, from `--maps <id>/<game>=changed|same` (RELPLUG-03). */
export function parseArgs(argv) {
    const releases = [];
    const trailers = [];
    const maps = [];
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
            maps.push(parseMapsDeclaration(argv[++i]));
            continue;
        }
        if (arg === '--summary' || arg === '--trailer') {
            const value = argv[++i];
            if (!value) throw new Error(`${arg} needs a value. ${USAGE}`);
            if (arg === '--summary') summary = value;
            else trailers.push(value);
            continue;
        }
        const eq = arg.indexOf('=');
        const id = eq < 0 ? arg : arg.slice(0, eq);
        const note = eq < 0 ? '' : arg.slice(eq + 1).trim();
        if (!PLUGIN_ID.test(id) || !note)
            throw new Error(`"${arg}" is not <id>="<release note>". ${USAGE}`);
        if (releases.some(r => r.id === id)) throw new Error(`"${id}" is named twice`);
        releases.push({ id, note });
    }
    if (!releases.length) throw new Error(`name at least one plugin. ${USAGE}`);
    checkSummary(summary);
    checkMapsNames(maps, releases);
    return { releases, summary, trailers, maps, remote };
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

/* each `--maps` names a plugin released here, once per game */
function checkMapsNames(maps, releases) {
    for (const [i, m] of maps.entries()) {
        if (!releases.some(r => r.id === m.id))
            throw new Error(`--maps names "${m.id}", which is not released here. ${USAGE}`);
        if (maps.findIndex(o => o.id === m.id && o.game === m.game) !== i)
            throw new Error(`--maps names ${m.id}/${m.game} twice. ${USAGE}`);
    }
}

/* `<id>/<game>=changed|same`: whether that game's maps changed in this release (RELPLUG-03) */
function parseMapsDeclaration(value) {
    const m = /^([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9-]*)=(changed|same)$/.exec(value ?? '');
    if (!m)
        throw new Error(
            `"${value ?? ''}" is not <id>/<game>=changed|same (maps changed, or maps the same). ${USAGE}`,
        );
    return { id: m[1], game: m[2], changed: m[3] === 'changed' };
}

/** `text` (a plugin's manifest) with the game's `mapsSince` set to `version`, its indent kept
 * (RELPLUG-05). Throws for a game the manifest doesn't list. */
export function withMapsSince(text, gameId, version, file) {
    const manifest = JSON.parse(text);
    const game = manifest.games?.find(g => g.id === gameId);
    if (!game) throw new Error(`${file} lists no game "${gameId}"`);
    game.mapsSince = version;
    const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? '    ';
    return `${JSON.stringify(manifest, null, indent)}\n`;
}

/** Throws unless the manifest's game says since when its maps are the same: "same" means "as
 * they were", which says nothing when no version tells what they were (RELPLUG-05). */
export function checkSameMaps(text, gameId, file) {
    const game = JSON.parse(text).games?.find(g => g.id === gameId);
    if (!game) throw new Error(`${file} lists no game "${gameId}"`);
    if (game.mapsSince === undefined)
        throw new Error(
            `${file}: ${gameId} has no mapsSince, so "same" has no version to keep: say "changed" ` +
                'for its first one, or put the version its maps last changed in by hand',
        );
}

/* what its maps come from: the asset code and the WebAssembly it may load (as the daemon hashes) */
const assetCodeKey = m =>
    JSON.stringify([
        m.assets?.sha256 ?? null,
        (m.wasm ?? []).map(w => `${w.file}:${w.sha256}`).sort(),
    ]);

/* what each release said of its maps, against the manifests: the pinned one and the released one */
function mapsProblems(released, previous, maps, readNext) {
    return released
        .map((p, i) =>
            mapsDeclarationProblem({
                id: p.id,
                previous: previous[i],
                next: readNext(p.id),
                declared: maps.filter(m => m.id === p.id),
            }),
        )
        .filter(Boolean);
}

/**
 * What is wrong with what a release said of its maps, or null (RELPLUG-04). `previous` and `next`
 * are the pinned and the released manifests; `declared` is `[{ game, changed }]` for this plugin.
 * Changed asset code needs every game to say "changed" or "same"; a "changed" over the same code
 * is refused, as nothing could differ.
 */
export function mapsDeclarationProblem({ id, previous, next, declared }) {
    if (assetCodeKey(previous) === assetCodeKey(next)) {
        const wrong = declared.filter(d => d.changed).map(d => d.game);
        return wrong.length
            ? `${id} ${next.version}: its asset code is the same as ${previous.version}'s, so the maps of ${wrong.join(', ')} cannot have changed`
            : null;
    }
    const missing = next.games.map(g => g.id).filter(g => !declared.some(d => d.game === g));
    return missing.length
        ? `${id} ${next.version}: its asset code changed since ${previous.version}, and the release doesn't say whether the maps of ${missing.join(', ')} changed. ` +
              `Release again with ${missing.map(g => `--maps ${id}/${g}=changed|same`).join(' ')}`
        : null;
}

/** Throws unless every release's id is in the lock (the lock's id, not the repo's name). */
export function checkReleaseIds({ releases }, lock) {
    for (const { id } of releases) lockEntry(lock, id);
}

/** Set on the re-run under wait-for-quiet, so arguments are checked once, before the wait. */
export const VALIDATED_ENV = 'GAMESLATE_RELEASE_ARGS_CHECKED';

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

/** The plugin's lock entry, and its repo's folder in `reposDir` (where the main checkout sits). */
export function findRepo(lock, id, reposDir) {
    const entry = lockEntry(lock, id);
    const name = entry.repo.split('/')[1];
    if (!name) throw new Error(`plugins.lock.json's repo for "${id}" is not owner/name`);
    return { slug: entry.repo, dir: path.join(reposDir, name) };
}

/* what pinning writes: anything uncommitted here before a release starts is someone else's pin */
export const INDEX_PATH = 'packages/daemon/src/install/known-plugins.json';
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
 * `readFile`, `writeFile`, `sleep(ms)`, `now()`, `log(line)`, and `coreDir`, `reposDir` (the plugin repos' folder), `lock`.
 */
export async function releasePlugins(
    { releases, summary, trailers, maps = [], remote = false },
    deps,
) {
    const { run, readFile, writeFile, sleep, now, log, coreDir, reposDir, lock } = deps;
    const must = (what, cmd, args, cwd) => {
        const result = run(cmd, args, { cwd });
        if (result.status !== 0) {
            const tail = printable(`${result.stdout}\n${result.stderr}`).trim().split('\n');
            throw new Error(`${what} failed (exit ${result.status}): ${tail.slice(-5).join('\n')}`);
        }
        return result.stdout ?? '';
    };
    const repos = releases.map(r => ({ ...r, ...findRepo(lock, r.id, reposDir) }));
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
    warnIfOutOfStep(repos, { run, log, coreDir });
    const released = [];
    try {
        for (const repo of repos) {
            released.push(
                await releaseOne(repo, {
                    must,
                    readFile,
                    writeFile,
                    sleep,
                    now,
                    log,
                    trailers,
                    maps: maps.filter(m => m.id === repo.id),
                }),
            );
        }
    } catch (err) {
        const done = released.map(p => `${p.id}@${p.version}`).join(' ');
        if (done) log(`released before the failure, not pinned: node tools/pin-plugin.mjs ${done}`);
        throw err;
    }
    const pins = released.map(p => `${p.id}@${p.version}`);
    try {
        refuseOtherPins();
    } catch (err) {
        log(`released, not pinned: node tools/pin-plugin.mjs ${pins.join(' ')}`);
        throw err;
    }
    pinAndCheckMaps({ released, pins, maps }, { must, readFile, log, coreDir });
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
    return released;
}

/* Pins the releases, then holds what each said of its maps to the manifests (RELPLUG-04): the
 * pinned copy from before and the one pinning wrote. A problem stops before the pin commit. */
function pinAndCheckMaps({ released, pins, maps }, { must, readFile, log, coreDir }) {
    const copyOf = id => path.join(coreDir, 'tests', 'fixtures', 'plugin-manifests', `${id}.json`);
    const previous = released.map(p => JSON.parse(readFile(copyOf(p.id))));
    must('pinning', 'node', ['tools/pin-plugin.mjs', ...pins], coreDir);
    const problems = mapsProblems(released, previous, maps, id => JSON.parse(readFile(copyOf(id))));
    if (problems.length) {
        log(
            'pinned, not committed: the pin files are written but must not be committed as they are. ' +
                'Put them back as they are in the last commit, then release again as below',
        );
        throw new Error(problems.join('\n'));
    }
}

async function releaseOne(
    { id, note, slug, dir },
    { must, readFile, writeFile, sleep, now, log, trailers, maps },
) {
    must(`${id}: git pull`, 'git', [...PUSH_AUTH, 'pull', '-q', '--ff-only'], dir);
    const dirty = must(
        `${id}: git status`,
        'git',
        ['status', '--porcelain', '--', ...VERSIONED_FILES],
        dir,
    );
    if (dirty.trim())
        throw new Error(`${id}: ${VERSIONED_FILES.join(' or ')} has uncommitted changes`);
    must(`${id}: yarn install`, 'yarn', ['install'], dir);
    const texts = VERSIONED_FILES.map(f => readFile(path.join(dir, f)));
    const from = JSON.parse(texts[0]).version;
    const manifestVersion = JSON.parse(texts[1]).version;
    if (manifestVersion !== from)
        throw new Error(
            `${id}: package.json says ${from}, plugin/manifest.json ${manifestVersion}`,
        );
    const version = nextPatch(from);
    const bumped = VERSIONED_FILES.map((f, i) =>
        withVersion(texts[i], from, version, `${id}'s ${f}`),
    );
    const manifestFile = `${id}'s ${VERSIONED_FILES[1]}`;
    for (const m of maps) {
        if (m.changed) bumped[1] = withMapsSince(bumped[1], m.game, version, manifestFile);
        else checkSameMaps(bumped[1], m.game, manifestFile);
    }
    VERSIONED_FILES.forEach((f, i) => writeFile(path.join(dir, f), bumped[i]));
    const message = commitMessage(`chore(release): ${version}: ${note}`, trailers);
    must(
        `${id}: the release commit`,
        'yarn',
        ['run', 'check-and-commit', '-m', message, ...VERSIONED_FILES],
        dir,
    );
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
            `${id} ${version}: the release run ended ${conclusion} (gh run list --repo ${slug})`,
        );
    log(`${id} ${version}: released`);
    return { id, version };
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
        readFile: f => fs.readFileSync(f, 'utf8'),
        writeFile: (f, text) => fs.writeFileSync(f, text),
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

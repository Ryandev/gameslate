#!/usr/bin/env node
/*
 * Runs deploy/windows/GameSlate.cmd on Windows over a made-up tester folder (docs/specs/updates.md,
 * UPDATES-16): the launcher's hidden copy (GameSlate.cmd --hidden, TRAY-01) swaps a staged build
 * in before starting, starts again only on exit code 75, leaves the running build in place when it
 * can't move it, puts the build before back when a swapped-in build ends before it answers
 * (UPDATES-21, 27), and works in a folder whose name holds a space and parentheses. The "builds" are a GameSlate.exe made from this Node as the
 * zip's is (tools/windows-exe.mjs, WINDOWS-27), beside a script that logs which build ran and exits
 * with the next code from codes.txt. CI's `windows-launcher` job runs it.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seaBlob, seaExe } from './windows-exe.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/*
 * A build that logs its name and exits with the next code in codes.txt (0 when none is left).
 * It notes in trials.txt when it starts on a trial (update\trial there), and ends the trial as
 * the real daemon does once it answers /healthz (UPDATES-24), unless it's `broken`. With
 * `heldSeconds`, a process it leaves behind holds app\ that long after it exits, then writes
 * held-ended beside the launcher (in the folder that was app\'s parent), so a case can tell the
 * hold took place.
 */
const buildScript = (name, { broken = false, heldSeconds = 0 } = {}) => `import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const top = process.env.GAMESLATE_APP_DIR;
fs.appendFileSync(path.join(top, 'log.txt'), '${name}\\n');
const trial = path.join(top, 'update', 'trial');
if (fs.existsSync(trial)) fs.appendFileSync(path.join(top, 'trials.txt'), '${name}\\n');
${broken ? '' : 'fs.rmSync(trial, { force: true });'}
${
    heldSeconds > 0
        ? `spawn('cmd.exe', ['/d', '/c', 'ping -n ${heldSeconds + 1} 127.0.0.1 >nul & type nul > ..\\\\held-ended'], { cwd: path.join(top, 'app'), detached: true, windowsHide: true, stdio: 'ignore' }).unref();`
        : ''
}
const codes = fs.existsSync(path.join(top, 'codes.txt'))
    ? fs.readFileSync(path.join(top, 'codes.txt'), 'utf8').split('\\n').filter(Boolean)
    : [];
fs.writeFileSync(path.join(top, 'codes.txt'), codes.slice(1).join('\\n'));
process.exit(Number(codes[0] ?? 0));
`;

let exe = null;
/* this Node made into GameSlate.exe once: the blob must come from the Node it goes into */
function gameSlateExe() {
    exe ??= seaExe(
        fs.readFileSync(process.execPath),
        seaBlob(process.execPath, path.join(REPO, 'deploy/windows/sea-main.cjs')),
        {
            version: '9.9.9',
            nodeVersion: process.version,
            icon: fs.readFileSync(path.join(REPO, 'deploy/windows/gameslate.ico')),
        },
    );
    return exe;
}

function makeBuild(dir, name, opts) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'GameSlate.exe'), gameSlateExe());
    fs.writeFileSync(path.join(dir, 'gameslate.mjs'), buildScript(name, opts));
}

/*
 * One temp folder holds a run's tester folders, each with its own GameSlate.exe (about 87 MB). A
 * passing run removes it; a failing one keeps it to look at and says where. Why: until 2026-12-18
 * every run left its folders behind, and a laptop that ran it during the tray work held 10 GB.
 */
export function makeRunFolder(tmp = os.tmpdir()) {
    const root = fs.mkdtempSync(path.join(tmp, 'gs-launcher-'));
    return {
        root,
        folder: () => fs.mkdtempSync(path.join(root, 'run-')),
        finish(passed) {
            /* Windows lets go of a folder a killed process held a moment after it exits */
            if (passed)
                fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
        },
    };
}

let run = null;

/* a fresh tester folder: the launcher, app = "old", and update\next = "new" when `staged` is
 * true, or a broken build of that name when it's a name (`heldSeconds` as buildScript's) */
function testerFolder(staged, heldSeconds = 0) {
    const top = path.join(run.folder(), 'GameSlate-9.9.9 (1)');
    fs.mkdirSync(top, { recursive: true });
    fs.copyFileSync(
        path.join(REPO, 'deploy/windows/GameSlate.cmd'),
        path.join(top, 'GameSlate.cmd'),
    );
    makeBuild(path.join(top, 'app'), 'old');
    if (staged === true) makeBuild(path.join(top, 'update', 'next'), 'new');
    else if (staged)
        makeBuild(path.join(top, 'update', 'next'), staged, { broken: true, heldSeconds });
    return top;
}

function launch(top, codes) {
    fs.writeFileSync(path.join(top, 'codes.txt'), codes.join('\n'));
    /* the hidden copy a double-click starts (TRAY-01), run here in the open so its exit code is
     * read; it writes what it says to GameSlate.log (TRAY-11) */
    const r = spawnSync(
        'cmd.exe',
        ['/d', '/s', '/c', `""${path.join(top, 'GameSlate.cmd')}" --hidden"`],
        {
            windowsVerbatimArguments: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            encoding: 'utf8',
            timeout: 120_000,
        },
    );
    const log = fs.existsSync(path.join(top, 'log.txt'))
        ? fs.readFileSync(path.join(top, 'log.txt'), 'utf8').trim().split('\n')
        : [];
    const said = path.join(top, 'GameSlate.log');
    const out = fs.existsSync(said) ? fs.readFileSync(said, 'utf8') : '';
    for (const line of out.split(/\r?\n/)) if (line.startsWith('PROBE')) console.log(`  ${line}`);
    return { status: r.status, log, out: `${out}${r.stdout}${r.stderr}` };
}

/* the launch, while a process whose folder is `held` keeps Windows from moving that folder */
function launchHolding(top, held, codes) {
    /* a holder can't start in a folder that isn't there, and then holds nothing */
    if (!fs.existsSync(held)) throw new Error(`no ${held} to hold`);
    /* ten minutes, far past the launcher's 30 tries, however slowly a loaded runner tries */
    const holder = spawn('cmd.exe', ['/d', '/c', 'ping -n 600 127.0.0.1 >nul'], {
        cwd: held,
        stdio: 'ignore',
    });
    try {
        return launch(top, codes);
    } finally {
        /* the whole tree: killing cmd.exe alone leaves its ping holding the folder for a minute */
        spawnSync('taskkill', ['/pid', String(holder.pid), '/t', '/f'], { stdio: 'ignore' });
    }
}

const linesOf = file =>
    fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [];
const trialsIn = top => linesOf(path.join(top, 'trials.txt'));
const there = (top, rel) => fs.existsSync(path.join(top, rel));
/* the build in a folder by its logged name; undefined when there's none, so a failed case says so */
const buildIn = (top, rel) =>
    !fs.existsSync(path.join(top, rel, 'gameslate.mjs'))
        ? undefined
        : fs.readFileSync(path.join(top, rel, 'gameslate.mjs'), 'utf8').match(/'(\w+)\\n'/)?.[1];
const previousIs = top => buildIn(top, path.join('update', 'previous'));
const appIs = top => buildIn(top, 'app');

const failures = [];
function expect(what, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got)}`);
    if (!ok) failures.push(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}

function main() {
    if (process.platform !== 'win32') throw new Error('runs on Windows only (cmd.exe)');
    run = makeRunFolder();
    try {
        checkLauncher();
        checkPutBack();
        checkPutBackAtStart();
    } finally {
        run.finish(failures.length === 0);
    }
    if (failures.length > 0) {
        console.error(`\n${failures.length} failed:\n${failures.join('\n')}`);
        console.error(`its tester folders are kept in ${run.root}`);
        process.exit(1);
    }
}

function checkLauncher() {
    let top = testerFolder(false);
    let r = launch(top, [0]);
    expect('UPDATES-16: no update: the build runs once', r.log, ['old']);
    expect('UPDATES-16: its exit code passes through', r.status, 0);

    top = testerFolder(true);
    r = launch(top, [0]);
    expect(
        'UPDATES-16: a staged build is swapped in before the start',
        [r.log, appIs(top)],
        [['new'], 'new'],
    );
    expect(
        'UPDATES-16: the build before it is kept',
        fs.existsSync(path.join(top, 'update', 'previous', 'gameslate.mjs')),
        true,
    );
    expect(
        'UPDATES-16: nothing is left staged',
        fs.existsSync(path.join(top, 'update', 'next')),
        false,
    );

    top = testerFolder(false);
    makeBuild(path.join(top, 'stash'), 'new');
    /* exit 75 from the old build after it staged the new one */
    fs.writeFileSync(
        path.join(top, 'app', 'gameslate.mjs'),
        buildScript('old').replace(
            'process.exit(',
            "if (codes[0] === '75') fs.cpSync(path.join(top, 'stash'), path.join(top, 'update', 'next'), { recursive: true });\nprocess.exit(",
        ),
    );
    r = launch(top, [75, 0]);
    expect(
        'UPDATES-16: exit code 75 swaps and starts again',
        [r.log, appIs(top)],
        [['old', 'new'], 'new'],
    );

    top = testerFolder(true);
    makeBuild(path.join(top, 'update', 'previous'), 'stale');
    r = launch(top, [0]);
    expect(
        'UPDATES-16: a build kept from the update before is replaced',
        [r.log, appIs(top), previousIs(top)],
        [['new'], 'new', 'old'],
    );

    top = testerFolder(true);
    r = launchHolding(top, path.join(top, 'update', 'next'), [0]);
    expect(
        'UPDATES-16: a staged build that can’t be moved in puts the build before it back',
        [r.log, appIs(top)],
        [['old'], 'old'],
    );
    expect('UPDATES-16: and says so', /the build before it is back/.test(r.out), true);

    top = testerFolder(false);
    r = launch(top, [76]);
    expect('UPDATES-16: any other code stops: 76 is not 75', [r.log, r.status], [['old'], 76]);

    top = testerFolder(true);
    r = launchHolding(top, path.join(top, 'app'), [0]);
    expect(
        'UPDATES-16: a build that can’t be moved aside keeps running, the update waiting',
        [r.log, appIs(top)],
        [['old'], 'old'],
    );
    expect('UPDATES-16: and says so', /The update waits/.test(r.out), true);
    expect(
        'UPDATES-16: the staged build is still there',
        fs.existsSync(path.join(top, 'update', 'next', 'gameslate.mjs')),
        true,
    );
}

/* UPDATES-21, 27: a swapped-in build that ends before it answers is put back */
function checkPutBack() {
    let top = testerFolder('broken');
    /* a build an earlier put back left, which this one replaces */
    makeBuild(path.join(top, 'update', 'failed'), 'stale');
    let r = launch(top, [1, 0]);
    expect(
        'UPDATES-21: a staged build that exits at once is put back, and the build before starts',
        [r.log, appIs(top), r.status],
        [['broken', 'old'], 'old', 0],
    );
    expect('UPDATES-21: it ran as a trial', trialsIn(top), ['broken']);
    expect(
        'UPDATES-21: put-back written, trial gone, the build that failed kept in update\\failed',
        [there(top, 'update/put-back'), there(top, 'update/trial'), buildIn(top, 'update/failed')],
        [true, false, 'broken'],
    );
    expect(
        'UPDATES-21: and says so in GameSlate.log',
        [
            /The update didn't start \(exit code 1,/.test(r.out),
            /The build before it was put back\./.test(r.out),
        ],
        [true, true],
    );
    r = launch(top, [0]);
    expect(
        'UPDATES-21: the next start runs the build before',
        [r.log.at(-1), appIs(top)],
        ['old', 'old'],
    );

    top = testerFolder(true);
    /* a note an earlier put back's build couldn't remove: the swap drops it */
    fs.writeFileSync(path.join(top, 'update', 'put-back'), '');
    r = launch(top, [0]);
    expect(
        'UPDATES-21: a build that ends its trial and then stops stays, an old put-back note gone',
        [
            r.log,
            appIs(top),
            trialsIn(top),
            there(top, 'update/put-back'),
            there(top, 'update/trial'),
        ],
        [['new'], 'new', ['new'], false, false],
    );

    top = testerFolder('broken');
    r = launch(top, [75, 0]);
    expect(
        'UPDATES-21: a build that exits 75 before it answers is put back, not started again',
        [r.log, appIs(top)],
        [['broken', 'old'], 'old'],
    );

    /* longer than 3 tries a second apart, which gave up on a CI runner (2026-12-19) */
    top = testerFolder('lingering', 8);
    r = launch(top, [1, 0]);
    expect(
        'UPDATES-21: a build whose folder stays held a few seconds after it exits is still put back',
        [
            r.log,
            appIs(top),
            buildIn(top, 'update/failed'),
            there(top, 'update/trial'),
            r.status,
            there(top, 'held-ended'),
        ],
        [['lingering', 'old'], 'old', 'lingering', false, 0, true],
    );
}

/* UPDATES-21, 27: a trial a start finds, and a put back that can't be done */
function checkPutBackAtStart() {
    let top = testerFolder(false);
    fs.renameSync(path.join(top, 'app'), path.join(top, 'stash'));
    makeBuild(path.join(top, 'app'), 'new');
    fs.mkdirSync(path.join(top, 'update'), { recursive: true });
    fs.renameSync(path.join(top, 'stash'), path.join(top, 'update', 'previous'));
    fs.writeFileSync(path.join(top, 'update', 'trial'), '');
    let r = launch(top, [0]);
    expect(
        'UPDATES-21: a start that finds a trial puts back before it starts anything',
        [r.log, appIs(top), there(top, 'update/put-back'), buildIn(top, 'update/failed')],
        [['old'], 'old', true, 'new'],
    );

    top = testerFolder(false);
    fs.mkdirSync(path.join(top, 'update'), { recursive: true });
    fs.writeFileSync(path.join(top, 'update', 'trial'), '');
    r = launch(top, [0]);
    expect(
        'UPDATES-21: a trial with no update\\previous is only removed',
        [
            r.log,
            there(top, 'update/trial'),
            there(top, 'update/put-back'),
            /no build before it/.test(r.out),
        ],
        [['old'], false, false, true],
    );

    top = testerFolder(false);
    makeBuild(path.join(top, 'update', 'previous'), 'before');
    fs.writeFileSync(path.join(top, 'update', 'trial'), '');
    r = launchHolding(top, path.join(top, 'app'), [0]);
    expect(
        'UPDATES-21: an app that can’t be moved aside starts nothing and keeps the trial',
        [
            r.log,
            r.status,
            there(top, 'update/trial'),
            appIs(top),
            /couldn't be moved aside/.test(r.out),
        ],
        [[], 1, true, 'old', true],
    );

    top = testerFolder(false);
    makeBuild(path.join(top, 'update', 'previous'), 'before');
    fs.writeFileSync(path.join(top, 'update', 'trial'), '');
    r = launchHolding(top, path.join(top, 'update', 'previous'), [0]);
    expect(
        'UPDATES-21: a build before that can’t be moved back starts nothing and says to rename it by hand',
        [
            r.log,
            r.status,
            there(top, 'update/put-back'),
            /Rename update\\previous to app/.test(r.out),
        ],
        [[], 1, true, true],
    );
    expect(
        'UPDATES-21: the build that failed is aside, and app is gone',
        [there(top, 'app'), buildIn(top, 'update/failed')],
        [false, 'old'],
    );
    r = launch(top, [0]);
    expect(
        'UPDATES-21: the next start, with app gone and a trial marked, puts the build before back',
        [r.log, appIs(top), there(top, 'update/trial')],
        [['before'], 'before', false],
    );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();

#!/usr/bin/env node
/*
 * Runs deploy/windows/GameSlate.cmd on Windows over a made-up tester folder (docs/specs/updates.md,
 * UPDATES-16): the launcher's hidden copy (GameSlate.cmd --hidden, TRAY-01) swaps a staged build
 * in before starting, starts again only on exit code 75, leaves the running build in place when it can't move it, and works in a folder whose
 * name holds a space and parentheses. The "builds" are a GameSlate.exe made from this Node as the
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

/* a build that logs its name and exits with the next code in codes.txt (0 when none is left) */
const buildScript = name => `import fs from 'node:fs';
import path from 'node:path';
const top = process.env.GAMESLATE_APP_DIR;
fs.appendFileSync(path.join(top, 'log.txt'), '${name}\\n');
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

function makeBuild(dir, name) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'GameSlate.exe'), gameSlateExe());
    fs.writeFileSync(path.join(dir, 'gameslate.mjs'), buildScript(name));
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

/* a fresh tester folder: the launcher, app = "old", and update\next = "new" when `staged` */
function testerFolder(staged) {
    const top = path.join(run.folder(), 'GameSlate-9.9.9 (1)');
    fs.mkdirSync(top, { recursive: true });
    fs.copyFileSync(
        path.join(REPO, 'deploy/windows/GameSlate.cmd'),
        path.join(top, 'GameSlate.cmd'),
    );
    makeBuild(path.join(top, 'app'), 'old');
    if (staged) makeBuild(path.join(top, 'update', 'next'), 'new');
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
    return { status: r.status, log, out: `${out}${r.stdout}${r.stderr}` };
}

/* the launch, while a process whose folder is `held` keeps Windows from moving that folder */
function launchHolding(top, held, codes) {
    /* a holder can't start in a folder that isn't there, and then holds nothing */
    if (!fs.existsSync(held)) throw new Error(`no ${held} to hold`);
    const holder = spawn('cmd.exe', ['/d', '/c', 'ping -n 60 127.0.0.1 >nul'], {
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

const buildIn = (top, rel) =>
    fs.readFileSync(path.join(top, rel, 'gameslate.mjs'), 'utf8').match(/'(\w+)\\n'/)?.[1];
const previousIs = top => buildIn(top, path.join('update', 'previous'));
const appIs = top =>
    fs.readFileSync(path.join(top, 'app', 'gameslate.mjs'), 'utf8').match(/'(\w+)\\n'/)?.[1];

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

if (process.argv[1] === fileURLToPath(import.meta.url)) main();

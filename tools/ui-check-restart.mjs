#!/usr/bin/env node
/*
 * Offline check of Settings → Danger zone → Restart Mabel (docs/specs/steam-entry.md, STEAMENTRY-10,
 * 29, 31, 32), on the real daemon and the real page, in Chromium at a phone's size and in WebKit at an
 * iPad's. The check plays the systemd unit: it starts the daemon as one (`deploy/mabel.service`'s own
 * line, and the pid systemd gives) and starts it again only when it ended with the restart's status.
 *   - another paired device sees the row greyed, and a tap says who may;
 *   - the popup has Cancel first, focused; a press in the first 30 seconds is refused in its words;
 *   - a press after that says "Restarting…", and the daemon ends with 75 and lets its port go;
 *   - after a minute without it the page says so, and when it is back the popup goes by itself.
 *   - a SIGTERM ends the last one with 0, which starts nothing again.
 * The daemon has a home folder of its own, a port the system gives, no plugin and no game to read.
 * Pictures go to `.harness/restart-<phone|ipad>-<what>.png`. Run `yarn build` first.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { WEBKIT_PATH_ENV, launchWebkit } from './demo-webkit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.harness');
/* cli/stop.ts and hooks/useRestart.ts; tests/ui-check-restart.test.ts fails when they drift */
export const RESTART_STATUS = 75;
export const RESTART_AFTER_MS = 30_000;
export const RESTART_WAIT_MS = 60_000;
const START_LIMIT_MS = 120_000;
const PHONE = { name: 'phone', width: 390, height: 844 };
const IPAD = { name: 'ipad', width: 820, height: 1180 };

/** The unit's own `Environment=` line, as systemd would give it. */
export function unitLine(unit) {
    const found = /^Environment=(MABEL_STARTS_AGAIN)=(\S+)$/m.exec(unit);
    if (!found) throw new Error('deploy/mabel.service has no MABEL_STARTS_AGAIN line');
    return { [found[1]]: found[2] };
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address();
    await new Promise(resolve => server.close(resolve));
    return port;
}

/* the daemon as the unit has it; `exec` keeps the shell's pid, which is the one systemd would name */
function startDaemon({ home, port }) {
    const unit = unitLine(fs.readFileSync(path.join(ROOT, 'deploy/mabel.service'), 'utf8'));
    const child = spawn(
        '/bin/sh',
        [
            '-c',
            'SYSTEMD_EXEC_PID=$$ exec "$0" "$1" daemon',
            process.execPath,
            'dist/mabel-demo.mjs',
        ],
        {
            cwd: ROOT,
            stdio: ['ignore', 'ignore', 'inherit'],
            env: {
                ...process.env,
                ...unit,
                HOME: home,
                MABEL_PORT: String(port),
                MABEL_SOCK: path.join(home, 'mabel.sock'),
                MABEL_DIRECT_ATTACH: '0',
                MABEL_PLUGINS_DIR: path.join(home, 'no-plugins'),
                MABEL_WEB_DIR: path.join(ROOT, 'packages/web/dist'),
            },
        },
    );
    const ended = new Promise(resolve =>
        child.on('exit', (code, signal) => resolve(signal ?? code)),
    );
    return { child, ended };
}

async function answering(port) {
    const until = performance.now() + START_LIMIT_MS;
    for (;;) {
        /* Recovered: not listening yet, asked again until the limit */
        const res = await fetch(`http://127.0.0.1:${port}/healthz`).catch(() => null);
        if (res?.ok) return;
        if (performance.now() > until)
            throw new Error(`no daemon on its port in ${START_LIMIT_MS} ms`);
        await sleep(200);
    }
}

const PAIRED = { asker: 'paired', name: 'iPad · Safari', hasMain: true };

/* Settings' list at the Danger zone, as `view` (another device) or the PC itself */
async function openSettings(ctx, port, view) {
    const page = await ctx.newPage();
    if (view) await page.route('**/api/pairing', r => r.fulfill({ json: view }));
    await page.goto(`http://127.0.0.1:${port}/#settings`);
    const row = page.getByRole('button', { name: 'Restart Mabel' });
    await row.waitFor();
    await row.scrollIntoViewIfNeeded();
    /* the page ignores a press in its first half second (STEAMENTRY-04) */
    await sleep(700);
    return { page, row };
}

/* Mabel's own count began a little after the one here: refused once more, it is pressed again */
async function pressUntilTaken(popup, button) {
    const until = performance.now() + START_LIMIT_MS;
    for (;;) {
        await button.click();
        const said = popup.getByText(/only just started|This page carries on/);
        await said.waitFor();
        if (!(await said.textContent()).includes('only just started')) return;
        if (performance.now() > until) throw new Error('every press was refused as too soon');
        await sleep(1_000);
    }
}

async function checkAt(browser, size, daemon, problems) {
    const { port } = daemon;
    const expect = (ok, what) => ok || problems.push(`${size.name}: ${what}`);
    const ctx = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: 2,
    });
    const shot = (page, what) =>
        page.screenshot({ path: path.join(OUT, `restart-${size.name}-${what}.png`) });
    try {
        const other = await openSettings(ctx, port, PAIRED);
        expect((await other.row.getAttribute('aria-disabled')) === 'true', 'not greyed elsewhere');
        /* aria-disabled, and still pressed: it says why */
        await other.row.click({ force: true });
        await other.page
            .getByText('Only the primary device or the PC can do this.')
            .first()
            .waitFor();
        await shot(other.page, 'greyed');
        await other.page.close();

        const { page, row } = await openSettings(ctx, port, null);
        const first = await page.locator('.settings-group.is-danger .settings-row').first();
        expect((await first.textContent()) === 'Restart Mabel', 'Restart is not the first row');
        await shot(page, 'row');
        await row.click();
        const popup = page.getByRole('dialog');
        const button = name => popup.getByRole('button', { name, exact: true });
        await popup.waitFor();
        const focused = await page.evaluate(() => document.activeElement?.textContent);
        expect(focused === 'Cancel', `the focus is on "${focused}", not Cancel`);
        await shot(page, 'popup');
        /* a daemon that has only just begun to answer, however slow the machine: Mabel counts its
         * 30 seconds from after that */
        daemon.now.child.kill('SIGKILL');
        await daemon.now.ended;
        daemon.now = startDaemon(daemon);
        await answering(port);
        await button('Restart').click();
        await popup.getByText('only just started').waitFor();
        await shot(page, 'too-soon');

        await sleep(RESTART_AFTER_MS);
        await page.clock.install();
        await pressUntilTaken(popup, button('Restart'));
        const ended = await Promise.race([daemon.now.ended, sleep(20_000).then(() => 'nothing')]);
        expect(ended === RESTART_STATUS, `the daemon ended with ${ended}, not ${RESTART_STATUS}`);
        if (ended !== RESTART_STATUS) return;
        await shot(page, 'restarting');
        await page.clock.runFor(RESTART_WAIT_MS + 1_000);
        await popup.getByText('Mabel isn’t back yet').waitFor();
        await shot(page, 'not-back');

        daemon.now = startDaemon(daemon);
        await answering(port);
        /* the page looks again in 8 s at most, on the clock it was given */
        await popup.waitFor({ state: 'detached', timeout: 30_000 });
        await page.getByRole('button', { name: 'Restart Mabel' }).waitFor();
        await shot(page, 'back');
    } finally {
        await ctx.close();
    }
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-restart-'));
    const daemon = { home, port: await freePort(), now: null };
    const problems = [];
    daemon.now = startDaemon(daemon);
    try {
        await answering(daemon.port);
        /* in a remote demo the laptop's WebKit takes one client, the demo's own (REMOTE-12): the
         * iPad's half runs in CI and on a laptop */
        const runs = [
            [() => chromium.launch(), PHONE],
            ...(process.env[WEBKIT_PATH_ENV] ? [] : [[() => launchWebkit(webkit), IPAD]]),
        ];
        for (const [launch, size] of runs) {
            const browser = await launch();
            await checkAt(browser, size, daemon, problems);
            await browser.close();
        }
        /* a signal stops it for good (STEAMENTRY-30): the unit starts only a failure again */
        daemon.now.child.kill('SIGTERM');
        const ended = await Promise.race([daemon.now.ended, sleep(20_000).then(() => 'nothing')]);
        if (ended !== 0) problems.push(`SIGTERM: the daemon ended with ${ended}, not 0`);
    } finally {
        /* nothing to do for one that has ended */
        daemon.now.child.kill('SIGKILL');
        await daemon.now.ended;
        fs.rmSync(home, { recursive: true, force: true });
    }
    if (problems.length > 0) throw new Error(`ui-check-restart:\n  ${problems.join('\n  ')}`);
    const on = process.env[WEBKIT_PATH_ENV] ? 'a phone' : 'a phone and an iPad';
    console.log(`ui-check-restart: refused, restarted, missed and back, on ${on}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    await main();

/*
 * Steps of tools/windows-tray-check.mjs (docs/specs/windows-tray.md), Windows only: Factory reset
 * (TRAY-13) posted to the tray's window as its menu item posts it, its message box read back,
 * then answered No (nothing is reset) and Yes (Mabel.log says it's reset), then Yes with the
 * pairing file unwritable (the tray's message says it failed); and a Node with the tray up
 * exiting at once (TRAY-06). Reset's ids and texts are copies of tray/menu.ts' (a tool runs no
 * TypeScript); tests/windows-setup.test.ts fails when they drift.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinnedNodeExe } from './package-windows-tester.mjs';
import { REMOVE_AFTER_EXIT } from './remove-after-exit.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const WM_COMMAND = 0x0111;
/* MessageBoxW's buttons, as WM_COMMAND ids to its dialog */
const IDYES = 6;
const IDNO = 7;
/* tray/menu.ts: MENU_IDS['factory-reset'] and FACTORY_RESET_QUESTION, and TrayCommands' log line */
export const RESET_MENU_ID = 4;
export const RESET_CAPTION = 'Factory reset';
export const RESET_TEXT =
    'Factory reset Mabel? Every device is removed, including the primary one. The next device to open Mabel becomes the primary device.';
export const RESET_DONE =
    '[tray] Factory reset: every device, the primary one too, and every pending code is removed';
/* tray/menu.ts: FACTORY_RESET_FAILED, and TrayCommands' log line's start */
export const RESET_FAILED_TEXT = "Mabel couldn't be reset: see its log.";
export const RESET_FAILED_LOGGED = '[tray] Factory reset failed: ';
/* cli/stop.ts: how long after its start Mabel refuses a restart */
export const RESTART_AFTER_MS = 30_000;
const BOX_WAIT_MS = 10_000;
/* a reset by mistake after No would be logged within this */
const NO_SETTLE_MS = 3000;
const DONE_WAIT_MS = 30_000;

/* Factory reset asked for, its message box read back and answered with `button`; resolves with
 * the tray's thread once it's answered, before any box it leads to */
async function answerReset(u, hwnd, button, waitFor) {
    const { thread } = u.pidOf(hwnd);
    u.post(hwnd, WM_COMMAND, BigInt(RESET_MENU_ID), 0n);
    const [box] = await waitFor(
        "Factory reset's message box",
        () => {
            const open = u.dialogsOf(thread);
            return open.length ? open : null;
        },
        BOX_WAIT_MS,
    );
    const caption = u.textOf(box);
    const texts = u.childTexts(box, 'Static');
    if (caption !== RESET_CAPTION || !texts.includes(RESET_TEXT)) {
        throw new Error(
            `TRAY-13: the message box reads ${JSON.stringify({ caption, texts })}, not "${RESET_CAPTION}": "${RESET_TEXT}"`,
        );
    }
    /* an Enter pressed by habit answers No */
    const preset = u.defaultButtonOf(box);
    if (preset !== IDNO) throw new Error(`TRAY-13: the message box's default is ${preset}, not No`);
    u.post(box, WM_COMMAND, BigInt(button), 0n);
    return thread;
}

/* the same, waiting for every box on the tray's thread to go */
async function answerResetAndClose(u, hwnd, button, waitFor) {
    const thread = await answerReset(u, hwnd, button, waitFor);
    await waitFor('the message box to close', () => u.dialogsOf(thread).length === 0, BOX_WAIT_MS);
}

/** No resets nothing, Yes resets: `log` (Mabel.log) says so only once it's done. */
export async function checkResetPairing(u, hwnd, log, waitFor) {
    const done = () => fs.readFileSync(log, 'utf8').split(RESET_DONE).length - 1;
    const before = done();
    await answerResetAndClose(u, hwnd, IDNO, waitFor);
    await new Promise(r => setTimeout(r, NO_SETTLE_MS));
    if (done() !== before) throw new Error('TRAY-13: No in the message box factory reset');
    console.log('ok   TRAY-13: Factory reset asks in a message box, and No resets nothing');
    await answerResetAndClose(u, hwnd, IDYES, waitFor);
    await waitFor(`"${RESET_DONE}" in Mabel.log`, () => done() > before, DONE_WAIT_MS);
    /* a late reset from the No would show as a second line */
    await new Promise(r => setTimeout(r, NO_SETTLE_MS));
    if (done() !== before + 1) throw new Error(`TRAY-13: ${done() - before} resets for one Yes`);
    console.log('ok   TRAY-13: Yes resets pairing (Mabel.log)');
}

const WM_CLOSE = 0x0010;
const allClosed = (u, thread) => u.dialogsOf(thread).length === 0;

/* What the boxes left on the tray's thread say, for a failure's message. */
const boxesOn = (u, thread) =>
    JSON.stringify(
        u.dialogsOf(thread).map(d => ({
            caption: u.textOf(d),
            texts: u.childTexts(d, 'Static'),
            buttons: u.childTexts(d, 'Button'),
            defaultId: u.defaultButtonOf(d),
        })),
    );

/* OK clicked, as the player clicks it (BM_CLICK). A posted WM_COMMAND of IDOK, the button's
 * own id (DM_GETDEFID gives 1), left an MB_OK box open on both runners while WM_CLOSE closed it
 * (CI, 2026-12-19), so the check does what a player does. If
 * it stays, the failure names what is open, and WM_CLOSE takes it away for the steps after. */
async function closeFailureBox(u, thread, box, waitFor) {
    if (!u.clickButton(box, 'OK')) {
        throw new Error(`TRAY-13: the failure's box has no OK button: ${boxesOn(u, thread)}`);
    }
    try {
        await waitFor("the failure's box to close", () => allClosed(u, thread), BOX_WAIT_MS);
        return;
    } catch {
        const open = boxesOn(u, thread);
        u.post(box, WM_CLOSE, 0n, 0n);
        let byClose = true;
        await waitFor('WM_CLOSE to close it', () => allClosed(u, thread), BOX_WAIT_MS).catch(
            () => (byClose = false),
        );
        throw new Error(
            `TRAY-13: the failure's box stayed open after a click on OK: ${open}; WM_CLOSE ${byClose ? 'closed it' : 'left it open too'}`,
        );
    }
}

/** Yes with pairing.json unwritable (a folder in its place, which no rename replaces): the
 * reset fails, Mabel.log says why, and the tray says it failed in a box of its own, in the
 * core's words only. `home` is Mabel's home folder (its config is `.config/mabel`). */
export async function checkResetPairingFails(u, hwnd, { log, home }, waitFor) {
    const failed = () => fs.readFileSync(log, 'utf8').split(RESET_FAILED_LOGGED).length - 1;
    const file = path.join(home, '.config', 'mabel', 'pairing.json');
    const before = failed();
    fs.rmSync(file, { force: true });
    fs.mkdirSync(file);
    try {
        const thread = await answerReset(u, hwnd, IDYES, waitFor);
        /* the question may still be closing: the failure's box is told by its text */
        const box = await waitFor(
            'the message that Factory reset failed',
            () =>
                u
                    .dialogsOf(thread)
                    .find(d => u.childTexts(d, 'Static').includes(RESET_FAILED_TEXT)) ?? null,
            DONE_WAIT_MS,
        );
        const caption = u.textOf(box);
        if (caption !== RESET_CAPTION) {
            throw new Error(
                `TRAY-13: the failure's box is titled "${caption}", not "${RESET_CAPTION}"`,
            );
        }
        if (failed() !== before + 1) {
            throw new Error(`TRAY-13: Mabel.log holds ${failed() - before} failed resets, not 1`);
        }
        await closeFailureBox(u, thread, box, waitFor);
    } finally {
        fs.rmSync(file, REMOVE_AFTER_EXIT);
    }
    console.log(
        "ok   TRAY-13: a reset that can't be written says so in a message box, and why in Mabel.log",
    );
}

/* a thread that runs the tray, in a Node that then exits at once: Node can't end a thread
 * waiting inside GetMessageW, so without the tray's heartbeat this exit would never finish */
const EXIT_SCRIPT = `
import { Worker } from 'node:worker_threads';
const [bundle, koffiPath, iconPath] = process.argv.slice(1);
const worker = new Worker(bundle, {
    execArgv: [],
    workerData: { kind: 'mabel-tray', koffiPath, iconPath, title: 'Mabel exit check',
        tip: 'Mabel', status: new SharedArrayBuffer(516) },
});
worker.on('message', m => { if (m.type === 'ready') process.exit(0); });
worker.on('error', e => { console.error(e); process.exit(2); });
`;
/* room for a loaded runner to start the bundle; the exit itself takes a heartbeat (0.5 s) */
const EXIT_WAIT_MS = 60_000;

/* in the pinned node.exe Mabel.exe is made from: that exe runs only its own script */
export function checkExit(dir, koffiPath) {
    const app = path.join(dir, 'app');
    const node = pinnedNodeExe(REPO);
    try {
        const r = spawnSync(
            node,
            [
                '--input-type=module',
                '-e',
                EXIT_SCRIPT,
                path.join(app, 'mabel.mjs'),
                koffiPath,
                path.join(app, 'mabel.ico'),
            ],
            { encoding: 'utf8', timeout: EXIT_WAIT_MS, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        if (r.error || r.status !== 0) {
            throw new Error(
                `a Node with the tray up didn't exit (${r.error?.message ?? `exit ${r.status}`}): ${r.stderr}`,
            );
        }
    } finally {
        fs.rmSync(path.dirname(node), REMOVE_AFTER_EXIT);
    }
    console.log('ok   TRAY-06: a Node with the tray up exits when it exits (crash, stop)');
}

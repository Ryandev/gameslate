/*
 * Steps of tools/windows-tray-check.mjs (docs/specs/windows-tray.md), Windows only: Reset pairing
 * (TRAY-13) posted to the tray's window as its menu item posts it, its message box read back,
 * then answered No (nothing is reset) and Yes (GameSlate.log says it's reset); and a Node with
 * the tray up exiting at once (TRAY-06). Reset's ids and texts are copies of tray-menu.ts' (a
 * tool runs no TypeScript); tests/windows-setup.test.ts fails when they drift.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinnedNodeExe } from './package-windows-tester.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const WM_COMMAND = 0x0111;
/* MessageBoxW's buttons, as WM_COMMAND ids to its dialog */
const IDYES = 6;
const IDNO = 7;
/* tray-menu.ts: MENU_IDS['reset-pairing'] and RESET_PAIRING_QUESTION, and TrayCommands' log line */
export const RESET_MENU_ID = 4;
export const RESET_CAPTION = 'Reset pairing';
export const RESET_TEXT =
    'Remove every paired device and pending code? Each device would have to be added again.';
export const RESET_DONE = '[tray] Reset pairing: every paired device and pending code is removed';
const BOX_WAIT_MS = 10_000;
/* a reset by mistake after No would be logged within this */
const NO_SETTLE_MS = 3000;
const DONE_WAIT_MS = 30_000;

/* Reset pairing asked for, its message box read back and answered with `button` */
async function answerReset(u, hwnd, button, waitFor) {
    const { thread } = u.pidOf(hwnd);
    u.post(hwnd, WM_COMMAND, BigInt(RESET_MENU_ID), 0n);
    const [box] = await waitFor(
        "Reset pairing's message box",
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
    await waitFor('the message box to close', () => u.dialogsOf(thread).length === 0, BOX_WAIT_MS);
}

/** No resets nothing, Yes resets: `log` (GameSlate.log) says so only once it's done. */
export async function checkResetPairing(u, hwnd, log, waitFor) {
    const done = () => fs.readFileSync(log, 'utf8').split(RESET_DONE).length - 1;
    const before = done();
    await answerReset(u, hwnd, IDNO, waitFor);
    await new Promise(r => setTimeout(r, NO_SETTLE_MS));
    if (done() !== before) throw new Error('TRAY-13: No in the message box reset pairing');
    console.log('ok   TRAY-13: Reset pairing asks in a message box, and No resets nothing');
    await answerReset(u, hwnd, IDYES, waitFor);
    await waitFor(`"${RESET_DONE}" in GameSlate.log`, () => done() > before, DONE_WAIT_MS);
    /* a late reset from the No would show as a second line */
    await new Promise(r => setTimeout(r, NO_SETTLE_MS));
    if (done() !== before + 1) throw new Error(`TRAY-13: ${done() - before} resets for one Yes`);
    console.log('ok   TRAY-13: Yes resets pairing (GameSlate.log)');
}

/* a thread that runs the tray, in a Node that then exits at once: Node can't end a thread
 * waiting inside GetMessageW, so without the tray's heartbeat this exit would never finish */
const EXIT_SCRIPT = `
import { Worker } from 'node:worker_threads';
const [bundle, koffiPath, iconPath] = process.argv.slice(1);
const worker = new Worker(bundle, {
    execArgv: [],
    workerData: { kind: 'gameslate-tray', koffiPath, iconPath, title: 'GameSlate exit check',
        tip: 'GameSlate', status: new SharedArrayBuffer(516) },
});
worker.on('message', m => { if (m.type === 'ready') process.exit(0); });
worker.on('error', e => { console.error(e); process.exit(2); });
`;
/* room for a loaded runner to start the bundle; the exit itself takes a heartbeat (0.5 s) */
const EXIT_WAIT_MS = 60_000;

/* in the pinned node.exe GameSlate.exe is made from: that exe runs only its own script */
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
                path.join(app, 'gameslate.mjs'),
                koffiPath,
                path.join(app, 'gameslate.ico'),
            ],
            { encoding: 'utf8', timeout: EXIT_WAIT_MS, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        if (r.error || r.status !== 0) {
            throw new Error(
                `a Node with the tray up didn't exit (${r.error?.message ?? `exit ${r.status}`}): ${r.stderr}`,
            );
        }
    } finally {
        fs.rmSync(path.dirname(node), { recursive: true, force: true });
    }
    console.log('ok   TRAY-06: a Node with the tray up exits when it exits (crash, stop)');
}

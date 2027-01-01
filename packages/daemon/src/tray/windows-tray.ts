import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { currentOs, loadKoffi } from '@mabelguide/sources';
import { pageFor } from '../cli/commands.js';
import { besideBundle } from '../attach/own-readers.js';
import { startTray, type Tray } from './tray.js';
import { statusLine, TrayCommands } from './menu.js';
import { bindPostMessage } from './user32.js';
import type { MabelStop } from '../cli/stop.js';
import type { MabelDaemon } from '../server.js';
import type { Pairing } from '../pairing/pairing.js';
import type { ConnectPhone } from '../pairing/connect-phone.js';
import { carryOut } from '../cli/install-open.js';
import { thisComputer, type Host } from '../loopback-commands.js';

/*
 * The daemon's wiring of the Windows tray (docs/specs/windows-tray.md): which files it reads, what
 * its commands do, and the page a click opens.
 */

/** Opens `page` in this computer's browser, and hands `started` whether its program started.
 * explorer.exe answers 1 even when it opened the page: only a failure to start it is said. */
export function openPage(
    page: { program: string; url: string },
    log: (line: string) => void,
    started: (ok: boolean) => void = () => {},
): void {
    log(`  Opening ${page.url} in this computer's browser`);
    execFile(page.program, [page.url], () => {})
        .on('spawn', () => started(true))
        .on('error', e => {
            log(`[open] ${e.message}`);
            started(false);
        });
}

export interface TrayHooks {
    /** the game Mabel reads, by id; and its pairing, which Factory reset resets once the
     * player said Yes in the tray's message box (PAIRING-18, TRAY-13) */
    daemon: Pick<MabelDaemon, 'activeGame'> & {
        /** the PC's ask for the Connect card (FIRSTRUN-03, 04) */
        connect: Pick<ConnectPhone, 'fromPc'>;
        pairing: Pick<Pairing, 'resetByPc' | 'shareLink'>;
    };
    /** this computer's screen, elevation and opener, which a Factory reset's opening of the
     * page reads (PAIRING-65): the tray runs inside Mabel, so its facts are its own */
    opening: Host;
    /** the game's display name */
    titleOf: (gameId: string) => string;
    /** the daemon's own stop, whose status Mabel.cmd reads */
    stop: Pick<MabelStop, 'restart' | 'quit'>;
    log: (line: string) => void;
}

/** After a reset that worked, the PC's browser opens Mabel's page once, or the link goes to
 * the log (TRAY-13, PAIRING-65): install's rules, on the facts this process knows itself. */
async function openAfterReset(port: number, hooks: TrayHooks): Promise<void> {
    const { opening, daemon, log } = hooks;
    await carryOut(
        {
            port,
            env: opening.env,
            desktop: opening.desktop,
            uid: opening.uid,
            /* Windows has no owners of the settings folder (PAIRING-58): elevation is the check */
            settingsOwner: undefined,
            /* the reset has just removed every device */
            main: 'none',
            gameRunning: daemon.activeGame() !== null,
            shareLink: daemon.pairing.shareLink(),
            afterReset: true,
        },
        { open: opening.open, say: line => log(`[tray] ${line}`) },
    );
}

/** The tray's Connect a phone or tablet (FIRSTRUN-03, 04): the player's own choice at the PC, so
 * the daemon turns the network on when it has a primary device (and leaves it off when it has none),
 * then the PC's browser opens Mabel's page, which shows the card. */
async function connectFromTray(port: number, hooks: TrayHooks): Promise<void> {
    const { opening, daemon, log } = hooks;
    try {
        const outcome = await daemon.connect.fromPc();
        if (outcome.problem !== null) log(`[tray] ${outcome.problem}`);
        const page = pageFor(port, opening.desktop, opening.env);
        if (!(await opening.open(page.program, page.url)))
            log(`[tray] couldn't open the browser: open ${page.url} on this PC`);
    } catch (e) {
        /* Recovered: a failed ask or opener is logged, the player's choice changes nothing else */
        log(`[tray] connect: ${e instanceof Error ? e.message : String(e)}`);
    }
}

/** What the tray's commands do in the daemon: Factory reset is the daemon's own (TRAY-13). */
export function trayCommands(port: number, hooks: TrayHooks): TrayCommands {
    return new TrayCommands({
        openPage: () => openPage(pageFor(port, currentOs().desktop, process.env), hooks.log),
        /* connectFromTray never throws: its failures are in the log */
        connect: () => void connectFromTray(port, hooks),
        factoryReset: () => {
            hooks.daemon.pairing.resetByPc();
            /* written: from here the reset stands, whatever the opening does */
            void openAfterReset(port, hooks);
        },
        restart: refused => {
            /* nothing to await: a refusal is told, and a restart ends the process */
            void hooks.stop.restart().then(why => {
                if (why !== null) refused(why);
            });
        },
        quit: () => hooks.stop.quit(),
        log: hooks.log,
    });
}

/** The tray icon, in the tester's build on Windows only (`appDir` is set by Mabel.cmd, which
 * starts Mabel again when it exits with RESTART_STATUS: Restart relies on it). */
export function startWindowsTray(
    appDir: string | undefined,
    port: number,
    hooks: Omit<TrayHooks, 'opening'>,
    opening: Host = thisComputer(),
): Tray | null {
    if (!currentOs().desktop.tray || appDir === undefined) return null;
    const { log } = hooks;
    let post: ReturnType<typeof bindPostMessage> | null = null;
    return startTray({
        /* the bundle, which runs the tray's thread too (cli.ts dispatches on its data) */
        entryFile: fileURLToPath(import.meta.url),
        koffiPath: besideBundle('koffi.node'),
        iconPath: besideBundle('mabel.ico'),
        port,
        status: () => {
            const gameId = hooks.daemon.activeGame();
            return statusLine(gameId === null ? null : hooks.titleOf(gameId));
        },
        commands: trayCommands(port, { ...hooks, opening }),
        postMessage: () =>
            (post ??= bindPostMessage(
                loadKoffi(besideBundle('koffi.node'), 'shows its tray icon'),
            )),
        log,
    });
}

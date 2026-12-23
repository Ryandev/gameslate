import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { currentOs, loadKoffi } from '@gameslate/sources';
import { pageFor } from '../cli/commands.js';
import { besideBundle } from '../attach/own-readers.js';
import { startTray, type Tray } from './tray.js';
import { statusLine, TrayCommands } from './menu.js';
import { bindPostMessage } from './user32.js';
import { RESTART_TO_UPDATE } from '../updates/tester-updater.js';
import type { GameSlateDaemon } from '../server.js';
import type { Pairing } from '../pairing/pairing.js';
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
    /** the game GameSlate reads, by id; and its pairing, which Factory reset resets once the
     * player said Yes in the tray's message box (PAIRING-18, TRAY-13) */
    daemon: Pick<GameSlateDaemon, 'activeGame'> & {
        pairing: Pick<Pairing, 'resetByPc' | 'shareLink'>;
    };
    /** this computer's screen, elevation and opener, which a Factory reset's opening of the
     * page reads (PAIRING-65): the tray runs inside GameSlate, so its facts are its own */
    opening: Host;
    /** the game's display name */
    titleOf: (gameId: string) => string;
    /** the daemon's own shutdown, with the exit code GameSlate.cmd reads */
    shutdown: (code: number) => Promise<void>;
    log: (line: string) => void;
}

/** After a reset that worked, the PC's browser opens GameSlate's page once, or the link goes to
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

/** What the tray's commands do in the daemon: Factory reset is the daemon's own (TRAY-13). */
export function trayCommands(port: number, hooks: TrayHooks): TrayCommands {
    return new TrayCommands({
        openPage: () => openPage(pageFor(port, currentOs().desktop, process.env), hooks.log),
        factoryReset: () => {
            hooks.daemon.pairing.resetByPc();
            /* written: from here the reset stands, whatever the opening does */
            void openAfterReset(port, hooks);
        },
        restart: () => void hooks.shutdown(RESTART_TO_UPDATE),
        quit: () => void hooks.shutdown(0),
        log: hooks.log,
    });
}

/** The tray icon, in the tester's build on Windows only (`appDir` is set by GameSlate.cmd, which
 * starts GameSlate again when it exits with RESTART_TO_UPDATE: Restart relies on it). */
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
        iconPath: besideBundle('gameslate.ico'),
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

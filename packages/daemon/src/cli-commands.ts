import { SECURITY_NOTICE } from '@gameslate/sdk';
import type { ScreenUrls } from './mdns.js';

/* What `gameslate <subcommand>` does, and what it prints, apart from the CLI's start-up (cli.ts
 * runs on import, so this is the part a test can reach). */

const COMMANDS = ['daemon', 'status', 'open', 'pairing', 'run', 'extract-assets', 'drive'] as const;
export type Command = (typeof COMMANDS)[number];

export const USAGE = `Usage: gameslate [command]
  daemon            serve the web app and stream game state (the default)
  status            print the links to open on a phone
  open              open the GameSlate running on this computer in the browser
  pairing [reset]   add a device that may install plugins and build maps, or remove them all
  run -- <game>     run a game under the launch wrapper
  extract-assets <game> [--input <file> ... | --input-dir <folder>] [--out-dir <folder>]
  drive <command>   drive an emulator for verification (gameslate drive --help)`;

/* `pair` printed a pairing token's link until 2026-12-12; someone may still type it */
const REMOVED: Readonly<Record<string, string>> = {
    pair: '`gameslate pairing` adds a device, and `gameslate pairing reset` removes them all.',
};

/** The command `args` names, or what to print and exit 2 with (an unknown one never starts a
 * daemon in the background of a typo). */
export function commandOf(args: readonly string[]): Command | { exit: 2; message: string } {
    const sub = args[0] ?? 'daemon';
    const known = COMMANDS.find(c => c === sub);
    if (known) return known;
    return { exit: 2, message: REMOVED[sub] ?? `Unknown command "${sub}".\n${USAGE}` };
}

/** The links to open on a phone, and what the connection protects and what it doesn't
 * (PAIRING-21): printed by `status` and when the daemon starts. While other devices may not
 * connect (NETWORK-01), this computer's link instead, and where the switch is (NETWORK-12). */
export function linkLines(urls: ScreenUrls, lan: boolean, port: number): string[] {
    if (!lan)
        return [
            `  Open on this computer: ${localPage(port)}`,
            "  Other devices on the network can't connect: to let them, open Settings → Share with another device on this computer.",
        ];
    return [
        `  Open on a phone: ${urls.lanUrl ?? urls.mdnsUrl}`,
        `  mDNS alias:      ${urls.mdnsUrl}`,
        `  ${SECURITY_NOTICE}`,
    ];
}

/** GameSlate's page on this computer, which answers whether or not other devices may connect. */
export function localPage(port: number): string {
    return `http://localhost:${port}/`;
}

/* GAMESLATE_OPEN_PAGE's values (pageToOpen); empty is unset */
const OPEN_PAGE_VALUES = ['', '0', '1', 'first-run'];

/** Lines the daemon prints at start for settings that do nothing. */
export function startupNotices(env: Readonly<Record<string, string | undefined>>): string[] {
    /* GAMESLATE_REQUIRE_TOKEN asked for a pairing token before changes, until 2026-12-12; pairing
     * came back on 2026-12-18 without it (PAIRING-11) */
    const notices =
        env.GAMESLATE_REQUIRE_TOKEN === undefined
            ? []
            : [
                  "  GAMESLATE_REQUIRE_TOKEN has no effect: devices are paired from GameSlate's page on this PC (Settings → Share with another device).",
              ];
    const open = env.GAMESLATE_OPEN_PAGE;
    if (open !== undefined && !OPEN_PAGE_VALUES.includes(open)) {
        notices.push(
            `  GAMESLATE_OPEN_PAGE=${open} opens nothing: it takes 1 (every start), first-run or 0.`,
        );
    }
    return notices;
}

/** Whether the daemon scans /proc for games (DirectAttach): not when GAMESLATE_DIRECT_ATTACH=0
 * (demo runs mustn't touch the machine's games), and only where there is a /proc (NETCMD-16). */
export function directAttachOn(
    env: Readonly<Record<string, string | undefined>>,
    platform: NodeJS.Platform,
): boolean {
    return env.GAMESLATE_DIRECT_ATTACH !== '0' && platform === 'linux';
}

/** The daemon's own page on this computer, and the program that opens it in the browser: its
 * localhost link, which answers whether or not other devices may connect (NETWORK-11); Share
 * draws the network link from the PC's answer. Never a URL from a plugin or the network. */
export function pageFor(port: number, platform: NodeJS.Platform): { program: string; url: string } {
    return {
        program: platform === 'win32' ? 'explorer.exe' : 'xdg-open',
        url: localPage(port),
    };
}

/** The page the daemon opens by itself once it listens, or null (WINDOWS-13, TRAY-07): every
 * start when the launcher sets GAMESLATE_OPEN_PAGE=1; with `first-run` (the tester's
 * GameSlate.cmd), only on the start that made GameSlate's settings, its first on this account. */
export function pageToOpen(
    env: Readonly<Record<string, string | undefined>>,
    port: number,
    platform: NodeJS.Platform,
    firstRun: boolean,
): { program: string; url: string } | null {
    const ask = env.GAMESLATE_OPEN_PAGE;
    if (ask === '1' || (ask === 'first-run' && firstRun)) return pageFor(port, platform);
    return null;
}

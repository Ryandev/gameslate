import { UNSECURED_NOTICE } from './access.js';
import type { ScreenUrls } from './mdns.js';

/* What `gameslate <subcommand>` does, and what it prints, apart from the CLI's start-up (cli.ts
 * runs on import, so this is the part a test can reach). */

const COMMANDS = ['daemon', 'status', 'run', 'extract-assets', 'drive'] as const;
export type Command = (typeof COMMANDS)[number];

export const USAGE = `Usage: gameslate [command]
  daemon            serve the web app and stream game state (the default)
  status            print the links to open on a phone
  run -- <game>     run a game under the launch wrapper
  extract-assets <game> [--input <file> ... | --input-dir <folder>] [--out-dir <folder>]
  drive <command>   drive an emulator for verification (gameslate drive --help)`;

/* `pair` printed a pairing link until 2026-12-12; someone may still type it */
const REMOVED: Readonly<Record<string, string>> = {
    pair: 'There is no pairing since 2026-12-12: every screen on your network can open GameSlate. `gameslate status` prints the links.',
};

/** The command `args` names, or what to print and exit 2 with (an unknown one never starts a
 * daemon in the background of a typo). */
export function commandOf(args: readonly string[]): Command | { exit: 2; message: string } {
    const sub = args[0] ?? 'daemon';
    const known = COMMANDS.find(c => c === sub);
    if (known) return known;
    return { exit: 2, message: REMOVED[sub] ?? `Unknown command "${sub}".\n${USAGE}` };
}

/** The links to open on a phone, and the notice that anyone on the network can use them
 * (SETTINGS-22): printed by `status` and when the daemon starts. */
export function linkLines(urls: ScreenUrls): string[] {
    return [
        `  Open on a phone: ${urls.lanUrl ?? urls.mdnsUrl}`,
        `  mDNS alias:      ${urls.mdnsUrl}`,
        `  ${UNSECURED_NOTICE}`,
    ];
}

/** Lines the daemon prints at start for settings that no longer do anything. */
export function startupNotices(env: Readonly<Record<string, string | undefined>>): string[] {
    /* GAMESLATE_REQUIRE_TOKEN asked for a pairing token before changes, until 2026-12-12 */
    return env.GAMESLATE_REQUIRE_TOKEN === undefined
        ? []
        : ['  GAMESLATE_REQUIRE_TOKEN has no effect: there is no pairing since 2026-12-12.'];
}

/** Whether the daemon scans /proc for games (DirectAttach): not when GAMESLATE_DIRECT_ATTACH=0
 * (demo runs mustn't touch the machine's games), and only where there is a /proc (NETCMD-16). */
export function directAttachOn(
    env: Readonly<Record<string, string | undefined>>,
    platform: NodeJS.Platform,
): boolean {
    return env.GAMESLATE_DIRECT_ATTACH !== '0' && platform === 'linux';
}

/** The page the tester's launcher (GameSlate.cmd) asks the daemon to open on the laptop once
 * it listens, and the program that opens it, or null when it isn't asked (WINDOWS-13): the
 * daemon's own network link, so the QR code the page draws is one a phone can reach, and the
 * launcher and the QR never disagree. Never a URL from a plugin or the network. */
export function pageToOpen(
    env: Readonly<Record<string, string | undefined>>,
    urls: ScreenUrls,
    platform: NodeJS.Platform,
): { program: string; url: string } | null {
    if (env.GAMESLATE_OPEN_PAGE !== '1') return null;
    return {
        program: platform === 'win32' ? 'explorer.exe' : 'xdg-open',
        url: urls.lanUrl ?? urls.mdnsUrl,
    };
}

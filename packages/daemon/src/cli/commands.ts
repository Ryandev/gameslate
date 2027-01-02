import {
    SECURITY_NOTICE,
    authorityEndingText,
    authorityText,
    guard,
    type NetworkAccessResponse,
    type PairingView,
} from '@mabelguide/sdk';
import type { OsDesktop } from '@mabelguide/sources';

/* What `mabel <subcommand>` does, and what it prints, apart from the CLI's start-up (cli.ts
 * runs on import, so this is the part a test can reach). */

const COMMANDS = [
    'daemon',
    'status',
    'open',
    'install-open',
    'connect',
    'pairing',
    'certificate',
    'run',
    'extract-assets',
    'drive',
    'installer-offer',
    'apply-update',
] as const;
export type Command = (typeof COMMANDS)[number];

/** What `mabel` prints with no sense to make of its arguments; `command` is Mabel's command as this system
 * has it (`Os.mabelCommand`, LINUXINSTALL-80). */
export const usageFor = (command: string) => `Usage: ${command} [command]
  daemon            serve the web app and stream game state (the default)
  status            where Mabel stands: its links, certificate and paired devices
  open              open the Mabel running on this computer in the browser
  install-open      what an install ends with: open Mabel's page for setting up this PC, or print its link
  connect           open Mabel's page on this computer with the code a phone or tablet scans
  pairing [reset]   add a device that may install plugins and build maps, or remove them all
  pairing list|main list the paired devices, or make one the primary device
  certificate reset make a new Mabel's certificate: every device then installs it again
  run -- <game>     run a game under the launch wrapper
  extract-assets <game> [--input <file> ... | --input-dir <folder>] [--out-dir <folder>]
  drive <command>   drive an emulator for verification (${command} drive --help)
  installer-offer   print the plugins the Windows installer offers, as JSON (the installer's build reads it)
  apply-update      install the update Mabel asked for (mabel-update.service runs it on Linux)`;

/* `pair` printed a pairing token's link until 2026-12-12; someone may still type it */
const removedText = (command: string): Readonly<Record<string, string>> => ({
    pair: `\`${command} pairing\` adds a device, and \`${command} pairing reset\` removes them all.`,
});

/** The command `args` names, or what to print and exit 2 with (an unknown one never starts a
 * daemon in the background of a typo). */
export function commandOf(
    args: readonly string[],
    command: string,
): Command | { exit: 2; message: string } {
    const sub = args[0] ?? 'daemon';
    const known = COMMANDS.find(c => c === sub);
    if (known) return known;
    return {
        exit: 2,
        message: removedText(command)[sub] ?? `Unknown command "${sub}".\n${usageFor(command)}`,
    };
}

/** The PC's own pairing view: its devices and pending codes. */
export type PcPairing = Extract<PairingView, { asker: 'pc' }>;

const NOT_THE_PC = 'Mabel didn’t take this as the PC itself.';

/** Where Mabel stands, printed by `status` and when the daemon starts (PAIRING-20): while
 * other devices may connect, the links they open, Mabel's certificate to compare (and,
 * when it ends before a new server certificate would, that it needs remaking: PAIRING-35), the
 * devices, a failed minute check (PAIRING-39) and what the connection protects (PAIRING-21).
 * While they can't (NETWORK-01), this computer's link instead, and where the switch is
 * (NETWORK-12). Throws on an answer meant for another device: it has no fingerprint. */
export function statusLines(
    network: NetworkAccessResponse,
    pairing: PairingView,
    port: number,
    command: string,
): string[] {
    guard(pairing.asker === 'pc', NOT_THE_PC);
    const main = mainDeviceLine(pairing, port);
    if (!network.lan)
        return [
            `  Open on this computer: ${localPage(port)}`,
            "  Other devices on the network can't connect: to let them, open Settings → Share with another device on this computer.",
            `  ${main}`,
        ];
    guard(network.authority !== null, NOT_THE_PC);
    return [
        `  Set up a phone or tablet: ${network.link}`,
        ...(network.addressLink === null ? [] : [`  If that doesn't open: ${network.addressLink}`]),
        `  The secure app: ${network.secureLink}`,
        `  ${authorityText(network.authority)}`,
        ...(network.authority.endsEarly
            ? [`  ${authorityEndingText(network.authority, command)}`]
            : []),
        `  ${main}`,
        `  ${devicesLine(pairing)}`,
        ...(network.checkProblem === null ? [] : [`  ${network.checkProblem}`]),
        `  ${SECURITY_NOTICE}`,
    ];
}

/** Who the primary device is, or that there is none and how one becomes it (PAIRING-64). The
 * name is the core's own words from the device's browser, never what the device sent. */
function mainDeviceLine(pairing: PcPairing, port: number): string {
    switch (pairing.main) {
        case 'none':
            return `No primary device yet: the first device to open Mabel becomes it. Open ${localPage(port)}.`;
        case 'pc':
            return "Primary device: this PC's own browser";
        case 'device': {
            const main = pairing.devices.find(d => d.main);
            guard(main !== undefined, 'Mabel has a primary device its list does not show.');
            return `Primary device: ${main.name}`;
        }
    }
}

function devicesLine(pairing: PcPairing): string {
    const codes = pairing.pending.length;
    return `${pairing.devices.length} paired, ${codes} pairing ${codes === 1 ? 'code' : 'codes'} waiting.`;
}

/** Mabel's page on this computer, which answers whether or not other devices may connect. */
export function localPage(port: number): string {
    return `http://localhost:${port}/`;
}

/* MABEL_OPEN_PAGE's values (pageToOpen); empty is unset */
const OPEN_PAGE_VALUES = ['', '0', '1', 'first-run'];

/** Lines the daemon prints at start for settings that do nothing. */
export function startupNotices(env: Readonly<Record<string, string | undefined>>): string[] {
    /* MABEL_REQUIRE_TOKEN asked for a pairing token before changes, until 2026-12-12; pairing
     * came back on 2026-12-18 without it (PAIRING-11) */
    const notices =
        env.MABEL_REQUIRE_TOKEN === undefined
            ? []
            : [
                  "  MABEL_REQUIRE_TOKEN has no effect: devices are paired from Mabel's page on this PC (Settings → Share with another device).",
              ];
    const open = env.MABEL_OPEN_PAGE;
    if (open !== undefined && !OPEN_PAGE_VALUES.includes(open)) {
        notices.push(
            `  MABEL_OPEN_PAGE=${open} opens nothing: it takes 1 (every start), first-run or 0.`,
        );
    }
    return notices;
}

/** Whether the daemon scans /proc for games (DirectAttach): not when MABEL_DIRECT_ATTACH=0
 * (demo runs mustn't touch the machine's games), and only where there is a /proc (NETCMD-16). */
export function directAttachOn(
    env: Readonly<Record<string, string | undefined>>,
    desktop: OsDesktop,
): boolean {
    return env.MABEL_DIRECT_ATTACH !== '0' && desktop.directAttach;
}

/** The daemon's own page on this computer, and the program that opens it in the browser: its
 * localhost link, which answers whether or not other devices may connect (NETWORK-11); Share
 * draws the network link from the PC's answer. Never a URL from a plugin or the network. */
export function pageFor(
    port: number,
    desktop: OsDesktop,
    env: NodeJS.ProcessEnv,
): { program: string; url: string } {
    return {
        /* read when the page is opened, so a missing SystemRoot stops an open, not a start that
         * opens nothing (MABEL_OPEN_PAGE=0) */
        get program() {
            return desktop.pageOpener(env);
        },
        url: localPage(port),
    };
}

/** The page the daemon opens by itself once it listens, or null (WINDOWS-13, TRAY-07): every
 * start when the launcher sets MABEL_OPEN_PAGE=1; with `first-run` (the tester's
 * Mabel.cmd), only on the start that made Mabel's settings, its first on this account. */
export function pageToOpen(
    env: Readonly<Record<string, string | undefined>>,
    port: number,
    desktop: OsDesktop,
    firstRun: boolean,
): { program: string; url: string } | null {
    const ask = env.MABEL_OPEN_PAGE;
    if (ask === '1' || (ask === 'first-run' && firstRun)) return pageFor(port, desktop, env);
    return null;
}

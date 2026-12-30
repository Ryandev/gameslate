import {
    SECURITY_NOTICE,
    authorityEndingText,
    authorityText,
    guard,
    type NetworkAccessResponse,
    type PairingView,
} from '@gameslate/sdk';
import type { OsDesktop } from '@gameslate/sources';

/* What `gameslate <subcommand>` does, and what it prints, apart from the CLI's start-up (cli.ts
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
] as const;
export type Command = (typeof COMMANDS)[number];

export const USAGE = `Usage: gameslate [command]
  daemon            serve the web app and stream game state (the default)
  status            where GameSlate stands: its links, certificate and paired devices
  open              open the GameSlate running on this computer in the browser
  install-open      what an install ends with: open GameSlate's page for setting up this PC, or print its link
  connect           open GameSlate's page on this computer with the code a phone or tablet scans
  pairing [reset]   add a device that may install plugins and build maps, or remove them all
  pairing list|main list the paired devices, or make one the primary device
  certificate reset make a new GameSlate's certificate: every device then installs it again
  run -- <game>     run a game under the launch wrapper
  extract-assets <game> [--input <file> ... | --input-dir <folder>] [--out-dir <folder>]
  drive <command>   drive an emulator for verification (gameslate drive --help)
  installer-offer   print the plugins the Windows installer offers, as JSON (the installer's build reads it)`;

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

/** The PC's own pairing view: its devices and pending codes. */
export type PcPairing = Extract<PairingView, { asker: 'pc' }>;

const NOT_THE_PC = 'GameSlate didn’t take this as the PC itself.';

/** Where GameSlate stands, printed by `status` and when the daemon starts (PAIRING-20): while
 * other devices may connect, the links they open, GameSlate's certificate to compare (and,
 * when it ends before a new server certificate would, that it needs remaking: PAIRING-35), the
 * devices, a failed minute check (PAIRING-39) and what the connection protects (PAIRING-21).
 * While they can't (NETWORK-01), this computer's link instead, and where the switch is
 * (NETWORK-12). Throws on an answer meant for another device: it has no fingerprint. */
export function statusLines(
    network: NetworkAccessResponse,
    pairing: PairingView,
    port: number,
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
        ...(network.authority.endsEarly ? [`  ${authorityEndingText(network.authority)}`] : []),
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
            return `No primary device yet: the first device to open GameSlate becomes it. Open ${localPage(port)}.`;
        case 'pc':
            return "Primary device: this PC's own browser";
        case 'device': {
            const main = pairing.devices.find(d => d.main);
            guard(main !== undefined, 'GameSlate has a primary device its list does not show.');
            return `Primary device: ${main.name}`;
        }
    }
}

function devicesLine(pairing: PcPairing): string {
    const codes = pairing.pending.length;
    return `${pairing.devices.length} paired, ${codes} pairing ${codes === 1 ? 'code' : 'codes'} waiting.`;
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
    desktop: OsDesktop,
): boolean {
    return env.GAMESLATE_DIRECT_ATTACH !== '0' && desktop.directAttach;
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
         * opens nothing (GAMESLATE_OPEN_PAGE=0) */
        get program() {
            return desktop.pageOpener(env);
        },
        url: localPage(port),
    };
}

/** The page the daemon opens by itself once it listens, or null (WINDOWS-13, TRAY-07): every
 * start when the launcher sets GAMESLATE_OPEN_PAGE=1; with `first-run` (the tester's
 * GameSlate.cmd), only on the start that made GameSlate's settings, its first on this account. */
export function pageToOpen(
    env: Readonly<Record<string, string | undefined>>,
    port: number,
    desktop: OsDesktop,
    firstRun: boolean,
): { program: string; url: string } | null {
    const ask = env.GAMESLATE_OPEN_PAGE;
    if (ask === '1' || (ask === 'first-run' && firstRun)) return pageFor(port, desktop, env);
    return null;
}

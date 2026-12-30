import { execFile } from 'node:child_process';
import { z } from 'zod';
import { NetworkAccessResponseSchema } from '@gameslate/sdk';
import type { OsDesktop } from '@gameslate/sources';
import { askRunningCopy, NoAnswerError } from '../pairing/cli.js';
import { localPage } from './commands.js';

/*
 * What the install does about opening GameSlate's own page (docs/specs/pairing.md, PAIRING-47..49,
 * 52..55, 58): `gameslate install-open`, the install's last step. It opens
 * `http://localhost:<port>/` in the PC's browser once, and only when GameSlate has no primary device
 * yet, the session has a screen and is the player's own, and no game runs. In every other case it
 * opens nothing and prints the link. It claims nothing: a device's own load does (PAIRING-61), so
 * it only asks.
 */

/** Whether GameSlate has a primary device, as the PC's own view says it (PAIRING-59, 64); `unknown`
 * when no answer says: that is never taken for `none`. */
export type MainState = 'none' | 'pc' | 'device' | 'unknown';

export interface InstallFacts {
    port: number;
    env: NodeJS.ProcessEnv;
    desktop: OsDesktop;
    /** the session's user id where the OS has one (not Windows) */
    uid: number | undefined;
    /** the owner of GameSlate's settings folder where the OS has owners: `null` when it can't be
     * read, `undefined` where the OS has none (Windows) */
    settingsOwner: number | null | undefined;
    main: MainState;
    gameRunning: boolean;
    /** Share's link, while other devices may connect (NETWORK-12), else null */
    shareLink: string | null;
    /** the opening follows a Factory reset, not the install: what it says of itself changes */
    afterReset?: boolean;
}

export type InstallOpening =
    | { kind: 'open'; program: string; url: string; lines: string[] }
    | { kind: 'print'; lines: string[] };

const OPENING_LINE = 'Opening GameSlate in your browser to set up this PC.';

const SO_NOTHING = 'so nothing was opened.';

/** PAIRING-52's lines, with what kept the page from being opened said first. */
function printing(why: string, facts: Pick<InstallFacts, 'port' | 'shareLink'>): InstallOpening {
    const there = facts.shareLink === null ? '' : `; on another device, open ${facts.shareLink}`;
    const here = localPage(facts.port);
    return {
        kind: 'print',
        lines: [
            `${why} ${SO_NOTHING} The first device to open GameSlate becomes its primary device. On this PC, open ${here} in its browser${there}.`,
        ],
    };
}

/** PAIRING-52's sentence for a PC with no screen to open the page on: the Steam shortcut's page
 * (already on the TV) says it after a Factory reset in place of an open (PAIRING-65). */
export function noScreenSentence(port: number, shareLink: string | null): string {
    return printing('No screen to open GameSlate on from here,', { port, shareLink }).lines.join(
        '\n',
    );
}

/** The lines for an opener that was there but didn't start (PAIRING-53), in GameSlate's own
 * words: what it printed may hold a path. */
export function openerFailed(facts: InstallFacts): InstallOpening {
    return printing("GameSlate couldn't start the program that opens a page,", facts);
}

/** The opening the facts allow. A port that is no port, answers it can't read or an opener it
 * can't find all end in the lines, never in an open. */
export function installOpening(facts: InstallFacts): InstallOpening {
    const { port, env, desktop } = facts;
    if (!Number.isInteger(port) || port < 1 || port > 65535)
        return printing("GameSlate's port isn't a port,", facts);
    if (facts.main === 'pc' || facts.main === 'device')
        return {
            kind: 'print',
            lines: ['This PC is already set up.', `Open GameSlate: ${localPage(port)}`],
        };
    if (facts.main === 'unknown')
        return printing("GameSlate's answers weren't ones this version reads,", facts);
    if (elevatedOrOtherAccount(facts))
        return printing(
            `This ${facts.afterReset === true ? 'reset' : 'install'} runs with administrator rights, or isn't the account GameSlate's settings belong to,`,
            facts,
        );
    if (!desktop.hasScreen(env))
        return printing('No screen to open GameSlate on from here,', facts);
    if (facts.gameRunning) return printing('A game is running,', facts);
    try {
        const program = desktop.pageOpener(env);
        return { kind: 'open', program, url: localPage(port), lines: [OPENING_LINE] };
    } catch {
        /* Recovered: an OS that can't say where its opener is gets the lines, said in our words
         * (PAIRING-53); the error's text may be a path or a variable */
        return printing("GameSlate couldn't find the program that opens a page,", facts);
    }
}

/* the opener would run as root, or the page's load land on the wrong account (PAIRING-58): a
 * settings folder whose owner can't be read is no match */
export function elevatedOrOtherAccount(
    facts: Pick<InstallFacts, 'uid' | 'settingsOwner' | 'desktop' | 'env'>,
): boolean {
    const { uid, settingsOwner } = facts;
    if (uid === 0) return true;
    if (uid !== undefined && settingsOwner !== undefined && settingsOwner !== uid) return true;
    try {
        return facts.desktop.elevated(facts.env);
    } catch {
        /* Recovered: an OS that can't say (Windows with no SystemRoot) is taken as elevated, so
         * nothing is opened and the lines are printed (PAIRING-58) */
        return true;
    }
}

/* only the one field of each answer is read: a GameSlate of another version, or another
 * program on the port, gives none of them */
const MainSchema = z.object({ main: z.enum(['none', 'pc', 'device']) });
const HealthSchema = z.object({ activeGameId: z.string().nullable() });

export interface InstallOpenIo {
    fetch: typeof fetch;
    say: (line: string) => void;
    /** starts `program` on `url`; resolves whether it started */
    open: (program: string, url: string) => Promise<boolean>;
    env: NodeJS.ProcessEnv;
    desktop: OsDesktop;
    uid: number | undefined;
    settingsOwner: number | null | undefined;
}

async function askFacts(
    port: number,
    io: InstallOpenIo,
    justReset: boolean,
): Promise<InstallFacts> {
    const ask = (route: string) => askRunningCopy(port, route, io.fetch);
    /* a reset just written left no primary device, as the tray's facts say: a device that claimed
     * in the meantime is told by the page that opens (PAIRING-65), never "already set up" */
    const main = justReset
        ? ({ success: true, data: { main: 'none' } } as const)
        : MainSchema.safeParse(await ask('/api/pairing'));
    const health = HealthSchema.safeParse(await ask('/healthz'));
    const network = NetworkAccessResponseSchema.safeParse(await ask('/api/network'));
    const readable = main.success && health.success;
    return {
        port,
        env: io.env,
        desktop: io.desktop,
        uid: io.uid,
        settingsOwner: io.settingsOwner,
        main: readable ? main.data.main : 'unknown',
        gameRunning: health.success && health.data.activeGameId !== null,
        shareLink: network.success && network.data.lan ? network.data.link : null,
        afterReset: justReset,
    };
}

/** True when `open` started the program; an opener that throws or says no is not an install
 * failure (PAIRING-53). */
async function started(
    io: Pick<InstallOpenIo, 'open'>,
    open: { program: string; url: string },
): Promise<boolean> {
    try {
        return await io.open(open.program, open.url);
    } catch {
        /* Recovered: the install goes on and prints the link; the opener's own message is never
         * shown (it may hold a path) */
        return false;
    }
}

/** `gameslate install-open`: asks the running GameSlate, then opens its page or prints the link.
 * 0 whatever it did (nothing opened is not a failure, PAIRING-52); 1 when no GameSlate answers. */
export async function runInstallOpen(
    port: number,
    io: InstallOpenIo,
    after: { justReset: boolean } = { justReset: false },
): Promise<number> {
    let facts: InstallFacts;
    try {
        facts = await askFacts(port, io, after.justReset);
    } catch (e) {
        /* Recovered: nothing answering is said as 'not running', any other failure is shown, and
         * the command exits non-zero */
        if (e instanceof NoAnswerError)
            io.say(`GameSlate isn't running on this computer: nothing answered on port ${port}.`);
        else io.say(e instanceof Error ? e.message : String(e));
        return 1;
    }
    await carryOut(facts, io);
    return 0;
}

/** Opens the page the facts allow, or says its lines: the install's last step, and a Factory
 * reset's from the command and the tray (PAIRING-65). Never throws: an opener that fails is said
 * in the lines (PAIRING-53). */
export async function carryOut(
    facts: InstallFacts,
    io: Pick<InstallOpenIo, 'say' | 'open'>,
): Promise<void> {
    const opening = installOpening(facts);
    const done =
        opening.kind === 'open' && !(await started(io, opening)) ? openerFailed(facts) : opening;
    for (const line of done.lines) io.say(line);
}

/** Starts `program` on `url` and resolves whether it started, as `openPage` does (the tray's):
 * explorer.exe answers 1 even when it opened the page, so only a failure to start is said. */
export function startOpener(program: string, url: string): Promise<boolean> {
    return new Promise(resolve => {
        execFile(program, [url], () => {})
            .on('spawn', () => resolve(true))
            .on('error', () => resolve(false));
    });
}

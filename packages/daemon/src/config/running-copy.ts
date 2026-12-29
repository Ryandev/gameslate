import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { currentOs } from '@gameslate/sources';
import { pageFor } from '../cli/commands.js';
import { HostNamesSchema, hostIdentity, hostNamesFor } from '../network/host-names.js';
import { openPage } from '../tray/windows-tray.js';
import { guard } from '@gameslate/sdk';

/*
 * `gameslate open`: what a second double-click on GameSlate.cmd does while GameSlate runs
 * (docs/specs/windows-tray.md, TRAY-14). GameSlate.cmd runs it before it starts a hidden copy:
 * GameSlate's port is asked for /api/hostnames, which only a GameSlate answers with this
 * computer's own names; a GameSlate there is opened in the browser, and anything else holding the
 * port is said, in the console and the log.
 */

/** What holds GameSlate's port on this computer. */
export type PortHolder =
    | { kind: 'nothing' }
    | { kind: 'gameslate' }
    /* an answer that proves it isn't GameSlate */
    | { kind: 'other'; found: string }
    /* no answer to tell by: GameSlate busy or restarting, or another program */
    | { kind: 'unanswered'; why: string };

/** GameSlate.cmd's log, in the folder it names in GAMESLATE_APP_DIR (its `:hidden` writes it) */
export const LAUNCHER_LOG = 'GameSlate.log';

/** `gameslate open`'s exit codes, which GameSlate.cmd branches on. */
export const OPEN_EXIT = {
    opened: 0,
    nothing: 10,
    other: 11,
    unanswered: 12,
    notOpened: 13,
} as const;

const HOSTNAMES_PATH = '/api/hostnames';
/* room for a GameSlate busy loading plugins on a loaded laptop */
const ASK_TIMEOUT_MS = 10_000;
/* GameSlate's answer is two names: a program that sends more isn't GameSlate */
const MAX_ANSWER_BYTES = 16 * 1024;

/** What GameSlate's /api/hostnames answer on 127.0.0.1:`port` says holds the port: a GameSlate
 * answers with exactly `names`, this computer's own (host-names.ts). */
export function findPortHolder(
    port: number,
    names: readonly string[],
    timeoutMs = ASK_TIMEOUT_MS,
): Promise<PortHolder> {
    return new Promise(resolve => {
        const req = http.get(
            /* no keep-alive agent: a kept socket would hold `gameslate open` open after it answers */
            { host: '127.0.0.1', port, path: HOSTNAMES_PATH, agent: false },
            res => {
                const chunks: Buffer[] = [];
                let size = 0;
                res.on('data', (chunk: unknown) => {
                    /* no setEncoding: Node hands Buffers */
                    guard(Buffer.isBuffer(chunk), 'the answer came as text, not bytes');
                    size += chunk.length;
                    chunks.push(chunk);
                    if (size <= MAX_ANSWER_BYTES) return;
                    resolve(
                        notGameSlate(
                            `answered ${HOSTNAMES_PATH} with over ${MAX_ANSWER_BYTES} bytes`,
                        ),
                    );
                    req.destroy();
                });
                /* cut off mid-answer: by the deadline, the size cap or the holder */
                res.on('error', e => resolve({ kind: 'unanswered', why: e.message }));
                res.on('end', () =>
                    resolve(
                        holderOf(res.statusCode, Buffer.concat(chunks).toString('utf8'), names),
                    ),
                );
            },
        );
        /* the whole answer's deadline, not an idle one: a holder sending a byte now and then
         * would hold the launcher's window for ever */
        const deadline = setTimeout(() => {
            resolve({ kind: 'unanswered', why: `no answer in ${timeoutMs / 1000} s` });
            req.destroy();
        }, timeoutMs);
        req.on('close', () => clearTimeout(deadline));
        req.on('error', e => {
            if ('code' in e && e.code === 'ECONNREFUSED') resolve({ kind: 'nothing' });
            /* Node's HTTP parser refusing the answer: GameSlate always speaks HTTP */
            else if ('code' in e && typeof e.code === 'string' && e.code.startsWith('HPE_'))
                resolve({
                    kind: 'other',
                    found: `a program that doesn't answer as a web server does (${e.message})`,
                });
            else resolve({ kind: 'unanswered', why: e.message });
        });
    });
}

function notGameSlate(what: string): PortHolder {
    return { kind: 'other', found: `a web server that isn't GameSlate: it ${what}` };
}

function holderOf(status: number | undefined, body: string, names: readonly string[]): PortHolder {
    if (status !== 200)
        return notGameSlate(`answered ${HOSTNAMES_PATH} with HTTP ${status ?? '(no status)'}`);
    let json: unknown;
    try {
        json = JSON.parse(body);
    } catch {
        /* Recovered: an answer that is not JSON means whatever is on the port is not GameSlate */
        return notGameSlate(`answered ${HOSTNAMES_PATH} with something other than JSON`);
    }
    const parsed = HostNamesSchema.safeParse(json);
    if (!parsed.success) return notGameSlate(`answered ${HOSTNAMES_PATH} in another shape`);
    const got = parsed.data.names;
    if (got.length === names.length && got.every((n, i) => n === names[i]))
        return { kind: 'gameslate' };
    return notGameSlate(`answered ${HOSTNAMES_PATH} for other names (${got.join(', ')})`);
}

interface OpenRunning {
    port: number;
    /** the page the tray's Open GameSlate opens (pageFor) */
    page: { program: string; url: string };
    /** GAMESLATE_OPEN_PAGE=0 opens no browser (CI's check) */
    openAllowed: boolean;
    /** resolves whether the browser's program started */
    openPage: (page: { program: string; url: string }) => Promise<boolean>;
    /** the console's lines; `logLines` go to GameSlate.log too */
    say: (line: string) => void;
    logLines: (lines: readonly string[]) => void;
}

/** What `gameslate open` does for what holds the port, and the exit code it ends with. */
export async function actOnPortHolder(holder: PortHolder, o: OpenRunning): Promise<number> {
    switch (holder.kind) {
        case 'nothing':
            o.say(`Nothing answers on port ${o.port}: GameSlate starts.`);
            return OPEN_EXIT.nothing;
        case 'gameslate':
            if (o.openAllowed) {
                o.say(`GameSlate is already running on port ${o.port}.`);
                /* a browser that won't start stops the window, as GameSlate.cmd's failures do */
                if (!(await o.openPage(o.page))) return OPEN_EXIT.notOpened;
            } else {
                o.say(
                    `GameSlate is already running on port ${o.port}, at ${o.page.url} (GAMESLATE_OPEN_PAGE=0: not opened).`,
                );
            }
            return OPEN_EXIT.opened;
        case 'other':
            o.logLines([
                `GameSlate can't start: another program holds its port, ${o.port}.`,
                `  Found ${holder.found}.`,
                '  Close that program, then double-click GameSlate.cmd again.',
            ]);
            return OPEN_EXIT.other;
        case 'unanswered':
            o.logLines([
                `GameSlate can't tell what holds its port, ${o.port}: ${holder.why}.`,
                "  If GameSlate's icon is in the tray, it may be busy: double-click GameSlate.cmd again in a moment.",
                '  If not, another program holds the port: close it, then double-click GameSlate.cmd again.',
            ]);
            return OPEN_EXIT.unanswered;
    }
}

/** Appends `lines` to GameSlate.log, which a GameSlate started from the same folder may hold open
 * (Windows then refuses a second writer): a log that can't take them is said with them. */
export function appendOrSay(
    log: string,
    lines: readonly string[],
    say: (line: string) => void,
): void {
    try {
        fs.appendFileSync(log, lines.map(l => `${l}\r\n`).join(''));
    } catch (e) {
        /* Recovered: the launcher log is a courtesy copy, so a failed write is said on the
         * console and nothing else changes */
        say(`  (not written to ${LAUNCHER_LOG}: ${e instanceof Error ? e.message : String(e)})`);
    }
}

/** `gameslate open` on `port` (GameSlate.cmd's first step), saying its lines to the console: its
 * exit code. `appDir` is the launcher's folder, where GameSlate.log is. */
export async function openRunningCopy(
    port: number,
    appDir: string | undefined,
    say: (line: string) => void,
): Promise<number> {
    const { hostname, mdnsFqdn } = hostIdentity(os.hostname());
    const holder = await findPortHolder(port, hostNamesFor(hostname, mdnsFqdn));
    const log = appDir && path.join(appDir, LAUNCHER_LOG);
    return actOnPortHolder(holder, {
        port,
        page: pageFor(port, currentOs().desktop, process.env),
        openAllowed: process.env.GAMESLATE_OPEN_PAGE !== '0',
        openPage: page => new Promise(started => openPage(page, say, started)),
        say,
        logLines: lines => {
            for (const line of lines) say(line);
            if (log) appendOrSay(log, lines, say);
        },
    });
}

/** Whether nothing holds `port`: a start that finds a GameSlate or anything else there leaves an
 * install it finds unfinished alone, for the one running may be in the middle of it (PLUGINS-34). */
export async function portIsFree(port: number): Promise<boolean> {
    const { hostname, mdnsFqdn } = hostIdentity(os.hostname());
    const holder = await findPortHolder(port, hostNamesFor(hostname, mdnsFqdn));
    return holder.kind === 'nothing';
}

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
    UninstallBodySchema,
    guard,
    type UninstallFailure,
    type UninstallInstall,
    type UninstallPostResponse,
    type UninstallResponse,
} from '@gameslate/sdk';
import { currentOs, monotonicMs, type OsDesktop } from '@gameslate/sources';
import { CROSS_ORIGIN, fromOwnPage, isThisComputer } from './access.js';
import { readRequestBody } from './boundaries.js';
import type { Route } from './routes.js';

/*
 * Settings → Uninstall GameSlate (docs/specs/uninstall.md), from the PC's own page only:
 *   GET  /api/uninstall               what the page names before the player confirms
 *   POST /api/uninstall { keepData }  starts the installed uninstaller, which stops GameSlate
 * On Windows the work is the Inno Setup uninstaller's (INSTALLER-07, 08, 13): a running GameSlate
 * can't delete its own files, and the Apps list runs the same one, so the two can't drift.
 */

/** The folders GameSlate keeps its data in, under the home folder: the one list the page names
 * and the uninstaller deletes (UNINSTALL-10, GameSlate.iss's DelTrees). */
export const DATA_FOLDERS: readonly (readonly string[])[] = [
    ['.config', 'gameslate'],
    ['.local', 'share', 'gameslate'],
    ['.cache', 'gameslate'],
];

/** GameSlate's Inno Setup AppId (GameSlate.iss, `AppId={{…}`): Inno's record of an install,
 * `unins<NNN>.dat`, names the app it uninstalls by it. */
export const APP_ID = '{D2D3C5E2-4180-4A75-84D4-E2C3676AC77C}';
/* the record's header holds the AppId near its start (Inno's TUninstallLogHeader) */
const RECORD_HEAD_BYTES = 512;

/** The uninstaller's arguments: silent, with the data choice (INSTALLER-08's /REMOVEDATA). */
export function uninstallArgs(keepData: boolean): string[] {
    return ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', ...(keepData ? [] : ['/REMOVEDATA'])];
}

/* how long after the start a GameSlate still running means the uninstall failed: the
 * uninstaller's worst stop is about 27 s (docs/specs/uninstall.md, step 5) */
export const UNINSTALL_WINDOW_MS = 60_000;
const MAX_BODY_CHARS = 1024;

/** One `unins<NNN>.dat` in an install folder: the start of it, and the `.exe` beside it. */
export interface UninstallRecord {
    exe: string;
    head: Buffer;
}

/** Whether a record is GameSlate's: its header names GameSlate's AppId (as bytes, in either of
 * the encodings Inno writes text in). */
function isGameSlates(record: UninstallRecord): boolean {
    return (
        record.head.includes(Buffer.from(APP_ID, 'latin1')) ||
        record.head.includes(Buffer.from(APP_ID, 'utf16le'))
    );
}

/** How the running GameSlate was put on the PC (UNINSTALL-03, 09): `execPath` is
 * `<folder>\app\GameSlate.exe` for the installer's and the zip's; the installer's folder holds
 * Inno's record naming GameSlate, beside the uninstaller it records. Another app's uninstaller
 * in the same folder (Advanced install into its folder) is never GameSlate's. */
export function findInstall(
    desktop: OsDesktop,
    execPath: string,
    recordsIn: (folder: string) => UninstallRecord[],
): { install: UninstallInstall; uninstaller: string | null } {
    const unsupported = { install: { kind: 'unsupported' as const }, uninstaller: null };
    if (!desktop.uninstallsFromPage) return unsupported;
    const appDir = path.win32.dirname(execPath);
    const isBundle =
        path.win32.basename(execPath).toLowerCase() === 'gameslate.exe' &&
        path.win32.basename(appDir).toLowerCase() === 'app';
    if (!isBundle) return unsupported;
    const folder = path.win32.dirname(appDir);
    const ours = recordsIn(folder).filter(isGameSlates);
    guard(ours.length <= 1, `${folder} holds ${ours.length} uninstall records for GameSlate`);
    const [record] = ours;
    return record
        ? { install: { kind: 'installer', folder }, uninstaller: record.exe }
        : { install: { kind: 'unpacked', folder }, uninstaller: null };
}

/** The `unins<NNN>.dat` records in `folder` whose `unins<NNN>.exe` is there as a plain file:
 * read only their first bytes, never following a link. */
export function readUninstallRecords(folder: string): UninstallRecord[] {
    const records: UninstallRecord[] = [];
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const m = /^(unins\d{3})\.dat$/i.exec(entry.name);
        if (!m || !entry.isFile()) continue;
        const exe = path.join(folder, `${m[1] ?? ''}.exe`);
        if (!isPlainFile(exe)) continue;
        const fd = fs.openSync(path.join(folder, entry.name), 'r');
        try {
            const head = Buffer.alloc(RECORD_HEAD_BYTES);
            const read = fs.readSync(fd, head, 0, RECORD_HEAD_BYTES, 0);
            records.push({ exe, head: head.subarray(0, read) });
        } finally {
            fs.closeSync(fd);
        }
    }
    return records;
}

/** Whether `file` is there at all: absent is an answer, any other failure isn't. */
function isThere(file: string): boolean {
    try {
        fs.lstatSync(file);
        return true;
    } catch (e) {
        if (codeOf(e) === 'ENOENT') return false;
        throw e;
    }
}

function isPlainFile(file: string): boolean {
    try {
        return fs.lstatSync(file).isFile();
    } catch (e) {
        if (codeOf(e) === 'ENOENT') return false;
        throw e;
    }
}

const codeOf = (e: unknown): unknown =>
    typeof e === 'object' && e !== null && 'code' in e ? e.code : undefined;

/** Starts the uninstaller detached, with nothing of GameSlate's held (UNINSTALL-05): resolves
 * once it runs, rejects with the reason it didn't. */
export function startDetached(file: string, args: readonly string[]): Promise<void> {
    return new Promise((resolve, reject) => {
        const child = spawn(file, args, {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            shell: false,
            /* never the install folder, which the uninstaller removes */
            cwd: os.tmpdir(),
            env: process.env,
        });
        child.once('error', reject);
        child.once('spawn', () => {
            child.unref();
            resolve();
        });
    });
}

/** The closed reason a start failed with (UNINSTALL-05): Node's own text goes to the log. */
export function failureOf(e: unknown): UninstallFailure {
    const code = codeOf(e);
    if (code === 'ENOENT') return 'not-found';
    if (code === 'EACCES' || code === 'EPERM') return 'refused';
    return 'failed';
}

/** The total size of the plain files under `dir`, never following a link; 0 when there is no
 * such folder (no map built yet). */
export function folderBytes(dir: string): number {
    let entries: fs.Dirent[];
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
        if (codeOf(e) === 'ENOENT') return 0;
        throw e;
    }
    let total = 0;
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) total += folderBytes(full);
        else if (entry.isFile()) total += fs.lstatSync(full).size;
    }
    return total;
}

/** `dir` as the page names it: `~` and the rest under the home folder, else whole. */
function shown(home: string, dir: string, sep: string): string {
    const rel = path.relative(home, dir);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return dir;
    return ['~', ...rel.split(path.sep)].join(sep);
}

const inside = (dir: string, root: string) => {
    const rel = path.relative(root, dir);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

export interface UninstallDeps {
    desktop: OsDesktop;
    home: string;
    configDir: string;
    /** where map builds go, and the player's plugins: absent in a daemon given none */
    localAssetsDir?: string | undefined;
    installedRoot?: string | undefined;
    /** how this GameSlate was installed, asked afresh each time (the Apps list can change) */
    findInstall: () => Promise<ReturnType<typeof findInstall>>;
    start: (file: string, args: readonly string[]) => Promise<void>;
    now?: () => number;
    log: (line: string) => void;
}

export class UninstallRoutes {
    private startedAt: number | null = null;
    private stopping = false;
    private readonly now: () => number;

    constructor(private readonly deps: UninstallDeps) {
        this.now = deps.now ?? monotonicMs;
    }

    /** GameSlate begins stopping, meaning to exit with `code`: from now no uninstall starts, and
     * the code it exits with is never 75 (start again) while an uninstall it started may still
     * be stopping it (UNINSTALL-05, 06). */
    stoppingWith(code: number): number {
        this.stopping = true;
        const holding =
            this.startedAt !== null && this.now() - this.startedAt < UNINSTALL_WINDOW_MS;
        return holding && code === 75 ? 0 : code;
    }

    routes(): Route[] {
        return [
            {
                method: 'GET',
                path: '/api/uninstall',
                /* answers `here: false` to any device but the PC */
                who: 'anyone',
                handle: (req, res) => void this.get(req, res),
            },
            {
                method: 'POST',
                path: '/api/uninstall',
                who: 'pc',
                /* the page reads every answer as an UninstallPostResponse */
                refusal: (error): UninstallRefusal => ({ kind: 'refused', error }),
                handle: (req, res) => this.post(req, res),
            },
        ];
    }

    private async view(): Promise<UninstallResponse> {
        const { desktop, home } = this.deps;
        const sep = desktop.pathSeparator;
        const roots = DATA_FOLDERS.map(parts => path.join(home, ...parts));
        const { localAssetsDir, installedRoot } = this.deps;
        const moved = [localAssetsDir, installedRoot].filter(
            (dir): dir is string => dir !== undefined && !roots.some(root => inside(dir, root)),
        );
        return {
            here: true,
            install: (await this.deps.findInstall()).install,
            dataFolders: roots.map(dir => shown(home, dir, sep)),
            movedFolders: moved,
            mapBuildsBytes: localAssetsDir === undefined ? null : folderBytes(localAssetsDir),
            certificates: isThere(path.join(this.deps.configDir, 'tls')),
            started: this.startedAt !== null,
        };
    }

    private async get(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        const answer = (status: number, body: UninstallResponse | UninstallRefusal) =>
            reply(res, status, body);
        if (!fromOwnPage(req)) return answer(403, { kind: 'refused', error: CROSS_ORIGIN });
        if (!isThisComputer(req)) return answer(200, { here: false });
        try {
            answer(200, await this.view());
        } catch (e) {
            /* Recovered: a failed look at the folders is logged and answered with 500 'refused' */
            this.deps.log(`[uninstall] couldn't read what an uninstall would remove: ${String(e)}`);
            answer(500, { kind: 'refused', error: "the PC couldn't read its own folders" });
        }
    }

    private post(req: http.IncomingMessage, res: http.ServerResponse): void {
        const refuse = (status: number, error: string) =>
            replyPost(res, status, { kind: 'refused', error });
        if (!fromOwnPage(req)) return refuse(403, CROSS_ORIGIN);
        if (!isThisComputer(req))
            return refuse(403, 'refused: GameSlate is uninstalled only from the PC itself');
        if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? ''))
            return refuse(415, 'refused: the body must be JSON');
        void readRequestBody(req, MAX_BODY_CHARS).then(
            body => {
                if (body.kind === 'too-large') return refuse(413, 'too large');
                let parsed: unknown;
                try {
                    parsed = JSON.parse(body.text);
                } catch {
                    /* Recovered: a body that is not JSON is answered with 400 */
                    return refuse(400, 'the body is not JSON');
                }
                const checked = UninstallBodySchema.safeParse(parsed);
                if (!checked.success) return refuse(400, 'invalid body');
                void this.begin(checked.data.keepData, res);
            },
            () => refuse(400, 'the body could not be read'),
        );
    }

    private async begin(keepData: boolean, res: http.ServerResponse): Promise<void> {
        const refuse = (error: string) => replyPost(res, 409, { kind: 'refused', error });
        if (this.startedAt !== null)
            return refuse(
                'an uninstall was already started: if GameSlate is still here, use Windows’ Apps list',
            );
        if (this.stopping) return refuse('GameSlate is stopping');
        /* held before the await, so a second POST meanwhile is refused */
        this.startedAt = this.now();
        try {
            const { uninstaller } = await this.deps.findInstall();
            if (!uninstaller) {
                this.startedAt = null;
                return refuse("this GameSlate wasn't put in by the installer");
            }
            await this.deps.start(uninstaller, uninstallArgs(keepData));
        } catch (e) {
            /* Recovered: a failed uninstaller start is logged, the start state cleared and
             * answered with 500 'failed' */
            this.startedAt = null;
            this.deps.log(`[uninstall] the uninstaller didn't start: ${String(e)}`);
            return replyPost(res, 500, { kind: 'failed', reason: failureOf(e) });
        }
        this.deps.log(
            `[uninstall] started the uninstaller (keep data: ${keepData ? 'yes' : 'no'})`,
        );
        replyPost(res, 202, { kind: 'started' });
    }
}

/** The daemon's own: this process's install, Inno's records beside it, a real start. */
export function daemonUninstall(opts: {
    configDir: string;
    localAssetsDir?: string | undefined;
    installedRoot?: string | undefined;
}): UninstallRoutes {
    const { execPath } = process;
    return new UninstallRoutes({
        /* asked when used, so building the daemon doesn't need the OS picked */
        get desktop() {
            return currentOs().desktop;
        },
        home: os.homedir(),
        configDir: opts.configDir,
        localAssetsDir: opts.localAssetsDir,
        installedRoot: opts.installedRoot,
        findInstall: () =>
            Promise.resolve(findInstall(currentOs().desktop, execPath, readUninstallRecords)),
        start: startDetached,
        log: line => console.error(line),
    });
}

/** What a refusal of either route says: the core's own words. */
type UninstallRefusal = Extract<UninstallPostResponse, { kind: 'refused' }>;

const replyPost = (res: http.ServerResponse, status: number, body: UninstallPostResponse) =>
    reply(res, status, body);

function reply(
    res: http.ServerResponse,
    status: number,
    body: UninstallResponse | UninstallPostResponse,
): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}

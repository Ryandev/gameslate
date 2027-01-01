import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
    UninstallBodySchema,
    type UninstallFailure,
    type UninstallPostResponse,
    type UninstallResponse,
} from '@mabelguide/sdk';
import { currentOs, monotonicMs, type OsDesktop } from '@mabelguide/sources';
import { CROSS_ORIGIN, fromOwnPage, isThisComputer } from '../network/access.js';
import { readRequestBody } from '../config/boundaries.js';
import type { Route } from '../http/routes.js';
import { RESTART_STATUS } from './stop.js';

/*
 * Settings → Uninstall Mabel (docs/specs/uninstall.md), from the PC's own page only:
 *   GET  /api/uninstall               what the page names before the player confirms
 *   POST /api/uninstall { keepData }  starts the installed uninstaller, which stops Mabel
 * On Windows the work is the Inno Setup uninstaller's (INSTALLER-07, 08, 13): a running Mabel
 * can't delete its own files, and the Apps list runs the same one, so the two can't drift.
 */

/** The folders Mabel keeps its data in, under the home folder: the one list the page names
 * and the uninstaller deletes (UNINSTALL-10, Mabel.iss's DelTrees). */
export const DATA_FOLDERS: readonly (readonly string[])[] = [
    ['.config', 'mabel'],
    ['.local', 'share', 'mabel'],
    ['.cache', 'mabel'],
];

/** The uninstaller's arguments: silent, with the data choice (INSTALLER-08's /REMOVEDATA). */
export function uninstallArgs(keepData: boolean): string[] {
    return ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', ...(keepData ? [] : ['/REMOVEDATA'])];
}

/* how long after the start a Mabel still running means the uninstall failed: the
 * uninstaller's worst stop is about 27 s (docs/specs/uninstall.md, step 5) */
export const UNINSTALL_WINDOW_MS = 60_000;
const MAX_BODY_CHARS = 1024;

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

const codeOf = (e: unknown): unknown =>
    typeof e === 'object' && e !== null && 'code' in e ? e.code : undefined;

/** Starts the uninstaller detached, with nothing of Mabel's held (UNINSTALL-05): resolves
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

/** What one walk has counted, so a file reached twice is counted once: a hard link by its
 * device and inode (a 3D map's pictures link to their atlas), a folder by its path. */
export interface FolderWalk {
    links: Set<string>;
    folders: Set<string>;
}

export const newFolderWalk = (): FolderWalk => ({ links: new Set(), folders: new Set() });

/** The total size of the plain files under `dir`, never following a link, each hard-linked file
 * once; 0 when there is no such folder (no map built yet). A file or folder that vanishes
 * mid-walk (a build renames its temporary files) counts 0. Asynchronous: a big build tree must
 * not stop the daemon's live state. Pass one `walk` to several calls to count across them. */
export async function folderBytes(
    dir: string,
    walk: FolderWalk = newFolderWalk(),
): Promise<number> {
    if (walk.folders.has(dir)) return 0;
    walk.folders.add(dir);
    let entries: fs.Dirent[];
    try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (e) {
        /* Recovered: no folder (yet, or any more) holds nothing. */
        if (codeOf(e) === 'ENOENT') return 0;
        throw e;
    }
    let total = 0;
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) total += await folderBytes(full, walk);
        else if (entry.isFile()) total += await fileBytes(full, walk);
    }
    return total;
}

async function fileBytes(file: string, walk: FolderWalk): Promise<number> {
    let stat: fs.BigIntStats;
    try {
        stat = await fs.promises.lstat(file, { bigint: true });
    } catch (e) {
        /* Recovered: a file renamed away between the listing and now is no longer there to count. */
        if (codeOf(e) === 'ENOENT') return 0;
        throw e;
    }
    if (stat.nlink > 1n) {
        const id = `${stat.dev}:${stat.ino}`;
        if (walk.links.has(id)) return 0;
        walk.links.add(id);
    }
    return Number(stat.size);
}

/** `dir` as the page names it: `~` and the rest under the home folder, else whole. */
function shown(home: string, dir: string, sep: string): string {
    const rel = path.relative(home, dir);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return dir;
    return ['~', ...rel.split(path.sep)].join(sep);
}

export const inside = (dir: string, root: string) => {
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
    /** how this Mabel was installed, asked afresh each time (the Apps list can change) */
    findInstall: () => Promise<ReturnType<OsDesktop['findInstall']>>;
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

    /** Mabel begins stopping, meaning to exit with `code`: from now no uninstall starts, and
     * the code it exits with is never 75 (start again) while an uninstall it started may still
     * be stopping it (UNINSTALL-05, 06). */
    stoppingWith(code: number): number {
        this.stopping = true;
        return this.holding() && code === RESTART_STATUS ? 0 : code;
    }

    /** Whether an uninstall this Mabel started may still be stopping it (UNINSTALL-06). */
    holding(): boolean {
        return this.startedAt !== null && this.now() - this.startedAt < UNINSTALL_WINDOW_MS;
    }

    routes(): Route[] {
        return [
            {
                method: 'GET',
                path: '/api/uninstall',
                /* answers `here: false` to any device but the PC */
                who: 'paired',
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
            return refuse(403, 'refused: Mabel is uninstalled only from the PC itself');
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
                'an uninstall was already started: if Mabel is still here, use Windows’ Apps list',
            );
        if (this.stopping) return refuse('Mabel is stopping');
        /* held before the await, so a second POST meanwhile is refused */
        this.startedAt = this.now();
        try {
            const { uninstaller } = await this.deps.findInstall();
            if (!uninstaller) {
                this.startedAt = null;
                return refuse("this Mabel wasn't put in by the installer");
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
        findInstall: () => Promise.resolve(currentOs().desktop.findInstall(execPath)),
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

import { spawn } from 'node:child_process';
import path from 'node:path';
import { z } from 'zod';
import { codeOf } from '../game-folders/folder-host.js';

/*
 * Where Windows keeps the player's own files and Steam, asked of Windows itself (FILES-17..20,
 * docs/specs/plugin-files.md): Windows' own PowerShell, by its full path, runs a fixed command
 * that calls only .NET (no cmdlet, so no module is loaded from PSModulePath, which includes the
 * player's Documents) and prints Base64 of UTF-8 JSON, which no console code page can garble.
 * Until it has answered, and whenever it failed, no folder is offered for map builds
 * (FILES-19): the never-readable list would miss a moved Documents.
 */

/** How long one lookup may take (FILES-19). A warm start answers in under half a second, a
 * cold one on GitHub's Windows runners took 2-6 s and once over 10 s (#77), and a tester's
 * laptop at its first start after boot may be slower: room for that. The cost is paid only by
 * a PowerShell that hangs, which still fails closed but holds GameSlate's start (and a build)
 * this long before the cog says so. */
export const KNOWN_FOLDERS_TIMEOUT_MS = 30_000;

/* the most the answer may print: eight paths, each escaped six bytes a character, in Base64 */
const MAX_ANSWER_CHARS = 256 * 1024;

/* PowerShell 5.1's language: no cmdlet, no alias. Each value is written as JSON with every
 * character escaped (\uXXXX), so the text is ASCII whatever the paths hold. Downloads has no
 * name in GetFolderPath: the Shell's own `User Shell Folders` value, expanded. */
/** PowerShell's function writing a value as a JSON string, every UTF-16 unit escaped. */
export const JSON_STRING_FUNCTION =
    "function J($v) { $o = '\"'; foreach ($c in ([string]$v).ToCharArray()) { $o += '\\u' + ([int]$c).ToString('x4') }; $o + '\"' }";

const LOOKUP_SCRIPT = [
    "$ErrorActionPreference = 'Stop'",
    JSON_STRING_FUNCTION,
    "function V($key, $name) { if ($null -eq $key) { return '' }; $x = $key.GetValue($name); if ($null -eq $x) { return '' }; [string]$x }",
    "$shell = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders')",
    "$downloads = [Environment]::ExpandEnvironmentVariables((V $shell '{374DE290-123F-4565-9164-39C4925E467B}'))",
    "$steamUser = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\Valve\\Steam')",
    "$steamMachine = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SOFTWARE\\WOW6432Node\\Valve\\Steam')",
    "$json = '{\"desktop\":' + (J ([Environment]::GetFolderPath('Desktop'))) + ',\"documents\":' + (J ([Environment]::GetFolderPath('MyDocuments'))) + ',\"pictures\":' + (J ([Environment]::GetFolderPath('MyPictures'))) + ',\"music\":' + (J ([Environment]::GetFolderPath('MyMusic'))) + ',\"videos\":' + (J ([Environment]::GetFolderPath('MyVideos'))) + ',\"downloads\":' + (J $downloads) + ',\"steamPath\":' + (J (V $steamUser 'SteamPath')) + ',\"steamInstallPath\":' + (J (V $steamMachine 'InstallPath')) + '}'",
    '[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))',
].join('\n');

/** The command PowerShell runs, as `-EncodedCommand` takes it (Base64 of its UTF-16LE text). */
export const LOOKUP_COMMAND = Buffer.from(LOOKUP_SCRIPT, 'utf16le').toString('base64');

/** The arguments PowerShell is started with: no profile, no prompt, the fixed command. */
export const LOOKUP_ARGS: readonly string[] = [
    '-NoProfile',
    '-NonInteractive',
    '-NoLogo',
    '-EncodedCommand',
    LOOKUP_COMMAND,
];

/** What a run of a program came to. */
export type RunOutcome =
    | { kind: 'exited'; code: number | null; stdout: string; stderr: string }
    | { kind: 'not-started'; code: string }
    | { kind: 'timed-out' };

/** Runs a program with no input and no shell, stopped after `timeoutMs`. */
export type Runner = (
    program: string,
    args: readonly string[],
    timeoutMs: number,
) => Promise<RunOutcome>;

/** The runner the daemon uses: Node's spawn, no shell, no window, no input. */
export const nodeRunner: Runner = (program, args, timeoutMs) =>
    new Promise(resolve => {
        const child = spawn(program, args, {
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
            shell: false,
            cwd: path.win32.dirname(program),
        });
        let stdout = '';
        let stderr = '';
        let settled = false;
        const settle = (outcome: RunOutcome) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(outcome);
        };
        const timer = setTimeout(() => {
            child.kill();
            settle({ kind: 'timed-out' });
        }, timeoutMs);
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (s: string) => {
            if (stdout.length < MAX_ANSWER_CHARS) stdout += s;
        });
        child.stderr.on('data', (s: string) => {
            if (stderr.length < MAX_ANSWER_CHARS) stderr += s;
        });
        child.once('error', e => settle({ kind: 'not-started', code: codeOf(e) }));
        child.once('close', code => settle({ kind: 'exited', code, stdout, stderr }));
    });

/** Why the lookup gave no answer, from a fixed list: PowerShell's own text and every path go
 * to the log only (FILES-19). */
export type LookupFailure =
    | { why: 'waiting' }
    | { why: 'not-started' }
    | { why: 'timed-out' }
    | { why: 'blocked' }
    | { why: 'exit-code'; code: number | null }
    | { why: 'unreadable' }
    | { why: 'not-a-path' }
    | { why: 'internal' };

/** A failure in the player's words. */
export function lookupFailureText(f: LookupFailure): string {
    switch (f.why) {
        case 'waiting':
            return "it hasn't answered yet";
        case 'not-started':
            return "PowerShell didn't start";
        case 'timed-out':
            return 'it took too long';
        case 'blocked':
            return 'it was blocked by a policy';
        case 'exit-code':
            return `it ended with code ${f.code ?? 'none'}`;
        case 'unreadable':
            return "its answer couldn't be read";
        case 'not-a-path':
            return "it named a place that isn't a folder path";
        case 'internal':
            return "GameSlate's own check failed";
    }
}

/** What the cog says once under Plugins while no folder is offered (FILES-19). */
export const cantTellText = (reason: string): string =>
    `Can't tell where Windows keeps your own files, so no folder is offered for map builds: ${reason}`;

/** Windows' answer: the player's own folders, and Steam's installs the registry names, each a
 * drive path as Windows wrote it. */
export interface KnownFolders {
    ownFiles: string[];
    steam: string[];
}

export type KnownFoldersState =
    { kind: 'known'; folders: KnownFolders } | { kind: 'failed'; failure: LookupFailure };

const AnswerSchema = z
    .object({
        desktop: z.string(),
        documents: z.string(),
        pictures: z.string(),
        music: z.string(),
        videos: z.string(),
        downloads: z.string(),
        steamPath: z.string(),
        steamInstallPath: z.string(),
    })
    .strict();

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const DRIVE_PATH = /^[A-Za-z]:[\\/]/;
const SHARE = /^(\\\\|\/\/)/;
/* a local device path to a drive (`\\?\D:\Docs`, `\\.\D:\Docs`): the drive path it names */
const DEVICE_DRIVE = /^[\\/]{2}[?.][\\/](?=[A-Za-z]:[\\/])/;
/* a device path or share that may lead back to this PC's own disks: `\\?\UNC\…`, `\\.\…`,
 * `\\localhost\D$\…`, `\\127.0.0.1\…` */
const LOCAL_SHARE = /^[\\/]{2}([?.]|localhost\.?|127\.[^\\/]*|\[?::1\]?)([\\/]|$)/i;

/* Text PowerShell prints when Windows or its language mode stops the command: AppLocker or
 * WDAC (Constrained Language Mode), a group policy, or the script blocked as malicious. */
const BLOCKED =
    /language mode|blocked by (group )?policy|disabled by (your )?(system )?(administrator|policy)|malicious content/i;

/* the answer's values: an empty one (a folder Windows doesn't have) adds nothing, a share adds
 * nothing (never read, WINDOWS-04) and is logged, anything else must be a drive path */
function placesOf(
    values: readonly string[],
    log: (line: string) => void,
): string[] | LookupFailure {
    const places: string[] = [];
    for (const written of values) {
        if (written === '') continue;
        const v = written.replace(DEVICE_DRIVE, '');
        if (!LOCAL_SHARE.test(v) && SHARE.test(v)) {
            log(`[folders] Windows names a share for your own files or Steam: ${v}: left out`);
            continue;
        }
        if (!DRIVE_PATH.test(v) || v.slice(2).includes(':')) {
            log(`[folders] Windows named ${JSON.stringify(v)}, which isn't a folder path`);
            return { why: 'not-a-path' };
        }
        places.push(v);
    }
    return places;
}

/** Windows' printed answer, checked: Base64 of UTF-8 JSON in the shape the command writes. */
export function parseLookupAnswer(stdout: string, log: (line: string) => void): KnownFoldersState {
    const text = stdout.trim();
    const unreadable = { kind: 'failed', failure: { why: 'unreadable' } } as const;
    if (text === '' || !BASE64.test(text)) {
        log(`[folders] Windows' known folders: the answer isn't Base64`);
        return unreadable;
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(Buffer.from(text, 'base64').toString('utf8'));
    } catch (e) {
        /* Recovered: an answer that is not JSON is logged and returned as unreadable, so no
         * folders are guessed */
        log(`[folders] Windows' known folders: the answer isn't JSON (${String(e)})`);
        return unreadable;
    }
    const answer = AnswerSchema.safeParse(parsed);
    if (!answer.success) {
        log(`[folders] Windows' known folders: the answer isn't in its shape`);
        return unreadable;
    }
    const a = answer.data;
    const ownFiles = placesOf(
        [a.desktop, a.documents, a.pictures, a.music, a.videos, a.downloads],
        log,
    );
    const steam = placesOf([a.steamPath, a.steamInstallPath], log);
    if (!Array.isArray(ownFiles)) return { kind: 'failed', failure: ownFiles };
    if (!Array.isArray(steam)) return { kind: 'failed', failure: steam };
    return { kind: 'known', folders: { ownFiles, steam } };
}

/** Windows' own PowerShell, by its full path from `SystemRoot` (never a PATH search, which on
 * Windows looks in the working folder first); null when `SystemRoot` isn't a drive path. */
export function powershellPath(env: Readonly<Record<string, string | undefined>>): string | null {
    const root = env.SystemRoot;
    if (root === undefined || !DRIVE_PATH.test(root)) return null;
    return path.win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** Asks Windows where the player's own folders and Steam are (FILES-18). Every failure is a
 * fixed reason; PowerShell's text goes to `log`. */
export async function lookUpKnownFolders(
    env: Readonly<Record<string, string | undefined>>,
    run: Runner,
    log: (line: string) => void,
): Promise<KnownFoldersState> {
    const program = powershellPath(env);
    if (program === null) {
        log(`[folders] SystemRoot isn't a drive path: PowerShell not started`);
        return { kind: 'failed', failure: { why: 'not-started' } };
    }
    const outcome = await run(program, LOOKUP_ARGS, KNOWN_FOLDERS_TIMEOUT_MS);
    switch (outcome.kind) {
        case 'not-started':
            log(`[folders] PowerShell didn't start: ${outcome.code}`);
            return {
                kind: 'failed',
                failure: {
                    why:
                        outcome.code === 'EACCES' || outcome.code === 'EPERM'
                            ? 'blocked'
                            : 'not-started',
                },
            };
        case 'timed-out':
            log(`[folders] PowerShell took over ${KNOWN_FOLDERS_TIMEOUT_MS} ms: stopped`);
            return { kind: 'failed', failure: { why: 'timed-out' } };
        case 'exited':
            if (outcome.code !== 0) {
                log(`[folders] PowerShell ended with code ${outcome.code}: ${outcome.stderr}`);
                return {
                    kind: 'failed',
                    failure: BLOCKED.test(outcome.stderr)
                        ? { why: 'blocked' }
                        : { why: 'exit-code', code: outcome.code },
                };
            }
            return parseLookupAnswer(outcome.stdout, log);
    }
}

/**
 * The last answer, asked again at each start and before each map build (FILES-19): a lookup
 * under way keeps the last answer, and lookups asked for meanwhile share it.
 */
export class KnownFoldersLookup {
    private last: KnownFoldersState = { kind: 'failed', failure: { why: 'waiting' } };
    private running: Promise<void> | null = null;

    constructor(
        private readonly lookup: () => Promise<KnownFoldersState>,
        private readonly log: (line: string) => void,
    ) {}

    current(): KnownFoldersState {
        return this.last;
    }

    refresh(): Promise<void> {
        this.running ??= this.lookup().then(
            answer => {
                this.last = answer;
                this.running = null;
            },
            /* not expected (every failure is an answer): said, and no folder offered */
            (e: unknown) => {
                this.log(`[folders] Windows' known folders: ${String(e)}`);
                this.last = { kind: 'failed', failure: { why: 'internal' } };
                this.running = null;
            },
        );
        return this.running;
    }
}

/** This PC's lookup: one per process, used by every Windows folder rule (hostFolders). */
const say = (line: string) => console.error(line);
export const thisPcKnownFolders = new KnownFoldersLookup(
    () => lookUpKnownFolders(process.env, nodeRunner, say),
    say,
);

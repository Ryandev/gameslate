import { z } from 'zod';
import { isEmulatorExecutable, PLATFORMS } from '@mabelguide/sources';
import { isNeverRead, liveFileFor, PluginIdSchema, Sha256Schema } from '@mabelguide/sdk';
import { KNOWN_PLUGINS, type KnownEntry } from '../install/known-plugins.js';
import { isWindowsProgram } from './consent-decision.js';
import listFile from './windows-programs.json' with { type: 'json' };

/*
 * The PC games Mabel reads on Windows (docs/specs/windows-games.md, WINGAME-01, 03): the
 * core's own list, edited by hand. No plugin, pin or release tool writes it, and what a manifest
 * names (`executableHints`) never adds to it. An entry names one build of one program, the
 * plugin code that was reviewed for it, and what was checked about anti-cheat. A change to the
 * file takes `review-security`.
 */

const BuildId = z.string().regex(/^[0-9a-f]{32}$/, 'a build id: 32 lower-case hex digits');

export const WindowsProgramSchema = z
    .object({
        pluginId: PluginIdSchema,
        gameId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
        /** the program's file name, never a path */
        exeName: z.string().regex(/^[A-Za-z0-9._ -]{1,64}\.exe$/i, 'a file name ending in .exe'),
        /** the PE's CodeView build id, as the plugin's manifest lists the build */
        buildId: BuildId,
        /** the sha256 of the exe: it is in no message, record or report */
        sha256: Sha256Schema,
        /** the sha256 of the live code reviewed for this build (the pinned manifest's `code`) */
        liveCodeSha256: Sha256Schema,
        /** the sha256 of each WebAssembly module that code uses (the manifest's `wasm`) */
        wasmSha256: z.array(Sha256Schema).max(4).default([]),
        /** what was found about anti-cheat and online play: only `none` is ever listed (an open
         * handle can get a player banned) */
        antiCheat: z.enum(['none', 'present', 'unknown']),
        /** whether the program loads Steam's client library (`steamclient64.dll`): if it does, that
         * library's private memory (the player's Steam session) is readable through the same handle,
         * and `review-security` decides before it is listed (WINGAME-23) */
        loadsSteamClient: z.boolean(),
        checked: z
            .object({
                /** where the answers came from: a short line, the findings are fields of their own */
                source: z.string().min(1).max(300),
                date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date, YYYY-MM-DD'),
            })
            .strict(),
    })
    .strict();
export type WindowsProgram = z.infer<typeof WindowsProgramSchema>;

const sorted = (hashes: readonly string[]) => [...hashes].sort().join(',');

/** The names an emulator goes by: a PC game may never take one (WINGAME-03). */
export function isEmulatorName(exeName: string): boolean {
    const bare = exeName.replace(/\.exe$/i, '');
    return (
        isEmulatorExecutable(exeName) ||
        PLATFORMS.some(p => p.emulatorPrograms?.some(r => r.test(exeName) || r.test(bare)))
    );
}

/* the build ids listed more than once: none of those entries is used, as which is meant is unknown */
function twiceListed(list: readonly WindowsProgram[]): Set<string> {
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const p of list) {
        /* by the build id alone: the same program under two file names is still one build */
        if (seen.has(p.buildId)) twice.add(p.buildId);
        seen.add(p.buildId);
    }
    return twice;
}

/* what is wrong with the manifest's build an entry names */
function buildProblems(
    name: string,
    p: WindowsProgram,
    build: NonNullable<KnownEntry['manifest']['games'][number]['builds']>[number] | undefined,
): string[] {
    if (build === undefined)
        return [`${name}: the pinned manifest lists no program build ${p.buildId}`];
    const problems: string[] = [];
    /* the rule that an update's Allow never covers a Windows program goes by the build's name
     * ending .exe (consent-decision.ts), so a listed build must be named so (WINGAME-21) */
    if (!isWindowsProgram(build))
        problems.push(`${name}: the pinned manifest's build ${p.buildId} is not named *.exe`);
    /* a Unity program is the same file in many games: its build is matched by its game code */
    if (build.gameCodeSha1 !== undefined)
        problems.push(
            `${name}: build ${p.buildId} is a Unity program (it has game code beside it)`,
        );
    return problems;
}

/* what is wrong with one entry on its own, against the plugins the core pins */
function ownProblems(p: WindowsProgram, known: readonly KnownEntry[]): string[] {
    const name = `${p.exeName} (${p.pluginId}, ${p.gameId})`;
    const problems: string[] = [];
    if (isNeverRead(p.exeName)) problems.push(`${name} is on the never-readable list`);
    if (isEmulatorName(p.exeName)) problems.push(`${name} is an emulator's name`);
    if (p.antiCheat !== 'none') problems.push(`${name} doesn't say antiCheat: none`);
    const entry = known.find(k => k.id === p.pluginId);
    const game = entry?.manifest.games.find(g => g.id === p.gameId);
    if (entry === undefined || game === undefined)
        return [...problems, `${name}: the pinned plugins don't list that plugin and game`];
    problems.push(
        ...buildProblems(
            name,
            p,
            game.builds?.find(b => b.id === p.buildId && b.kind === 'program'),
        ),
    );
    if (p.liveCodeSha256 !== liveFileFor(entry.manifest, p.gameId).sha256)
        problems.push(`${name}: the live code differs from the one that was reviewed`);
    if (sorted(p.wasmSha256) !== sorted((entry.manifest.wasm ?? []).map(w => w.sha256)))
        problems.push(`${name}: the WebAssembly modules differ from the ones reviewed`);
    return problems;
}

/** What is wrong with the list against the plugins the core pins; empty when it may be used
 * (WINGAME-03, and WINGAME-01's "the pinned manifest lists the same build" and WINGAME-02's
 * reviewed code). Asked by a test, which fails on any problem. */
export function windowsProgramProblems(
    list: readonly WindowsProgram[],
    known: readonly KnownEntry[] = KNOWN_PLUGINS,
): string[] {
    const twice = twiceListed(list);
    const duplicated = list
        .filter(p => twice.has(p.buildId))
        .map(p => `${p.exeName} build ${p.buildId} is listed twice`);
    return [...list.flatMap(p => ownProblems(p, known)), ...duplicated];
}

/** What a running Mabel does with the list file (WINGAME-03): an entry that is not sound (not
 * the plugin's pinned build any more, or a line that isn't an entry) is left out and said, once,
 * and the daemon goes on without it. It never stops Mabel: on Linux there is no list to use at
 * all. The test of the shipped file fails on the same problems (`windowsProgramProblems`). */
export function usableWindowsPrograms(
    file: unknown,
    known: readonly KnownEntry[] = KNOWN_PLUGINS,
    say: (line: string) => void = line => console.error(`[windows-games] ${line}`),
): readonly WindowsProgram[] {
    const lines = z.array(z.unknown()).safeParse(file);
    if (!lines.success) {
        say('windows-programs.json is not a list: no PC game is read');
        return [];
    }
    const parsed = lines.data.flatMap((line, index) => {
        const entry = WindowsProgramSchema.safeParse(line);
        if (entry.success) return [entry.data];
        say(`windows-programs.json entry ${index + 1} is left out: not an entry`);
        return [];
    });
    const twice = twiceListed(parsed);
    return parsed.filter(p => {
        const problems = [
            ...ownProblems(p, known),
            ...(twice.has(p.buildId) ? [`build ${p.buildId} is listed twice`] : []),
        ];
        if (problems.length > 0) say(`${p.exeName} is left out: ${problems.join('; ')}`);
        return problems.length === 0;
    });
}

/** The core's list as it is used (empty until a reviewer adds an entry). */
export const WINDOWS_PROGRAMS: readonly WindowsProgram[] = usableWindowsPrograms(listFile);

/** The entries whose file name is `exeName`, in any letter case (Windows' own). */
export const programsNamed = (
    exeName: string,
    list: readonly WindowsProgram[] = WINDOWS_PROGRAMS,
): WindowsProgram[] => list.filter(p => p.exeName.toLowerCase() === exeName.toLowerCase());

import { GameManifestSchema, PluginManifestSchema, ProblemRecordSchema } from '@mabelguide/sdk';
import { inspectPlugin, type InspectedPlugin } from '@mabelguide/sdk/host';
import { z } from 'zod';
import { loadEngines } from './load-engine.js';
import { reasonOf } from './loader.js';
import { INSTALL_THREAD_LIMIT_MS } from './install-check-worker.js';
import { THREAD_WORDS_CHARS, type PluginWorker } from './plugin-worker.js';

/*
 * The reload's own open of a plugin, on the daemon's plugin thread (PLUGINLOAD-45, 48): the live code's `describe` and the
 * asset code's games run in the thread's engines, and the daemon's thread gets plain data back, read with zod:
 * what `describe` said as text, the asset code with its games and WebAssembly, the registry data and the
 * warnings. It runs the very `inspectPlugin` the daemon's thread ran (the same sandboxes, limits and clock), so
 * it reaches nothing more: the order carries a folder, a manifest and a version in. The live sandbox is not
 * kept: a plugin's code runs through the daemon's opener (PLUGINLOAD-14), which opens its own.
 */

export const OPEN_KIND = 'mabel-open-plugin';

/** What an open needs: all plain data, so it crosses as it is. */
export const OpenOrderSchema = z.object({
    kind: z.literal(OPEN_KIND),
    dir: z.string(),
    manifest: PluginManifestSchema,
    coreVersion: z.string(),
});
export type OpenOrder = z.infer<typeof OpenOrderSchema>;

const cut = z.string().transform(words => words.slice(0, THREAD_WORDS_CHARS));
/* a copy that is the plain buffer a sandbox takes */
const wasmBytes = z.instanceof(Uint8Array).transform(bytes => new Uint8Array(bytes));

const OpenedSchema = z.object({
    /** what `describe` said; none for a plugin by game, whose games say it when they are opened */
    described: z.string().nullable(),
    describedSha256: z.string().nullable(),
    assets: z
        .object({
            code: z.string(),
            sha256: z.string(),
            wasm: z.array(z.object({ file: z.string(), bytes: wasmBytes })),
            games: z.array(z.string()),
        })
        .nullable(),
    registryGames: z.array(z.string()),
    registryManifests: z.record(GameManifestSchema),
    warnings: z.array(z.string()),
});
export type Opened = z.infer<typeof OpenedSchema>;

const OpenReplySchema = z.object({
    lines: z.array(z.string()),
    /** each failure of the plugin's live code as the open met it (docs/specs/reports.md) */
    problems: z.array(
        z.object({
            record: ProblemRecordSchema,
            said: z.string().optional(),
            call: z.enum(['describe', 'createSession', 'poll', 'closeSession', 'views']),
            /** whether the plugin's reading goes on after this failure (a poll that failed once, not stopped) */
            goesOn: z.boolean(),
        }),
    ),
    answer: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('opened'), opened: OpenedSchema }),
        z.object({ kind: z.literal('refused'), reason: cut }),
        z.object({ kind: z.literal('failed'), why: cut }),
    ]),
});
export type OpenReply = z.infer<typeof OpenReplySchema>;

const openedOf = (inspected: InspectedPlugin, described: string | null): Opened => ({
    described,
    describedSha256: inspected.describedSha256,
    assets: inspected.assets,
    registryGames: inspected.registryGames,
    registryManifests: inspected.registryManifests,
    warnings: inspected.warnings,
});

/** The thread's side: one open, and what it came to as the reply. */
export async function openReplyOf(order: OpenOrder): Promise<OpenReply> {
    const lines: string[] = [];
    const problems: OpenReply['problems'] = [];
    let described: string | null = null;
    try {
        const { engine, ...assetEngine } = await loadEngines(order.manifest);
        const inspected = inspectPlugin(engine, order.dir, order.manifest, {
            coreVersion: order.coreVersion,
            log: line => {
                lines.push(line);
            },
            onProblem: (record, said, call, goesOn) => {
                problems.push({ record, said, call, goesOn });
            },
            onDescribed: text => {
                described = text;
            },
            ...assetEngine,
        });
        if (typeof inspected === 'string')
            return { lines, problems, answer: { kind: 'refused', reason: inspected } };
        try {
            return {
                lines,
                problems,
                answer: { kind: 'opened', opened: openedOf(inspected, described) },
            };
        } finally {
            /* nothing of the live code is kept: it runs through the opener */
            inspected.dispose();
        }
    } catch (fault) {
        /* Reported: the daemon's side refuses the plugin with these words, as it does for a load that threw */
        return { lines, problems, answer: { kind: 'failed', why: reasonOf(fault) } };
    }
}

export interface OpenThreadOptions {
    /** the thread the daemon's checks and opens share */
    worker: PluginWorker;
    coreVersion: string;
    log: (line: string) => void;
    onProblem?: (
        record: z.infer<typeof ProblemRecordSchema>,
        said: string | undefined,
        call: OpenReply['problems'][number]['call'],
        goesOn: boolean,
    ) => void;
    /** a test gives a short one */
    limitMs?: number;
}

/** The plugin opened on a thread: what it opened as, or the reason it is refused. A thread that throws, ends or
 * doesn't answer in time is a `ThreadFailure` (PLUGINLOAD-44, 46), and that thread is ended, the next request starting another. */
export async function openOnThread(
    dir: string,
    manifest: OpenOrder['manifest'],
    opts: OpenThreadOptions,
): Promise<Opened | string> {
    const order: OpenOrder = { kind: OPEN_KIND, dir, manifest, coreVersion: opts.coreVersion };
    const reply = await opts.worker.request({
        order,
        reply: OpenReplySchema,
        limitMs: opts.limitMs ?? INSTALL_THREAD_LIMIT_MS,
        what: `the open of ${manifest.id}`,
    });
    for (const line of reply.lines) opts.log(line);
    for (const { record, said, call, goesOn } of reply.problems)
        opts.onProblem?.(record, said, call, goesOn);
    const { answer } = reply;
    switch (answer.kind) {
        case 'failed':
            throw new Error(answer.why);
        case 'refused':
            return answer.reason;
        case 'opened':
            return answer.opened;
    }
}

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
    GameManifestSchema,
    guard,
    guardNotNull,
    HintGraphSchema,
    LocalManifestSchema,
    mergeLocalManifest,
    PackDataSchema,
    ServerWsMessageSchema,
    SPOILER_LEVELS,
    SpoilerLevelSchema,
    type GameManifest,
    type ServerWsMessage,
} from '@mabelguide/sdk';
import { z } from 'zod';
import {
    hideKey,
    settingsForKind,
    withApiKey,
    type LlmSettings,
} from '../packages/web/src/ai/ai-settings.js';
import { hideKeyShapes } from '../packages/web/src/ai/key-shapes.js';
import { askCase, promptParts, type ChatCase } from '../packages/web/src/testing/chatCase.js';
import { CHAT_CASES } from '../packages/web/src/testing/chatCases.js';

/*
 * What a chat question sends, built by the app's own code (#1153, docs/specs/chat.md CHAT-29).
 * Started by `node tools/chat-context.mjs`, which bundles it. It sends nothing without `--send`.
 */

export const USAGE = `usage: node tools/chat-context.mjs (--case <name> | --folder <dir>) [options]
  --case <name>         a made-up state: ${Object.keys(CHAT_CASES).join(', ')}
  --folder <dir>        a saved one, kept outside the repo: live-state.json (the daemon's messages),
                        pack.json, manifest.json, and local-manifest.json and hints.json when there
  --question <text>     instead of the case's own (a folder has none); give it again for another
  --level <level>       ${SPOILER_LEVELS.join(', ')} (a folder's default: left)
  --text                print each section's text too
  --notes               send the player's own map notes too: left out unless asked
  --send --model <id>   ask that Gemini model; again for another
  --key-env <NAME>      the environment variable that holds its key, never printed
  --max <n>             the most questions it may send in this run (1)
  --help                this text`;

/* What is typed may be a key put in the wrong place, and a file's own words a secret: an error names
 * the option or the file, never what it holds. */
function readFile<T>(file: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T {
    let read: unknown;
    try {
        read = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        /* rethrown without its cause, whose text holds the path or a piece of the file */
        throw new Error(`--folder: ${path.basename(file)} is missing or is not JSON`);
    }
    const parsed = schema.safeParse(read);
    /* where it is wrong, not what it holds */
    guard(parsed.success, () => {
        const at = parsed.error?.issues[0]?.path.join('.') ?? '';
        return `--folder: ${path.basename(file)} is not what the app reads, at "${at}"`;
    });
    return parsed.data;
}

function parsedArgs(args: readonly string[]) {
    try {
        return parseArgs({ args: [...args], options: OPTIONS, strict: true }).values;
    } catch {
        /* rethrown without its cause, whose text holds the argument */
        throw new Error(`an option it doesn't know, or one without its value\n${USAGE}`);
    }
}

function manifestIn(dir: string): GameManifest {
    const manifest = readFile(path.join(dir, 'manifest.json'), GameManifestSchema);
    const built = path.join(dir, 'local-manifest.json');
    if (!fs.existsSync(built)) return manifest;
    return mergeLocalManifest(manifest, readFile(built, LocalManifestSchema), '/local');
}

const lastOf = <T extends ServerWsMessage['type']>(messages: readonly ServerWsMessage[], type: T) =>
    messages.filter((m): m is Extract<ServerWsMessage, { type: T }> => m.type === type).at(-1);

/** A saved state's case; the player's notes only when `notes` asks for them. */
export function caseInFolder(dir: string, notes: boolean): Omit<ChatCase, 'question'> {
    const messages = readFile(path.join(dir, 'live-state.json'), z.array(z.unknown())).flatMap(
        m => {
            const parsed = ServerWsMessageSchema.safeParse(m);
            return parsed.success ? [parsed.data] : [];
        },
    );
    const full = lastOf(messages, 'state:full');
    guardNotNull(full, '--folder: live-state.json has no state:full message');
    const hello = lastOf(messages, 'hello');
    const hints = path.join(dir, 'hints.json');
    return {
        pack: readFile(path.join(dir, 'pack.json'), PackDataSchema),
        manifest: manifestIn(dir),
        hintGraph: fs.existsSync(hints) ? readFile(hints, HintGraphSchema) : null,
        state: full.state,
        facts: lastOf(messages, 'pack:views')?.views.facts ?? [],
        events: hello?.recentEvents ?? [],
        level: 'left',
        notes: notes ? (hello?.customPins?.[full.gameId] ?? []) : [],
    };
}

const OPTIONS = {
    case: { type: 'string' },
    folder: { type: 'string' },
    question: { type: 'string', multiple: true },
    level: { type: 'string' },
    text: { type: 'boolean' },
    notes: { type: 'boolean' },
    send: { type: 'boolean' },
    model: { type: 'string', multiple: true },
    'key-env': { type: 'string' },
    max: { type: 'string' },
    help: { type: 'boolean' },
} as const;

export interface Run {
    cases: ChatCase[];
    text: boolean;
    /** the models to ask; none: nothing is sent */
    models: string[];
    /** the environment variable that holds the key */
    keyEnv: string | undefined;
}

/** What the command line asks for; throws before anything is sent when it can't be done as asked. */
export function planRun(args: readonly string[]): Run {
    const v = parsedArgs(args);
    guard((v.case === undefined) !== (v.folder === undefined), USAGE);
    const own = v.case === undefined ? undefined : CHAT_CASES[v.case];
    guard(v.case === undefined || own !== undefined, `--case: no such case\n${USAGE}`);
    const base = own ?? caseInFolder(v.folder ?? '', v.notes === true);
    const questions = v.question ?? (own ? [own.question] : []);
    guard(questions.length > 0, 'a folder has no question of its own: give --question');
    const level = SpoilerLevelSchema.safeParse(v.level ?? base.level);
    guard(level.success, `--level is one of ${SPOILER_LEVELS.join(', ')}`);
    const models = v.model ?? [];
    guard((v.send === true) === models.length > 0, '--send and --model go together');
    guard(v.send !== true || v['key-env'] !== undefined, '--send needs --key-env');
    const most = z.coerce
        .number()
        .int()
        .positive()
        .safeParse(v.max ?? 1);
    guard(most.success, '--max is a whole number above 0');
    const max = most.data;
    const asked = models.length * questions.length;
    guard(asked <= max, `that is ${asked} questions, over --max ${max}: nothing sent`);
    return {
        cases: questions.map(question => ({ ...base, question, level: level.data })),
        text: v.text === true,
        models,
        keyEnv: v['key-env'],
    };
}

const RequestSchema = z.object({
    messages: z.array(z.object({ role: z.string(), content: z.string() })).min(2),
});
type ChatRequest = z.infer<typeof RequestSchema>;

/* room for one run's questions; this device's own count isn't touched */
const RUN_TOKENS = 1_000_000;
const settingsFor = (model: string, key: string): LlmSettings =>
    withApiKey(
        { ...settingsForKind('gemini', '', undefined), model, tokensPerDay: RUN_TOKENS },
        key,
    );

const NOT_SENT = 'built, not sent';
/* stands in for a key: the app leaves out a note that holds its key, so it is no text a note has */
const NO_KEY = '\u0000not-a-key\u0000';

/** The request the app would make for the case; nothing leaves this process. */
export async function builtRequest(c: ChatCase): Promise<ChatRequest> {
    const real = globalThis.fetch;
    let body: unknown;
    globalThis.fetch = (_url, init) => {
        body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
        return Promise.reject(new Error(NOT_SENT));
    };
    try {
        /* the request is what is wanted, not the reply: the fetch above gives none */
        void (await askCase(c, settingsFor('none', NO_KEY), new Date()));
    } catch (err) {
        /* expected: the request was taken and refused above; anything else is a real fault */
        if (body === undefined) throw err;
    } finally {
        globalThis.fetch = real;
    }
    return RequestSchema.parse(body);
}

/** The request's sections and their sizes, and with `text` what they say. */
export function describeRequest({ messages }: ChatRequest, text: boolean): string {
    const [system, ...turns] = messages;
    const parts = [
        ...promptParts(system?.content ?? ''),
        ...turns.map(t => ({ name: `(${t.role})`, text: t.content })),
    ];
    const total = messages.reduce((n, m) => n + m.content.length, 0);
    return [
        ...parts.map(p => `${String(p.text.length).padStart(7)}  ${p.name}`),
        `${String(total).padStart(7)}  in all, characters`,
        ...(text ? parts.map(p => `\n== ${p.name}\n${p.text}`) : []),
    ].join('\n');
}

/** the longest reply it pays for, what a model thinks first included */
const REPLY_TOKENS = 6_000;

/* The app sends no reply limit (ai-protocols.ts says why); this tool's own questions have one. */
function withReplyLimit(real: typeof fetch): typeof fetch {
    return (url, init) => {
        const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const limited = {
            ...z.record(z.string(), z.unknown()).parse(body),
            max_tokens: REPLY_TOKENS,
        };
        return real(url, { ...init, body: JSON.stringify(limited) });
    };
}

/** One answer as the app would show it. A refusal ends the run: nothing more is asked after one. */
async function answer(c: ChatCase, settings: LlmSettings): Promise<string> {
    const started = performance.now();
    const real = globalThis.fetch;
    globalThis.fetch = withReplyLimit(real);
    try {
        let tokens = '';
        const reply = await askCase(c, settings, new Date(), usage => {
            tokens = usage
                ? `, ${usage.inputTokens ?? '?'} tokens in, ${usage.outputTokens ?? '?'} out`
                : '';
        });
        const seconds = ((performance.now() - started) / 1000).toFixed(1);
        const buttons = reply.actions.map(a => `[${a.label}]`).join(' ');
        return hideKey(settings, `(${seconds} s${tokens})\n${reply.cleanText}\n${buttons}`);
    } catch (err) {
        const why = err instanceof Error ? err.message : 'unknown';
        /* no cause: the error's own text may hold what was sent */
        throw new Error(`failed, nothing more is asked: ${hideKey(settings, why)}`);
    } finally {
        globalThis.fetch = real;
    }
}

/** Any error it ends with has what is shaped like a key taken out. */
export async function main(args: readonly string[]): Promise<void> {
    if (args.includes('--help')) {
        console.log(USAGE);
        return;
    }
    try {
        await runAsked(args);
    } catch (err) {
        /* no cause: the error's own text may hold what was sent */
        throw new Error(hideKeyShapes(err instanceof Error ? err.message : 'failed'));
    }
}

async function runAsked(args: readonly string[]): Promise<void> {
    const run = planRun(args);
    const key = run.keyEnv === undefined ? '' : (process.env[run.keyEnv] ?? '').trim();
    guard(
        run.models.length === 0 || key !== '',
        'the variable --key-env names is not set: nothing sent',
    );
    for (const c of run.cases) {
        console.log(`\n# ${c.question}\n${describeRequest(await builtRequest(c), run.text)}`);
    }
    for (const model of run.models) {
        for (const c of run.cases) {
            console.log(
                `\n## ${model}: ${c.question}\n${await answer(c, settingsFor(model, key))}`,
            );
        }
    }
}

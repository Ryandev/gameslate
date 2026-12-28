/*
 * The daemon's first-time read prompt messages, as this page reads them (docs/specs/settings.md,
 * SETTINGS-107, 110, 111, 114, 115, 117). A mirror of `packages/daemon/src/attach/consent-messages.ts`,
 * which the sdk's `ServerWsMessage` does not carry (the sdk is published to npm); the copy is why
 * this file says so, and `tests/consent-protocol.test.ts` fails when the two drift. The dialog, toast and banner draw from them (ConsentDialog.tsx,
 * ConsentBanners.tsx); every sentence is in consent-words.ts (SETTINGS-116).
 */
import { z } from 'zod';

export const CONSENT_MESSAGE_TYPE = 'consent:state';

const Named = z.object({ id: z.string(), name: z.string() });
const PluginSlot = z.object({ id: z.string(), name: z.string(), version: z.string() });

/** The warnings this page has a sentence for: the daemon's own list. */
export const KnownWarningSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('build-not-listed') }),
    z.object({ kind: z.literal('outside-game-folders') }),
    z.object({ kind: z.literal('hidden-in-home') }),
    z.object({ kind: z.literal('path-unseen') }),
    z.object({ kind: z.literal('folder-unchecked') }),
    z.object({ kind: z.literal('also-wanted'), pluginId: z.string(), plugin: z.string() }),
    z.object({ kind: z.literal('found-running') }),
]);

/** A newer daemon's warning kind is kept as its kind alone (nothing else it carries is read), so an
 * older page still draws the question, with a generic sentence, rather than dropping the whole state. */
export const WarningSchema = z.union([KnownWarningSchema, z.object({ kind: z.string() })]);

const PromptSchema = z.object({
    /** the id an answer names */
    promptId: z.string(),
    /** `first`: a program read for the first time; `update`: an update added programs */
    kind: z.enum(['first', 'update']),
    game: Named,
    plugin: PluginSlot,
    program: z.object({ name: z.string().nullable(), pid: z.number().int().nullable() }),
    /** the path as `~/…`: only for a screen that may change settings */
    file: z.string().nullable(),
    build: Named.extend({
        /** the game's version this build is, when the plugin gives one (SETTINGS-621) */
        version: z.string().optional(),
        matchedBy: z.enum(['build-id', 'image', 'header']).nullable(),
    }).nullable(),
    started: z.enum(['through-gameslate', 'found-running']),
    warnings: z.array(WarningSchema),
    /** for `update`: everything the plugin lists for the game, the new ones marked */
    builds: z.array(
        Named.extend({
            isNew: z.boolean(),
            /** the game's version this build is, when the plugin gives one (SETTINGS-663) */
            version: z.string().optional(),
            /** a Windows program this question doesn't cover: it asks when it is started (SETTINGS-613) */
            asksAtStart: z.boolean().optional(),
        }),
    ),
    canAnswer: z.boolean(),
});

const GamePluginSchema = z.object({ game: Named, plugin: Named });

export const ConsentStateSchema = z.object({
    type: z.literal(CONSENT_MESSAGE_TYPE),
    /** why no earlier answer is honoured (the file is damaged), in fixed words, or null */
    problem: z.string().nullable(),
    prompts: z.array(PromptSchema),
    /** reading paused for an update; `pauseId` is new for each pause, so a screen shows its toast once */
    paused: z.array(GamePluginSchema.extend({ pauseId: z.string(), notNow: z.boolean() })),
    /** blocked, though the plugin's Allow is remembered (SETTINGS-117) */
    blockedAllowed: z.array(GamePluginSchema),
    /** answered Not now: the game runs and waits to be read (SETTINGS-175) */
    waiting: z.array(GamePluginSchema).default([]),
    /** allowed and being read: the game runs and its first data is on its way (FIRSTRUN-22) */
    reading: z.array(GamePluginSchema).default([]),
});
export type ConsentState = z.infer<typeof ConsentStateSchema>;
export type ConsentPrompt = z.infer<typeof PromptSchema>;

export const ConsentAnswerSchema = z
    .object({
        promptId: z.string().min(1).max(64),
        answer: z.enum(['allow', 'not-now', 'never']),
    })
    .strict();

export type ConsentAnswer = z.infer<typeof ConsentAnswerSchema>['answer'];

/** What the player answered, as Settings lists it (SETTINGS-119): the daemon's answers route, for a
 * screen that may change settings. `offered` is false when no loaded plugin lists the game now,
 * and then the names are the ids. */
export const ConsentAnswersSchema = z.object({
    /** why no answer can be trusted (the file is damaged), in fixed words, or null */
    problem: z.string().nullable(),
    answers: z.array(
        GamePluginSchema.extend({
            /** `some`: Allow for some builds and Never for others */
            answer: z.enum(['allow', 'never', 'some']),
            offered: z.boolean(),
        }),
    ),
});
export type ConsentAnswers = z.infer<typeof ConsentAnswersSchema>;

/** Forget what was answered for a plugin and a game (SETTINGS-119). */
export const ConsentForgetSchema = z
    .object({ pluginId: z.string().min(1).max(200), gameId: z.string().min(1).max(200) })
    .strict();

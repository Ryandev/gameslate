import { z } from 'zod';
import { PackDataSchema } from './pack/pack-schema.js';
import { GameCapabilitySchema } from './types-schema.js';
import { SOURCE_FACTS_LIMITS } from './sandbox-protocol.js';

/*
 * What crosses the plugin sandbox's boundary (docs/plugin-architecture.md § The sandbox). The guest
 * side (`exposeToHost` in @mabelguide/sources) answers these calls with JSON; the core validates
 * every answer against these schemas before it trusts it.
 */

/** Counters and flag sets a launch wrapper may leave out of its state (`GamePlugin`). */
export const WrapperMayOmitSchema = z
    .object({
        counters: z.array(z.string()).readonly().optional(),
        flagSets: z.array(z.string()).readonly().optional(),
        /**
         * Flag sets known by a prefix of their id, not the whole id (MM's `chests:<scene>`): a
         * state with no set starting with one lacks them, and takes all the direct read's. So
         * the decoder should send at least the current one (MM: the current scene's) whenever it
         * can; a state without any (a menu) makes the daemon read the game directly each tick.
         */
        flagSetPrefixes: z.array(z.string().min(1)).readonly().optional(),
    })
    .readonly();
export type WrapperMayOmit = z.infer<typeof WrapperMayOmitSchema>;

/** A memory source as the guest describes it: everything but its code. */
export const SandboxSourceSchema = z.object({
    gameId: z.string().min(1),
    stateSchemaVersion: z.number().int(),
    capabilities: z.array(GameCapabilitySchema),
    supportedBuildIds: z.array(
        z.tuple([
            z.string(),
            z.object({
                region: z.string(),
                ramAnchor: z
                    .object({
                        romOffset: z.number().int().nonnegative().multipleOf(4),
                        /* word-aligned (the search matches only there), its 64 bytes inside 8 MB of RAM */
                        ramAddress: z
                            .number()
                            .int()
                            .multipleOf(4)
                            .gte(0x80000000)
                            .lte(0x80800000 - 64),
                    })
                    .optional(),
            }),
        ]),
    ),
    executableHints: z.array(z.string()),
    wrapperMayOmit: WrapperMayOmitSchema.optional(),
    unsupportedExecutables: z
        .array(z.object({ executable: z.string(), reason: z.string() }))
        .optional(),
});
export type SandboxSource = z.infer<typeof SandboxSourceSchema>;

/* Counted in characters (code points), as `plainPluginText` and the spec count them: `.max()` counts
 * UTF-16 units, so a 300-character reason of emoji would be refused at 150. */
const charsAtMost = (most: number) =>
    z.string().refine(text => Array.from(text).length <= most, `at most ${most} characters`);

/**
 * What a source says of itself without running: the facts the readers find a running game by
 * (builds, program names, what a launch wrapper may leave out). It holds no code and needs no
 * sandbox; for now it is filled from the plugin's `describe`. The one type of the readers.
 */
/** The facts as plain data, as a manifest carries them (GAMECODE-01); `SourceFactsSchema` is this with the builds as a map. */
export const SourceFactsShape = SandboxSourceSchema.extend({
    executableHints: z
        .array(charsAtMost(SOURCE_FACTS_LIMITS.programChars))
        .max(SOURCE_FACTS_LIMITS.hintsPerSource)
        .readonly(),
    unsupportedExecutables: z
        .array(
            z.object({
                executable: charsAtMost(SOURCE_FACTS_LIMITS.programChars),
                reason: charsAtMost(SOURCE_FACTS_LIMITS.reasonChars),
            }),
        )
        .max(SOURCE_FACTS_LIMITS.unsupportedExecutablesPerSource)
        .readonly()
        .optional(),
});
export const SourceFactsSchema = SourceFactsShape.transform(s => {
    const supportedBuildIds: ReadonlyMap<string, SandboxSource['supportedBuildIds'][number][1]> =
        new Map(s.supportedBuildIds);
    return { ...s, supportedBuildIds };
});
export type SourceFacts = z.output<typeof SourceFactsSchema>;

/** A plugin's sources' facts: at most 100 games, and 20 sources for a game (GAMECODE-05). */
export const PluginFactsSchema = z.array(SourceFactsSchema).superRefine((sources, ctx) => {
    const perGame = new Map<string, number>();
    for (const s of sources) perGame.set(s.gameId, (perGame.get(s.gameId) ?? 0) + 1);
    if (perGame.size > SOURCE_FACTS_LIMITS.gamesPerPlugin)
        ctx.addIssue({
            code: 'custom',
            message: `${perGame.size} games, at most ${SOURCE_FACTS_LIMITS.gamesPerPlugin}`,
        });
    for (const [gameId, n] of perGame)
        if (n > SOURCE_FACTS_LIMITS.sourcesPerGame)
            ctx.addIssue({
                code: 'custom',
                message: `${gameId} has ${n} sources, at most ${SOURCE_FACTS_LIMITS.sourcesPerGame}`,
            });
});

export const SandboxDescriptionSchema = z.object({
    id: z.string().min(1),
    packs: z.array(PackDataSchema),
    sources: z.array(SandboxSourceSchema),
});
export type SandboxDescription = z.infer<typeof SandboxDescriptionSchema>;

/** What the guest learns about the game it's attached to (no pid, no path). */
export const SandboxMemoryInfoSchema = z.object({
    buildId: z.string().nullable(),
    /** each argument's last path segment only (`commandLineForGuest`) */
    commandLine: z.array(z.string()),
    /** decimal: bigints don't cross the boundary as JSON */
    moduleBase: z.string().regex(/^\d+$/),
});
export type SandboxMemoryInfo = z.infer<typeof SandboxMemoryInfoSchema>;

/** A player's file as the asset guest sees it: a handle for `inputRead`, its name and size. */
export const SandboxInputFileSchema = z.object({
    handle: z.number().int().positive(),
    name: z.string(),
    size: z.number().int().nonnegative(),
});
export type SandboxInputFile = z.infer<typeof SandboxInputFileSchema>;
export const SandboxInputFilesSchema = z.array(SandboxInputFileSchema);

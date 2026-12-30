import { z } from 'zod';
import { PackDataSchema } from './pack/pack.js';
import { GameCapabilitySchema } from './types.js';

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

/** The functions the guest puts on `globalThis.__gs`; arguments and results are JSON text. */
export interface SandboxGuestApi {
    describe(): string;
    /** true when the plugin started a session on memory handle `handle` */
    createSession(gameId: string, handle: number, memoryInfo: string): boolean;
    /** a GameState as JSON, or null when this poll has nothing */
    poll(handle: number): string | null;
    closeSession(handle: number): void;
    /** the pack's views (PackViews) of a GameState given as JSON, with the game's extracted
     * mission labels (MissionLabels as JSON; a core before sdk 0.3.31 sends none) and the names of
     * its locations (location id → name as JSON; a core before sdk 0.31.0 sends none) */
    views(gameId: string, state: string, missionLabels?: string, locationNames?: string): string;
}

/** The capabilities the core puts on `globalThis.__gsHost`: memory reads for one handle. */
export interface SandboxHostApi {
    read(handle: number, address: string, byteLength: number): ArrayBuffer | undefined;
    isValidRange(handle: number, address: string, byteLength: number): boolean;
    resolveSymbol(handle: number, name: string): string | null;
    refreshMappings(handle: number): void;
    /** a signature scan (JSON of a Signature); the address as a decimal string, or null */
    scan(handle: number, signature: string): string | null;
    /** the same number of bytes at each address (unsigned 64-bit, little-endian): one byte per
     * address saying whether it was read, then every address's bytes (absent before sdk 0.29.0) */
    readMany?: (handle: number, addresses: ArrayBuffer, byteLength: number) => ArrayBuffer;
    /** a MonoQuery as JSON, answered by a MonoAnswer as JSON (absent before sdk 0.29.0) */
    findMono?: (handle: number, query: string) => string;
    /** a diagnostic line from the guest; consecutive duplicates per session are suppressed */
    log?(handle: number, message: string): void;
}

/** A player's file as the asset guest sees it: a handle for `inputRead`, its name and size. */
export const SandboxInputFileSchema = z.object({
    handle: z.number().int().positive(),
    name: z.string(),
    size: z.number().int().nonnegative(),
});
export type SandboxInputFile = z.infer<typeof SandboxInputFileSchema>;
export const SandboxInputFilesSchema = z.array(SandboxInputFileSchema);

/** The asset guest's functions on `globalThis.__gsAssets`; arguments and results are JSON text. */
export interface SandboxAssetsGuestApi {
    /** the games it has extractors for */
    games(): string[];
    /** an AssetList for these files (SandboxInputFile[] as JSON), picked as `pick` (InputPick) */
    listAssets(gameId: string, inputs: string, pick: string): string;
    /** one asset's outputs (AssetOutputWire[] as JSON); binary data went out by `emitBinary` */
    buildAsset(gameId: string, id: string, inputs: string): string;
}

/** The capabilities an asset guest gets on `globalThis.__gsAssetsHost`. */
export interface SandboxAssetsHostApi {
    inputRead(handle: number, offset: number, length: number): ArrayBuffer;
    /** hands the core a block of output bytes; the index outputs refer to it by */
    emitBinary(data: ArrayBuffer): number;
}

/** The core's bridge to the plugin's own WebAssembly modules, on `globalThis.__gsWasm` (in both
 * sandboxes, when the manifest lists modules). Modules are named by their file name. */
export interface SandboxWasmHostApi {
    /** calls an export with numbers; its number result, or undefined for none */
    call(file: string, fn: string, ...args: number[]): number | undefined;
    /** a copy of `length` bytes of the module's memory from `ptr` */
    read(file: string, ptr: number, length: number): ArrayBuffer;
    /** copies `data` into the module's memory at `ptr` */
    write(file: string, ptr: number, data: ArrayBuffer): void;
    /** the module's memory size now, in bytes */
    memoryBytes(file: string): number;
}

import type {
    AssetList,
    AssetOutput,
    Bytes,
    GameCapability,
    GamePack,
    GameState,
    InputFile,
    InputPick,
    Signature,
} from '../index.js';

/**
 * What a plugin may do with the matched game's memory: read it, and nothing else. The core opens
 * and closes the process; a plugin never sees a pid, a path or a file handle.
 */
export interface GameMemory {
    /** The matched build (already checked against `supportedBuildIds`). */
    readonly buildId: string | null;
    /** The game's command line (e.g. which WADs a Doom port was started with). */
    readonly commandLine: readonly string[];
    /** Where the matched executable image is loaded (for PE images and PIE binaries). */
    readonly moduleBase: bigint;
    read(address: bigint, byteLength: number): Bytes | null;
    isValidRange(address: bigint, byteLength: number): boolean;
    resolveSymbol(name: string): bigint | null;
    /** Re-read the process's memory map (after a level load moves heap regions). */
    refreshMappings(): void;
    /**
     * Where a byte pattern in the game's own executable points (issue #14): null when it isn't
     * there; throws when it matches more than once. Run once per session and cached by the core.
     * Absent on cores before sdk 0.3.6 and for memory without an executable image (emulators).
     */
    scan?(signature: Signature): bigint | null;
    /**
     * Emits a diagnostic line to the core's plugin debug log (deduplicated per session and
     * clamped to 500 characters; no-op on older cores).
     */
    log?(message: string): void;
}

/**
 * N64 only: code from the ROM that stays in RAM at a fixed address while the game runs, for a game
 * whose boot code doesn't (Mario Tennis boots a decompressor at 0x80300000, then draws over it).
 * The core searches for these 64 bytes, after the boot code, to find the console's RAM.
 */
export interface N64RamAnchor {
    /** where the bytes start in the ROM, word-aligned */
    romOffset: number;
    /** the KSEG0 address (0x80…) they sit at in RAM */
    ramAddress: number;
}

/** A build a source reads: where it's from, and (N64) how its RAM is found if the usual way fails. */
export interface BuildSupport {
    region: string;
    ramAnchor?: N64RamAnchor;
}

/** A memory-read state source for one game. Packs export theirs from games/<id>/source.ts. */
export interface GamePlugin {
    readonly gameId: string;
    readonly stateSchemaVersion: number;
    readonly capabilities: GameCapability[];
    readonly supportedBuildIds: ReadonlyMap<string, BuildSupport>;
    readonly executableHints: readonly string[];
    /**
     * Stats a launch wrapper from an older bundle may not send. While any is missing, the daemon
     * fills them (and flags) from its own direct read of the game, without a relaunch.
     */
    readonly wrapperMayOmitStats?: readonly string[];
    /**
     * Versions of the game this plugin can't read (e.g. a closed-source re-release), by executable
     * name, with the reason shown to the player instead of silently doing nothing.
     */
    readonly unsupportedExecutables?: ReadonlyArray<{ executable: string; reason: string }>;
    createSession(memory: GameMemory): PluginSession | null;
}

export interface PluginSession {
    poll(): GameState | null;
    /** The plugin's own clean-up; the core closes the game's memory afterwards. */
    close(): void;
}

/**
 * Builds a game's assets from the player's files, one at a time, in the core's sandbox. The core
 * makes one instance per run (so it can keep parsed files between assets), hands in the files it
 * opened, and writes and validates whatever comes back (docs/plugin-architecture.md).
 */
export interface AssetExtractor {
    /** what can be built from these files: cheap, no heavy parsing */
    listAssets(inputs: readonly InputFile[], pick: InputPick): AssetList;
    /** one asset's outputs: data in the sdk's shapes, never files */
    buildAsset(id: string, inputs: readonly InputFile[]): AssetOutput[];
}

/** A Python-based extraction (the Zelda map renderer, until it's ported): what to run. */
export type PythonExtractPlan =
    | { kind: 'error'; message: string }
    | {
          kind: 'run';
          gameId: string;
          pythonArgs: string[];
          playerArgs: string[];
          outDir: string;
      };

export interface PythonExtract {
    /** the games it extracts */
    games: readonly string[];
    plan(
        args: readonly string[],
        paths: { script: string; registryDir: string; localAssetsDir: string },
    ): PythonExtractPlan;
    /** a game's step after the renderer succeeded */
    after: ReadonlyMap<
        string,
        (ctx: { args: readonly string[]; outDir: string; extractorScript: string }) => Promise<void>
    >;
}

/**
 * What a plugin's live code exports (its default export): the packs and memory sources for the
 * games it covers. It runs in the core's sandbox, built with `exposeToHost`, so it may use no Node
 * APIs.
 */
export interface PluginModule {
    /** must equal the manifest's id */
    id: string;
    packs: readonly GamePack[];
    sources: readonly GamePlugin[];
}

/** What a plugin's asset code exports: an extractor per game. Runs in the core's sandbox. */
export interface PluginAssetsModule {
    /** must equal the manifest's id */
    id: string;
    /** a new extractor for each run, by game id */
    extractors: ReadonlyMap<string, () => AssetExtractor>;
}

/**
 * The Python map renderer's hooks (the Zelda ports). Still unsandboxed, with Node, until the
 * renderer is ported and those games get an AssetExtractor.
 */
/** What a game's after-assets step gets: where its assets were written. */
export interface AfterAssetsContext {
    outDir: string;
}

export interface PluginExtractModule {
    /** must equal the manifest's id */
    id: string;
    /** @deprecated the Python map renderer is gone (GameSlate builds assets in the sandbox);
     * kept so plugins built against older sdk versions still load */
    pythonExtract?: PythonExtract;
    /** per game: a step after its extraction job, unsandboxed (e.g. notes built from data fetched
     * over the network); it must not fail the extraction when it can't run */
    afterAssets?: ReadonlyMap<string, (ctx: AfterAssetsContext) => Promise<void>>;
}

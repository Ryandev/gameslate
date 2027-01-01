import type {
    AssetList,
    AssetOutput,
    Bytes,
    GameCapability,
    GamePack,
    GameState,
    InputFile,
    InputPick,
    MonoAnswer,
    MonoQuery,
    Signature,
} from '../index.js';
import type { WrapperMayOmit } from '../sandbox-protocol-schema.js';

/**
 * What a plugin may do with the matched game's memory: read it, and nothing else. The core opens
 * and closes the process; a plugin never sees a pid, a path or a file handle.
 */
export interface GameMemory {
    /** The matched build (already checked against `supportedBuildIds`). */
    readonly buildId: string | null;
    /** The game's command line (e.g. which WADs a Doom port was started with). In the sandbox
     * each argument is cut to its last path segment (`/home/user/doom2.wad` → `doom2.wad`, sdk
     * 0.5.3): a full path names the player's home folder. */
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
     * The same number of bytes at each address, in one call: a list's thousand objects cost one
     * crossing of the sandbox, not a thousand. Null for an address that can't be read. At most
     * `MAX_READ_MANY` addresses and 16 MB. Absent on cores before sdk 0.29.0.
     */
    readMany?: (addresses: readonly bigint[], byteLength: number) => Array<Bytes | null>;
    /**
     * A Unity game's classes and fields by name (docs/specs/unity-mono.md). Ask on each poll until
     * it answers `found`, which is then kept, or `refused`, which is final. Absent on cores before
     * sdk 0.29.0; `find` throws for a console's memory.
     */
    readonly mono?: { find(query: MonoQuery): MonoAnswer };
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

export type { WrapperMayOmit } from '../sandbox-protocol-schema.js';

/** A memory-read state source for one game. A plugin lists its sources in its live.ts. */
export interface GamePlugin {
    readonly gameId: string;
    readonly stateSchemaVersion: number;
    readonly capabilities: GameCapability[];
    readonly supportedBuildIds: ReadonlyMap<string, BuildSupport>;
    readonly executableHints: readonly string[];
    /**
     * Counters and flag sets (by id, or by id prefix) a launch wrapper from an older bundle may
     * not send. While any is missing, the daemon fills them (and flags) from its own direct read
     * of the game, without a relaunch, provided the wrapper introduced itself (cores after 2.3.0; older wrappers send no
     * `bridge:hello`).
     */
    readonly wrapperMayOmit?: WrapperMayOmit;
    /**
     * Versions of the game this plugin can't read (e.g. a closed-source re-release), by executable
     * name, with the reason shown to the player instead of silently doing nothing.
     */
    readonly unsupportedExecutables?: ReadonlyArray<{ executable: string; reason: string }>;
    createSession(memory: GameMemory): PluginSession | null;
    /** Set by the core for a plugin by game, never by a plugin: opens the game's own file, and says
     * why it can't, or null (GAMECODE-12). A reader asks it before it opens the game's memory. */
    open?(): string | null;
    /** Set by the core's sandbox, never by a plugin: see `SwitchedOff`. */
    switchedOff?(): SwitchedOff | null;
}

/**
 * The sandbox switched the plugin off for breaking a limit (REPORTS-53): its sessions read nothing
 * more, and only a new session can, once a fresh runtime is allowed.
 */
export interface SwitchedOff {
    /** milliseconds until a new session gets a fresh runtime; 0 when it would now */
    readonly retryInMs: number;
}

export interface PluginSession {
    poll(): GameState | null;
    /** Set by the core's sandbox, never by a plugin: why this session is dead, or null while it
     * lives. A read that merely failed leaves it alive. */
    switchedOff?(): SwitchedOff | null;
    /** The plugin's own clean-up; the core closes the game's memory afterwards. */
    close(): void;
}

/**
 * Builds a game's assets from the player's files, one at a time, in the core's sandbox. The core
 * makes one instance per run (so it can keep parsed files between assets), hands in the files it
 * opened (the game's declared downloads among them, as `downloads/<id>`), and writes and
 * validates whatever comes back (docs/plugin-architecture.md).
 */
export interface AssetExtractor {
    /** what can be built from these files: cheap, no heavy parsing */
    listAssets(inputs: readonly InputFile[], pick: InputPick): AssetList;
    /** one asset's outputs: data in the sdk's shapes, never files */
    buildAsset(id: string, inputs: readonly InputFile[]): AssetOutput[];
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

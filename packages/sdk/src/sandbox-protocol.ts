/**
 * The most a plugin's facts may hold (GAMECODE-05). Facts are plugin text, read before any of its
 * code runs. Checked against every pinned plugin by `tests/pinned-plugin-facts.test.ts`, which
 * prints the most each holds (2026-12-31: 28 games, 2 sources, 2 refusals, 5 hints, 18 and 118 chars).
 */
export const SOURCE_FACTS_LIMITS = {
    gamesPerPlugin: 100,
    sourcesPerGame: 20,
    unsupportedExecutablesPerSource: 20,
    programChars: 100,
    reasonChars: 300,
    hintsPerSource: 50,
} as const;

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

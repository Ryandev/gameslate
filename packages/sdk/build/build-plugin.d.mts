/** Builds a plugin folder (manifest.json, live.ts, optional assets.ts) into what the core loads. */
export interface BuildPluginOptions {
    srcDir: string;
    /** replaced */
    outDir: string;
    /** core versions it was tested with (the manifest's testedWith) */
    testedWith: string[];
    /** esbuild aliases for the sandbox builds (a monorepo pointing at sources) */
    alias?: Record<string, string>;
    /** also write the release here: `<id>-<version>.zip`, its `.sha256`, and the published
     * `manifest.json` whose `bundle` names the zip and its sha256 */
    release?: string;
    /** for a plugin by game (a `live/` folder, a file per game): runs each built game file and
     * returns what it describes, by game id. The sdk's own host (`describeBuiltGames`) by default;
     * a test in this monorepo passes the one from its sources. */
    describeGames?: (
        dir: string,
        manifest: BuiltManifest,
    ) => Promise<Record<string, { sources: unknown[]; pinCategories: unknown[] }>>;
    /** called with one line for each live file: whether zod is in it, and which import brought it */
    report?: (line: string) => void;
}

/** For tests: `{ bytes, line }`, how much of an esbuild result's output is zod and the build's line
 * about it. `entry` is the metafile name of the generated entry module. */
export function zodReport(
    metafile: unknown,
    options: { label: string; entry: string },
): { bytes: number; line: string };

/** The built manifest (id, version, code hashes, …). */
export interface BuiltManifest {
    id: string;
    version: string;
    [key: string]: unknown;
}

export function buildPlugin(options: BuildPluginOptions): Promise<BuiltManifest>;

/** A zip of these entries (deflated, sorted, fixed dates); `mode` is the unix mode, 0644 if absent. */
export function zipEntries(
    entries: Array<{ name: string; data: Uint8Array; mode?: number }>,
): Buffer;

/** The loader's limits on a plugin's WebAssembly, checked at build time too. */
export const MAX_WASM_MODULES: number;
export const MAX_WASM_BYTES: number;

/** For tests: runs `code` (TypeScript importing relative to `dir`) in QuickJS as the core's
 * sandbox does and returns what it leaves in `globalThis.result`; fails past `budgetMs`. A cost
 * only the sandbox has (a long string built by `+=`) shows here and not in vitest. */
export function runInSandbox(code: string, dir: string, budgetMs: number): Promise<unknown>;

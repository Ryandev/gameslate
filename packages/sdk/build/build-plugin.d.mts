/** Builds a plugin folder (manifest.json, live.ts, optional assets.ts) into what the core loads. */
export interface BuildPluginOptions {
    srcDir: string;
    /** replaced */
    outDir: string;
    /** core versions it was tested with (the manifest's testedWith) */
    testedWith: string[];
    /** esbuild aliases for the sandbox builds (a monorepo pointing at sources) */
    alias?: Record<string, string>;
    /** esbuild aliases for the Node build of extract.ts */
    nodeAlias?: Record<string, string>;
}

/** The built manifest (id, version, code hashes, …). */
export interface BuiltManifest {
    id: string;
    version: string;
    [key: string]: unknown;
}

export function buildPlugin(options: BuildPluginOptions): Promise<BuiltManifest>;

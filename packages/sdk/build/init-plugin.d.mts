export interface InitPluginOptions {
    /** where to write it; must not exist or be empty */
    dir: string;
    /** the plugin id: lower-case words and dashes */
    id: string;
    /** shown to the player */
    name: string;
    sdkApi: number;
    sdkVersion: string;
    /** the Mabel version it's built and tested for */
    coreVersion: string;
    /** the plugin's own https://github.com/<owner>/<repo>: what its QR code holds (PLUGINS-105) */
    repository?: string;
    /** dates the audit allowlist's entries the template carries; default now */
    today?: Date;
}

/** The identity declared in the new .mailmap (the git config's), or undefined when git has none. */
export function initPlugin(options: InitPluginOptions): { name: string; email: string } | undefined;

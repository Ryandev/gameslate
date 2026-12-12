export interface InitPluginOptions {
    /** where to write it; must not exist or be empty */
    dir: string;
    /** the plugin id: lower-case words and dashes */
    id: string;
    /** shown to the player */
    name: string;
    sdkApi: number;
    sdkVersion: string;
    /** the GameSlate version it's built and tested for */
    coreVersion: string;
    /** dates the audit allowlist's entries the template carries; default now */
    today?: Date;
}

export function initPlugin(options: InitPluginOptions): void;

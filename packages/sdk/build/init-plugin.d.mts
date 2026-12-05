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
}

export function initPlugin(options: InitPluginOptions): void;

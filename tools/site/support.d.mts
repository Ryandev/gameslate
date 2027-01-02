export const SUPPORT_JSON: string;
export const SEEN_HOW: Record<string, string>;
export interface SupportBuild {
    id: string;
    label: string;
    verification: string;
}
export interface SupportGame {
    gameId: string;
    title: string;
    displayName?: string;
    source: 'record' | 'readme';
    path: string;
    builds: SupportBuild[];
    features: {
        yes: string[];
        partial: Record<string, string>;
        no: string[];
        /** the note of a `no` that has one (SITE-64) */
        noNotes?: Record<string, string>;
        na: string[];
    };
    playthrough?: string;
    links?: { label: string; url: string }[];
}
export interface SupportPlugin {
    id: string;
    repo: string;
    version: string;
    games: SupportGame[];
    /** Its manifest's, where it is a plugin's own newest release. */
    minSdk?: string;
    programs?: { id: string; name: string; kind?: string }[];
}
export interface SupportData {
    release: string;
    plugins: SupportPlugin[];
    /** The sdk of the release, and the plugins it was built with, where `plugins` are newer (SITE-53). */
    sdk?: string;
    brings?: SupportPlugin[];
    /** The build ids of the core's Windows programs at the release's tag (SITE-61); absent: the checkout's own. */
    windowsBuilds?: string[];
    /** The builds of the plugins the core ships at the release's tag (SITE-63); absent: the checkout's own. */
    manifestBuilds?: { id: string; name: string; kind?: string }[];
    /** The plugins' newest releases the site couldn't list, and when it tried (SITE-52). */
    refused?: Record<string, { version: string; at: number }>;
}
export function isVersion(text: string): boolean;
export function readSupport(env?: Record<string, string | undefined>): SupportData;

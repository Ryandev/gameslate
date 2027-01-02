import type { PluginView } from '@mabelguide/sdk';

export interface UpdatesPageSeen {
    /** null: no switch on the page */
    on: boolean | null;
    /** the sentences above "Plugins", and those under it (null: no such heading) */
    mabel: string[];
    plugins: string[] | null;
    warnings: string[];
    notes: { title: string; items: string[] } | null;
    buttons: string[];
}
export interface UpdatesPageExpected {
    on: boolean;
    installed: string;
    /** the sentence under the version, or each of them */
    says: string | string[];
    /** null while the plugins were never checked: the page then has no such part (UPDATES-45) */
    plugins: string[] | null;
    /** in the warning colour; none when left out */
    warnings?: string[];
    notes: { version: string; items: string[] } | null;
    /** the buttons beside Check now */
    press: string[];
}
export function pluginsSentences(plugins: readonly PluginView[], on: boolean): string[];
export const NO_UPDATES: string;
export function saysNoUpdates(
    plugin: { name: string; from: string | undefined; to: string | undefined },
    words: string,
): string[];
export const SHUT_NOTES: string;
export function readUpdatesPage(doc: Document): UpdatesPageSeen | null;
export interface VersionAhead {
    installed: string;
    version: string;
}
export function waitsForGame(ahead: VersionAhead): Omit<UpdatesPageExpected, 'plugins'>;
export function didNotInstall(ahead: VersionAhead): Omit<UpdatesPageExpected, 'plugins'>;
export function updatesPageProblems(
    seen: UpdatesPageSeen | null,
    expected: UpdatesPageExpected,
): string[];
export const PLUGINS_WRONG_MS: number;
export function updatesPageLooks(
    from: {
        read: () => Promise<UpdatesPageSeen | null>;
        /** null while Mabel doesn't answer */
        listPlugins: () => Promise<{ plugins: readonly PluginView[] } | null>;
        now?: () => number;
    },
    expected: Omit<UpdatesPageExpected, 'plugins'>,
): () => Promise<{ seen: UpdatesPageSeen | null; problems: string[]; fails: string | null }>;

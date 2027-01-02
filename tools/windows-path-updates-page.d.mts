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
    says: string;
    plugins: string[];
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
export function readUpdatesPage(doc: Document): UpdatesPageSeen | null;
export function updatesPageProblems(
    seen: UpdatesPageSeen | null,
    expected: UpdatesPageExpected,
): string[];

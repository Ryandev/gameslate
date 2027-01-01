export interface UpdatesPageSeen {
    on: boolean;
    sentences: string[];
    notes: { title: string; items: string[] } | null;
    buttons: string[];
}
export interface UpdatesPageExpected {
    on: boolean;
    installed: string;
    says: string;
    notes: { version: string; items: string[] } | null;
    /** what can be pressed beside Check now */
    press: string[];
}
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

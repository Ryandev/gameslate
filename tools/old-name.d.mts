export const OLD_NAME: string;
export const ALLOWED_FILE: 'tools/old-name-allowed.json';
/** What stays: every place in `file`, or those inside `words`. */
export interface Stay {
    file: string;
    count: number;
    reason: string;
    words?: string[];
}
export function repoFiles(root: string, env?: NodeJS.ProcessEnv): string[];
export function placesIn(text: string): number[];
export function spansOf(text: string, words: string): { start: number; end: number }[];
export function readAllowed(root: string): { on: boolean; stays: Stay[] };
export function excusedPlaces(text: string, entry: Pick<Stay, 'words'>): number[];
export function leftoversIn(root: string, stays: Stay[], env?: NodeJS.ProcessEnv): string[];
export function leftoversInBuilt(target: string): string[];

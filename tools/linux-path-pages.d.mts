export interface PageExpected {
    on: boolean;
    installed: string;
    says: string;
    warnings: string[];
    notes: { version: string; items: string[] } | null;
    press: string[];
}
export function neverChecked(installed: string): PageExpected;
export function found(of: { installed: string; version: string }): PageExpected;
export function upToDate(of: { on: boolean; installed: string }): PageExpected;
export function putBack(of: {
    on: boolean;
    installed: string;
    version: string;
    why: 'crashed' | 'no-answer' | 'interrupted';
}): PageExpected;

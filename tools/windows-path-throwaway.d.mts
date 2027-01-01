import type { KeyObject } from 'node:crypto';

export interface ThrowawayKeys {
    root: KeyObject;
    release: KeyObject;
    statement: Buffer;
}
export const TEST_MAJOR: number;
export const TEST_NOTES: string;
export function makeThrowawayKeys(nowMs: number): ThrowawayKeys;
export function stampCheckout(checkout: string, keys: ThrowawayKeys, version: string): void;
export const OLDER_PLUGIN: { id: string; version: string; sha256: string };
export function listOlderPlugin(
    checkout: string,
    fetchJson?: (url: string) => Promise<unknown>,
): Promise<void>;
export function publishHere(
    checkout: string,
    keys: ThrowawayKeys,
    release: { version: string; releases: string },
): void;

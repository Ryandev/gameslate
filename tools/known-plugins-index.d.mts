import type { PluginLock } from './pin-plugin.mjs';

export const INDEX_FILE: string;
export function indexText(
    lock: PluginLock,
    manifestOf: (id: string) => { id: string; version: string },
): string;
export function writeIndex(): void;

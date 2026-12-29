import type { SupportData, SupportGame } from './support.mjs';
export const SUPPORT_FILE: string;
export function supportOf(markdown: string): Omit<SupportGame, 'path'> | null;
export function supportOfJson(text: string): Omit<SupportGame, 'path'>;
export function recordFiles(paths: string[]): { file: string; readme: string }[];
export function collectPlugins(
    pins: readonly { id: string; repo: string; version: string }[],
    gh: (args: string[]) => string,
): SupportData['plugins'];

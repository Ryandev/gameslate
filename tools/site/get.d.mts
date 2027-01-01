import type { InstallWays } from '../release-notes.mjs';
export function offeredVersion(release: string, root?: string): string;
export function waysOf(version: string): InstallWays;
export function getPopup(release: string, root?: string): string;

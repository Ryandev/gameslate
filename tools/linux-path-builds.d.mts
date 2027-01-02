import type { ThrowawayKeys } from './windows-path-throwaway.mjs';

export type Behaviour = 'plain' | 'crashes' | 'slow' | 'silent';
export const SLOW_SECONDS: number;
export const BEHAVIOURS: Record<Behaviour, string>;
export function withFirstWords(bundle: string, authority: string, behaviour: Behaviour): string;
export function publishLinux(
    checkout: string,
    keys: ThrowawayKeys,
    release: { version: string; tar: Buffer; releases: string },
): void;

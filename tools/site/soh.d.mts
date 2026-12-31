import type { SupportData } from './support.mjs';
export const SOH_GAMES: string[];
export const READ_AGAINST: string;
export const SHOWS: readonly { id: string; title: string; text: string }[];
export const NOT_TRACKED: readonly string[];
export const REPORT_STEPS: readonly string[];
export function renderSohPage(support: SupportData): string;

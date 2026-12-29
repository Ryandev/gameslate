import type { AppReads } from './games.mjs';
import type { SupportData } from './support.mjs';
export { SOH_PATH } from './shell.mjs';
export const APP_WORDS: string[];
export interface Step {
    id: string;
    title: string;
    text: string;
}
export const FIRST_STEPS: readonly Step[];
export interface Safety extends Step {
    list?: readonly string[];
}
export const SAFETY: readonly Safety[];
export const AI_STATEMENT: readonly string[];
export const AI_CHECKS: readonly string[];
export function windowsSection(support: SupportData, app: AppReads): string;
export function renderDetailsPage(support: SupportData, app: AppReads): string;

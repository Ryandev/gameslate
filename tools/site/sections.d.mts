import type { SupportData } from './support.mjs';
export const APP_WORDS: string[];
export const SOH_PATH: string;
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
export function worksSection(support: SupportData): string;
export function getSection(): string;
export function firstSection(): string;
export function safeSection(): string;
export function aiSection(): string;

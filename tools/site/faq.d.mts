import type { AppReads } from './games.mjs';
import type { SupportData } from './support.mjs';
export const APP_WORDS: readonly string[];
export const INSTALLER_WORDS: readonly string[];
export interface Question {
    id: string;
    q: string;
    /** the answer, as HTML */
    a: string;
    /** the answer is steps to follow, so it may be longer */
    steps?: boolean;
    /** the answer lists what is done to check the work, so it may be longer (SITE-35) */
    checks?: boolean;
}
export function faqGroups(
    support: SupportData,
    app: AppReads,
): readonly { title: string; questions: readonly Question[] }[];
export function renderFaqPage(support: SupportData, app: AppReads): string;
export function faqLink(id: string): string;

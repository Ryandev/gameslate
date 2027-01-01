import type { AppReads } from './games.mjs';
import type { SupportData } from './support.mjs';
export const DEMO_MB: number;
export const BROWSERS: string;
export const PLUGIN_COMMAND: string;
export interface SiteTab {
    id: string;
    label: string;
    title: string;
    text: string;
    /** What the tab shows when it has no picture of the app. */
    drawn?: () => string;
}
export const TABS: readonly SiteTab[];
export const SAFE_POINTS: readonly (readonly [icon: string, title: string, text: string])[];
export function renderSitePage(
    support: SupportData,
    app: AppReads,
    missingPictures?: readonly string[],
): string;

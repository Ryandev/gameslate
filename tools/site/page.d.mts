import type { SupportData } from './support.mjs';
export const DEMO_PATH: string;
export const REPO_URL: string;
export const RELEASES_URL: string;
export const INSTALL_URL: string;
export const PLUGIN_DOCS_URL: string;
export const SITE_CSP: string;
export interface SiteButton {
    title: string;
    reads: RegExp;
    active?: boolean;
    /** clicks that take the button back to where it started (default 1) */
    backPresses?: number;
}
export interface SiteShot {
    id: string;
    panel: string;
    file: string;
    alt: string;
    caption?: string;
    toggles?: readonly SiteButton[];
    checks?: readonly SiteButton[];
    quotes?: readonly string[];
    packQuotes?: readonly string[];
    above?: string;
    height?: number;
}
export const SHOTS: readonly SiteShot[];
export interface SiteCard {
    id: string;
    title: string;
    text: string;
}
export interface SiteTab extends SiteCard {
    tab: string;
    shot?: string;
    tools?: readonly SiteCard[];
}
export const TABS: readonly SiteTab[];
export const FEATURES: readonly SiteCard[];
export const TRUST: readonly SiteCard[];
export function stockThemeBlock(css: string): string;
export function renderSitePage(support?: SupportData): string;

export const DEMO_PATH: string;
export const REPO_URL: string;
export const RELEASES_URL: string;
export const INSTALL_URL: string;
export const PLUGIN_DOCS_URL: string;
export const SITE_CSP: string;
export interface SiteShot {
    panel: string;
    file: string;
    alt: string;
    caption: string;
}
export const SHOTS: readonly SiteShot[];
export interface SiteCard {
    id: string;
    title: string;
    text: string;
}
export const FEATURES: readonly SiteCard[];
export const TRUST: readonly SiteCard[];
export function stockThemeBlock(css: string): string;
export function renderSitePage(): string;

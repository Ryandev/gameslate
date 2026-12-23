export const DEMO_PATH: string;
export const REPO_URL: string;
export const RELEASES_URL: string;
export const INSTALL_URL: string;
export const PLUGIN_DOCS_URL: string;
export const SOH_REPO_URL: string;
export const SITE_CSP: string;
export function esc(s: unknown): string;
export function pageShell(page: {
    up: string;
    title: string;
    description: string;
    nav: string;
    main: string;
}): string;

export const CHECKOUT_SOURCE: string[];
export function parsePinned(text: string): Record<string, string>;
export function parseManifest(text: string): Record<string, string>;
export function copyEngine(where: { jobDir: string; engineSrc: string; to: string }): void;
export function copyPluginSource(where: {
    pluginDir: string;
    commit: string;
    pinnedText: string;
    sourceDir: string;
}): void;

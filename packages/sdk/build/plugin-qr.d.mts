/** The sentence thrown for a repository field that is not exactly https://github.com/<owner>/<repo>. */
export const REPOSITORY_REFUSED: string;
/** What a screen reader says of the code. */
export const QR_LABEL: string;
/** The repository's address from a parsed package.json; throws REPOSITORY_REFUSED for any other form. */
export function repositoryAddress(pkg: unknown): string;
/** The SVG of the QR code whose content is the address in `<dir>/package.json`. */
export function pluginQrSvg(dir: string): string;
/** Draws the code (default `<dir>/docs/qr.svg`); with `check`, only says whether the file is the code the address gives. */
export function writePluginQr(options: { dir: string; out?: string; check?: boolean }): {
    file: string;
    state: 'written' | 'current' | 'stale';
};

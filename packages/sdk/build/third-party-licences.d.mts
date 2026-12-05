export function packageOf(modulePath: string): { name: string; dir: string } | undefined;
export function licenceOf(pkg: { name: string; dir: string }): {
    name: string;
    version: string;
    text: string;
};
export function renderLicences(title: string, modulePaths: readonly string[]): string;

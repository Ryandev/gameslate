export interface BundledPackage {
    name: string;
    dir: string;
}
export function packageOf(modulePath: string): BundledPackage | undefined;
export function licenceOf(pkg: BundledPackage): { name: string; version: string; text: string };
export function renderLicences(title: string, modulePaths: Iterable<string>): string;

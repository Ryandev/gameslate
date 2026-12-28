export interface BundledPackage {
    name: string;
    dir: string;
}
export function packageOf(modulePath: string): BundledPackage | undefined;
export function licenceOf(pkg: BundledPackage): { name: string; version: string; text: string };
export function renderLicences(title: string, modulePaths: Iterable<string>): string;
/** webp_enc.LICENSE: @jsquash/webp's licence and that of the libwebp compiled into its module. */
export function webpLicence(repoRoot: string): string;

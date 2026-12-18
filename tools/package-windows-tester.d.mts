export interface NodePin {
    version: string;
    file: string;
    sha256: string;
}
export interface ZipEntry {
    name: string;
    data: Buffer;
}
export interface KoffiPin {
    version: string;
    /** the release's own name: the version, or version-N for a later build of it */
    release: string;
    file: string;
    sha256: string;
}
export interface KoffiFiles {
    pin: KoffiPin;
    node: Buffer;
    licence: Buffer;
}
export function readKoffiPin(text: string, installedVersion: string): KoffiPin;
export function koffiUrl(pin: KoffiPin): string;
export function koffiLicence(repoRoot: string): Buffer;
export const TESTER_FILES: ReadonlyArray<readonly [from: string, to: string]>;
export const NODE_FILES: ReadonlyArray<readonly [from: string, to: string]>;
export function readNodePin(text: string): NodePin;
export function nodeUrl(pin: NodePin): string;
export function sha256Of(bytes: Uint8Array): string;
export function checkSha256(bytes: Uint8Array, pin: NodePin | KoffiPin): void;
export function crlf(text: string): string;
export function zipEntries(entries: readonly ZipEntry[]): Buffer;
export function readZip(zip: Buffer): Map<string, Buffer>;
export function testerEntries(
    repoRoot: string,
    root: string,
    node: { zip: Buffer; pin: NodePin },
    koffi: KoffiFiles,
): ZipEntry[];
export function pinnedDownload(
    pin: { file: string; sha256: string },
    url: string,
    cacheDir: string,
): Promise<Buffer>;

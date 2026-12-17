export interface NodePin {
    version: string;
    file: string;
    sha256: string;
}
export interface ZipEntry {
    name: string;
    data: Buffer;
}
export const TESTER_FILES: ReadonlyArray<readonly [from: string, to: string]>;
export const NODE_FILES: ReadonlyArray<readonly [from: string, to: string]>;
export function readNodePin(text: string): NodePin;
export function nodeUrl(pin: NodePin): string;
export function sha256Of(bytes: Uint8Array): string;
export function checkSha256(bytes: Uint8Array, pin: NodePin): void;
export function crlf(text: string): string;
export function zipEntries(entries: readonly ZipEntry[]): Buffer;
export function readZip(zip: Buffer): Map<string, Buffer>;
export function testerEntries(
    repoRoot: string,
    root: string,
    nodeZip: Buffer,
    pin: NodePin,
): ZipEntry[];

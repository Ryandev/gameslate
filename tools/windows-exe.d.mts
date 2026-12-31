export const SEA_CONFIG: { execArgv: string[]; main: string; output: string };
export const SEA_FUSE: string;
export const SEA_RESOURCE: string;
export function exeVersion(version: string): [number, number, number, number];
export function exeStrings(version: string, nodeVersion: string): Record<string, string>;
export function seaBlob(node: string, mainFile: string): Buffer;
export function seaExe(
    nodeExe: Uint8Array,
    blob: Uint8Array,
    o: { version: string; nodeVersion: string; icon: Uint8Array },
): Buffer;
export function readExe(bin: Buffer): {
    strings: Record<string, string>;
    fileVersion: number;
    blob: Buffer | null;
    fuseFlipped: boolean;
    icons: number;
    signed: boolean;
};
export function readTarGzFile(tgz: Uint8Array, name: string): Buffer;

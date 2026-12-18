export interface InnoPin {
    version: string;
    file: string;
    url: string;
    sha256: string;
}
export function readInnoPin(text: string): InnoPin;
export function installerName(version: string): string;
export function folderFiles(zip: Buffer, version: string): Map<string, Buffer>;
export function isccArgs(o: {
    version: string;
    sourceDir: string;
    outDir: string;
    script: string;
}): string[];

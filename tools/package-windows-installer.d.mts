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
    pluginsInclude?: string;
}): string[];
export interface OfferedPlugin {
    id: string;
    name: string;
    games: string[];
    permissions: string[];
    files?: string[];
}
export function readOffer(text: string): OfferedPlugin[];
export function pluginsInclude(offer: readonly OfferedPlugin[]): string;
export function readPluginOffer(
    sourceDir: string,
    exec: (file: string, args: string[], options: { encoding: 'utf8' }) => string,
): OfferedPlugin[];

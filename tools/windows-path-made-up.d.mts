import type { PluginManifest } from '@mabelguide/sdk';
import type { PsxDisc } from '@mabelguide/sources/consoles/psx';

/** The fakes of the packages' own tests, as tools/windows-path-made-up-parts.ts names them. */
export interface MadeUpParts {
    SDK_API: number;
    PSX_EXE_HEADER_BYTES: number;
    psxBuildId: (disc: PsxDisc) => string;
}
export interface MadeUpDisc {
    image: Uint8Array;
    exe: Uint8Array;
    loadAddress: number;
    buildId: string;
    sha1: string;
}
export interface MadeUpPlugin {
    manifest: PluginManifest;
    zip: Buffer;
    published: PluginManifest;
}
export const MADE_UP: {
    plugin: string;
    name: string;
    game: string;
    title: string;
    folder: string;
    disc: string;
};
export function madeUpParts(root?: string): Promise<MadeUpParts>;
export function makeDisc(parts: MadeUpParts): MadeUpDisc;
export function makePlugin(parts: MadeUpParts, disc: MadeUpDisc, version: string): MadeUpPlugin;
export function publishPlugin(folder: string, plugin: MadeUpPlugin): void;
export function placeDisc(home: string, disc: MadeUpDisc): void;
export function startEmulator(
    parts: MadeUpParts,
    disc: MadeUpDisc,
    root?: string,
): { ready: Promise<void>; pid: number; close: () => Promise<void> };

import type { MapsDeclaration } from './release-plugins.mjs';

export const MAPS_SINCE_SDK: string;
export function parseMapsDeclaration(value: string | undefined, usage: string): MapsDeclaration;
export function checkMapsNames(
    maps: readonly MapsDeclaration[],
    releases: ReadonlyArray<{ id: string }>,
    usage: string,
): void;
export function checkMapsAgainstManifest(
    declared: ReadonlyArray<{ id?: string; game: string; changed: boolean }>,
    text: string,
    file: string,
): void;
export function withMapsSince(text: string, gameId: string, version: string, file: string): string;
interface PluginManifestCopy {
    version: string;
    assets?: { sha256: string };
    wasm?: ReadonlyArray<{ file: string; sha256: string }>;
    games: ReadonlyArray<{ id: string }>;
}
interface ProblemArgs {
    id: string;
    previous: PluginManifestCopy;
    next: PluginManifestCopy;
    declared: ReadonlyArray<{ game: string; changed: boolean }>;
}
export interface MapsProblem {
    kind: 'unsaid' | 'needless';
    games: string[];
    text: string;
}
export function mapsProblemOf(args: ProblemArgs): MapsProblem | null;
export function mapsDeclarationProblem(args: ProblemArgs): string | null;
export function mapsStop(args: {
    id: string;
    version: string;
    problem: MapsProblem;
    raised: ReadonlyArray<{ game: string; was?: string }>;
    dir: string;
    files: readonly string[];
}): string;

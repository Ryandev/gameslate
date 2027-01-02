import type { MapsManifest } from './pack-show-plan.mjs';

export function stageMaps(options: {
    maps: string;
    assetsDir: string;
    gameId: string;
    manifest: MapsManifest;
    builtAt?: string;
}): void;

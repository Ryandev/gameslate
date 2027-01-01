import { guard } from '../guard.js';
import type { GameBuild } from './manifest-schema.js';

/** How the core matches a build (SETTINGS-48): a program by its build id; an image by its
 * header id and sha1. */
export type BuildPin =
    | { kind: 'program'; gameCodeSha1?: readonly string[] }
    | { kind: 'image'; sha1s: readonly string[] };

export function buildPin(build: GameBuild): BuildPin {
    switch (build.kind) {
        case 'program':
            return {
                kind: 'program',
                ...(build.gameCodeSha1 ? { gameCodeSha1: build.gameCodeSha1 } : {}),
            };
        case 'image': {
            /* GameBuildSchema refuses an image build with neither */
            const sha1s = build.sha1s ?? (build.sha1 === undefined ? undefined : [build.sha1]);
            guard(sha1s !== undefined, `image build ${build.id} has no sha1`);
            return { kind: 'image', sha1s };
        }
        case undefined:
            /* the manifest's own check (buildKindProblem) refuses a build that says no kind */
            throw new TypeError(`build ${build.id} says no kind`);
    }
}

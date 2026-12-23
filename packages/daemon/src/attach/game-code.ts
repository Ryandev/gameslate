import fs from 'node:fs';
import path from 'node:path';
import { fileSha1 } from '@gameslate/sources';
import type { ImageHashes } from '../pack/image-hashes.js';

/*
 * Which Unity game a program is (MONO-01, MONO-02). Its executable can be Unity's stock player, the
 * same file in many games, so the build id alone would match a game the plugin was never allowed.
 * The game's own C# code sits in the `<program>_Data` folder beside it, and that is what tells.
 */

/** What is known of the game code beside a program; `none` for a program that isn't Unity's. */
export type GameCode =
    | { kind: 'none' }
    | { kind: 'checking' }
    | { kind: 'unreadable' }
    | { kind: 'sha1'; sha1: string };

const GAME_CODE = path.join('Managed', 'Assembly-CSharp.dll');

const isMissing = (e: unknown): boolean =>
    e instanceof Error && 'code' in e && (e.code === 'ENOENT' || e.code === 'ENOTDIR');

/* there, or there but not to be looked at: either way it isn't a program without one */
function mayExist(folder: string): boolean {
    try {
        fs.statSync(folder);
        return true;
    } catch (e) {
        /* Recovered: only "no such folder" says there is none; any other failure counts as there,
         * so the program is refused rather than taken by its build id alone. */
        return !isMissing(e);
    }
}

/** The game code beside the program at `exePath`: `Game_Data` for `Game.x86_64`, `Game.exe`, `Game`. */
export function gameCodeBeside(exePath: string, hashes: ImageHashes): GameCode {
    /* what Linux adds to the path of a program replaced while it runs */
    const file = exePath.replace(/ \(deleted\)$/, '');
    const { dir, base, name } = path.parse(file);
    const data = [...new Set([name, base])]
        .map(stem => path.join(dir, `${stem}_Data`))
        .find(mayExist);
    if (data === undefined) return { kind: 'none' };
    const code = path.join(data, GAME_CODE);
    const hashed = hashes.sha1Of({ path: code, sha1: () => fileSha1(code) });
    switch (hashed.state) {
        case 'hashing':
            return { kind: 'checking' };
        case 'failed':
            return { kind: 'unreadable' };
        case 'hashed':
            return { kind: 'sha1', sha1: hashed.sha1 };
    }
}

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
    /** `reason` is for the player's screens: a path in it starts at `~` */
    | { kind: 'unreadable'; reason: string }
    | { kind: 'sha1'; sha1: string };

const GAME_CODE = path.join('Managed', 'Assembly-CSharp.dll');

const isMissing = (e: unknown): boolean =>
    e instanceof Error && 'code' in e && (e.code === 'ENOENT' || e.code === 'ENOTDIR');

/* what Unity's player brings with it: beside a program, it is a Unity game's */
const UNITY_PLAYERS = ['unityplayer.so', 'unityplayer.dll'];

/* The names beside a program; none for a folder that isn't there. */
function namesIn(folder: string): readonly string[] | { reason: string } {
    try {
        return fs.readdirSync(folder);
    } catch (e) {
        /* Recovered: a folder the core can't see at all looks like a program without one (MONO-02);
         * any other failure counts as Unity's, so the program is refused rather than taken by its
         * build id alone. */
        return isMissing(e) ? [] : { reason: "the game's folder couldn't be listed" };
    }
}

/** The game code beside the program at `exePath`: `Game_Data` for `Game.x86_64`, `Game.exe`, `Game`,
 * in any case: Wine finds a Windows game's folder whichever way it is written. */
export function gameCodeBeside(exePath: string, hashes: ImageHashes): GameCode {
    /* what Linux adds to the path of a program replaced while it runs */
    const file = exePath.replace(/ \(deleted\)$/, '');
    const { dir, base, name } = path.parse(file);
    const names = namesIn(dir);
    if ('reason' in names) return { kind: 'unreadable', reason: names.reason };
    const wanted = [name, base].map(stem => `${stem}_Data`.toLowerCase());
    /* two that differ only in case: which one the game reads can't be told */
    const found = names.filter(entry => wanted.includes(entry.toLowerCase()));
    if (found.length > 1)
        return { kind: 'unreadable', reason: 'the game has several data folders' };
    const [data] = found;
    if (data === undefined)
        return names.some(entry => UNITY_PLAYERS.includes(entry.toLowerCase()))
            ? { kind: 'unreadable', reason: 'the game has no data folder' }
            : { kind: 'none' };
    const code = path.join(dir, data, GAME_CODE);
    const hashed = hashes.sha1Of({ path: code, sha1: () => fileSha1(code) });
    switch (hashed.state) {
        case 'hashing':
            return { kind: 'checking' };
        case 'failed':
            return { kind: 'unreadable', reason: hashed.reason };
        case 'hashed':
            return { kind: 'sha1', sha1: hashed.sha1 };
    }
}

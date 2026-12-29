import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { pngInfo, sha256Of } from '../tools/make-app-icons.mjs';
import {
    mapOf,
    STEAM_ART_DESIGNS,
    STEAM_ART_KINDS,
    STEAM_ART_RECORD,
    steamArtFile,
} from '../tools/make-steam-art.mjs';

/* The pictures of the app's entry in Steam, made by tools/make-steam-art.mjs and never by hand. */

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => fs.readFileSync(path.join(repo, rel));
const hashes = (files: string[]) =>
    Object.fromEntries(files.map(file => [file, sha256Of(read(file))]));

describe("the entry's pictures in Steam", () => {
    it('STEAMENTRY-23: were made from the designs there now (else: node tools/make-steam-art.mjs)', () => {
        const record: unknown = JSON.parse(read(STEAM_ART_RECORD).toString('utf8'));
        expect(record).toEqual({
            from: hashes(STEAM_ART_DESIGNS),
            made: hashes(STEAM_ART_KINDS.map(steamArtFile)),
        });
        expect(read(steamArtFile('logo')).equals(read('tools/steam-art/logo.png'))).toBe(true);
    });

    it("STEAMENTRY-23: are Steam's five at its sizes, the icon and the logo clear behind, all small", () => {
        const sizes = STEAM_ART_KINDS.map(kind => {
            const png = read(steamArtFile(kind));
            expect(png.length, kind).toBeLessThan(300 * 1024);
            const { width, height, alpha } = pngInfo(png);
            return [kind, width, height, alpha];
        });
        expect(sizes).toEqual([
            ['icon', 256, 256, true],
            ['poster', 600, 900, false],
            ['banner', 920, 430, false],
            ['background', 1920, 620, false],
            ['logo', 1489, 410, true],
        ]);
    });

    it("STEAMENTRY-23: the backdrop is the icon's own map, and an icon without one is refused", () => {
        expect(mapOf(read('tools/steam-art/icon.svg').toString('utf8'))).toContain('<path d="M-6');
        expect(() => mapOf('<svg/>')).toThrow('no map inside its circle');
    });
});

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

/*
 * Every emulated image a game pins (`kind: "image"`, matched by its `sha1`) says where the sha1
 * came from: the game's README names the full 40-hex sha1 on a line that also says
 * `drive sha1` (`gameslate drive sha1 <rom|disc.cue>`) or `run.json` (a run's `dataTrackSha1`),
 * as in "US 1.1 ROM (sha1 09f0d105…7b7a, from `gameslate drive sha1` on the ROM, 2026-12-13)".
 * The README is the one whose frontmatter `gameId` is the game's. Why: on 2026-12-13 a plugin
 * release pinned disc sha1s no one could trace to an image, so nothing said they were the discs
 * its addresses had been checked on.
 */
const SHA1 = /^[0-9a-f]{40}$/i;
const SOURCE = /drive sha1|run\.json/;

const ManifestSchema = z.object({
    games: z.array(
        z.object({
            id: z.string(),
            builds: z
                .array(z.object({ id: z.string(), kind: z.string(), sha1: z.string().optional() }))
                .default([]),
        }),
    ),
});
type Manifest = z.infer<typeof ManifestSchema>;

/** The image pins whose sha1 no line of their game's README names beside its source. */
export function untracedPins(
    manifest: Manifest,
    readmes: ReadonlyArray<{ gameId: string; text: string }>,
): string[] {
    return manifest.games.flatMap(game =>
        game.builds
            .filter(b => b.kind === 'image')
            .flatMap(b => {
                const where = `${game.id} ${b.id}`;
                if (b.sha1 === undefined || !SHA1.test(b.sha1)) return [`${where}: no full sha1`];
                const sha1 = b.sha1.toLowerCase();
                const readme = readmes.find(r => r.gameId === game.id);
                if (readme === undefined) return [`${where}: no README with gameId ${game.id}`];
                const traced = readme.text
                    .split('\n')
                    .some(line => line.toLowerCase().includes(sha1) && SOURCE.test(line));
                return traced
                    ? []
                    : [`${where}: sha1 ${sha1} has no line saying where it came from`];
            }),
    );
}

/* plugin/<game>/README.md, and plugin/README.md in a plugin of one game */
function gameReadmes(): Array<{ gameId: string; text: string }> {
    const plugin = import.meta.dirname;
    const folders = fs
        .readdirSync(plugin, { withFileTypes: true })
        .filter(d => d.isDirectory())
        .map(d => path.join(plugin, d.name, 'README.md'));
    return [path.join(plugin, 'README.md'), ...folders]
        .filter(p => fs.existsSync(p))
        .flatMap(p => {
            const text = fs.readFileSync(p, 'utf8');
            const gameId = /^---\n[\s\S]*?^gameId: *(\S+)/m.exec(text)?.[1];
            return gameId === undefined ? [] : [{ gameId, text }];
        });
}

const SHA = '09f0d105f476b00efa5303a3ebc42e60a7753b7a';
const pin = (sha1?: string): Manifest => ({
    games: [{ id: 'g', builds: [{ id: 'NFXE.1', kind: 'image', sha1 }] }],
});

describe('image pin provenance', () => {
    it.each([
        [
            'named with drive sha1',
            pin(SHA),
            `- US 1.1 (sha1 \`${SHA}\`, from \`gameslate drive sha1\`)`,
            [],
        ],
        [
            'named with run.json',
            pin(SHA),
            `- disc 1: ${SHA.toUpperCase()} (run.json dataTrackSha1)`,
            [],
        ],
        [
            'named, no source',
            pin(SHA),
            `- US 1.1 (sha1 ${SHA})`,
            ['g NFXE.1: sha1 ' + SHA + ' has no line saying where it came from'],
        ],
        [
            'source on another line',
            pin(SHA),
            `sha1 ${SHA}\nfrom gameslate drive sha1`,
            ['g NFXE.1: sha1 ' + SHA + ' has no line saying where it came from'],
        ],
        [
            'shortened sha1',
            pin(SHA),
            '- sha1 09f0d105… from `gameslate drive sha1`',
            ['g NFXE.1: sha1 ' + SHA + ' has no line saying where it came from'],
        ],
        ['no sha1 pinned', pin(), 'anything', ['g NFXE.1: no full sha1']],
    ])('%s', (_, manifest, text, flagged) => {
        expect(untracedPins(manifest, [{ gameId: 'g', text }])).toEqual(flagged);
    });

    it("needs the game's own README", () => {
        expect(untracedPins(pin(SHA), [{ gameId: 'other', text: `${SHA} drive sha1` }])).toEqual([
            'g NFXE.1: no README with gameId g',
        ]);
    });

    it('leaves program builds alone', () => {
        const manifest = { games: [{ id: 'g', builds: [{ id: 'abc', kind: 'program' }] }] };
        expect(untracedPins(manifest, [])).toEqual([]);
    });

    it("every image this plugin pins is traced in its game's README", () => {
        const manifest = ManifestSchema.parse(
            JSON.parse(fs.readFileSync(new URL('./manifest.json', import.meta.url), 'utf8')),
        );
        expect(untracedPins(manifest, gameReadmes())).toEqual([]);
    });
});

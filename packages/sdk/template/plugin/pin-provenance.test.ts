import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

/*
 * Every emulated image a game pins (`kind: "image"`, matched by its `sha1`) says where the sha1
 * came from: the game's README names the full 40-hex sha1 on a line that also says
 * `drive sha1` (`mabel drive sha1 <rom|disc.cue>`), `drive disc-check` or `run.json` (a run's `dataTrackSha1`),
 * as in "US 1.1 ROM (sha1 09f0d105…7b7a, from `mabel drive sha1` on the ROM, 2026-12-13)".
 * The README is the one in the game's folder: its `support.json` names the game, or the README's own
 * frontmatter does where the record hasn't moved there yet. Why: on 2026-12-13 a plugin
 * release pinned disc sha1s no one could trace to an image, so nothing said they were the discs
 * its addresses had been checked on.
 */
const SHA1 = /^[0-9a-f]{40}$/i;
const SOURCE = /drive (?:sha1|disc-check)|run\.json/;

const ManifestSchema = z.object({
    games: z.array(
        z.object({
            id: z.string(),
            builds: z
                .array(
                    z.object({
                        id: z.string(),
                        kind: z.string(),
                        sha1: z.string().optional(),
                        sha1s: z.array(z.string()).optional(),
                    }),
                )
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
                /* a build lists `sha1`, or `sha1s` for an image dumped more than one way */
                const listed = b.sha1s ?? (b.sha1 === undefined ? [] : [b.sha1]);
                if (listed.length === 0 || !listed.every(s => SHA1.test(s)))
                    return [`${where}: no full sha1`];
                const readme = readmes.find(r => r.gameId === game.id);
                if (readme === undefined) return [`${where}: no README with gameId ${game.id}`];
                const lines = readme.text.split('\n').map(line => line.toLowerCase());
                return listed
                    .map(s => s.toLowerCase())
                    .filter(sha1 => !lines.some(line => line.includes(sha1) && SOURCE.test(line)))
                    .map(sha1 => `${where}: sha1 ${sha1} has no line saying where it came from`);
            }),
    );
}

const SupportFileSchema = z.object({ gameId: z.string() });

/* plugin/<game>/README.md, and plugin/README.md in a plugin of one game */
function gameReadmes(plugin: string): Array<{ gameId: string; text: string }> {
    const folders = fs
        .readdirSync(plugin, { withFileTypes: true })
        .filter(d => d.isDirectory())
        .map(d => path.join(plugin, d.name, 'README.md'));
    return [path.join(plugin, 'README.md'), ...folders]
        .filter(p => fs.existsSync(p))
        .flatMap(p => {
            const text = fs.readFileSync(p, 'utf8');
            const support = path.join(path.dirname(p), 'support.json');
            const gameId = fs.existsSync(support)
                ? SupportFileSchema.parse(JSON.parse(fs.readFileSync(support, 'utf8'))).gameId
                : /^---\n[\s\S]*?^gameId: *(\S+)/m.exec(text)?.[1];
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
            `- US 1.1 (sha1 \`${SHA}\`, from \`mabel drive sha1\`)`,
            [],
        ],
        [
            'TEMPLATE-26: named with drive disc-check',
            pin(SHA),
            `- US 1.1 (sha1 \`${SHA}\`, the one to pin of \`mabel drive disc-check\`)`,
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
            `sha1 ${SHA}\nfrom mabel drive sha1`,
            ['g NFXE.1: sha1 ' + SHA + ' has no line saying where it came from'],
        ],
        [
            'shortened sha1',
            pin(SHA),
            '- sha1 09f0d105… from `mabel drive sha1`',
            ['g NFXE.1: sha1 ' + SHA + ' has no line saying where it came from'],
        ],
        ['no sha1 pinned', pin(), 'anything', ['g NFXE.1: no full sha1']],
    ])('%s', (_, manifest, text, flagged) => {
        expect(untracedPins(manifest, [{ gameId: 'g', text }])).toEqual(flagged);
    });

    /* #1059: a build listing several dumps names where each came from, one line apiece */
    it('SETTINGS-827: traces every sha1 of a build that lists several, and flags the one nothing names', () => {
        const OTHER = '34278d31'.padEnd(40, '0');
        const several: Manifest = {
            games: [{ id: 'g', builds: [{ id: 'NFXE.1', kind: 'image', sha1s: [SHA, OTHER] }] }],
        };
        const text = `- ours (sha1 ${SHA}, from \`mabel drive sha1\`)\n- the published one: ${OTHER}`;
        expect(untracedPins(several, [{ gameId: 'g', text }])).toEqual([
            `g NFXE.1: sha1 ${OTHER} has no line saying where it came from`,
        ]);
        expect(
            untracedPins(several, [{ gameId: 'g', text: `${text} (run.json dataTrackSha1)` }]),
        ).toEqual([]);
        const bad: Manifest = {
            games: [{ id: 'g', builds: [{ id: 'NFXE.1', kind: 'image', sha1s: ['nope'] }] }],
        };
        expect(untracedPins(bad, [{ gameId: 'g', text }])).toEqual(['g NFXE.1: no full sha1']);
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

    it('finds a game by its support.json, or by its README where the record is still there', () => {
        const plugin = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-provenance-'));
        try {
            const write = (game: string, file: string, text: string) => {
                fs.mkdirSync(path.join(plugin, game), { recursive: true });
                fs.writeFileSync(path.join(plugin, game, file), text);
            };
            write('moved', 'README.md', '# Moved');
            write('moved', 'support.json', JSON.stringify({ gameId: 'g1' }));
            write('older', 'README.md', '---\ngameId: g2\n---\n');
            write('neither', 'README.md', '# Notes');
            expect(gameReadmes(plugin).map(r => r.gameId)).toEqual(['g1', 'g2']);
        } finally {
            fs.rmSync(plugin, { recursive: true });
        }
    });

    it("every image this plugin pins is traced in its game's README", () => {
        const manifest = ManifestSchema.parse(
            JSON.parse(fs.readFileSync(new URL('./manifest.json', import.meta.url), 'utf8')),
        );
        expect(untracedPins(manifest, gameReadmes(import.meta.dirname))).toEqual([]);
    });
});

import { guardNotNull, UnsupportedVersionSchema, type PluginManifest } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { KNOWN_PLUGINS, type KnownEntry } from './install/known-plugins.js';
import { unsupportedVersionNotice } from './unsupported-version.js';

/* a listing the core pins: one game, its aliases, and its builds with their version labels */
function listing(
    builds: Array<{ id: string; version?: string }>,
    over: { repo?: string; title?: string } = {},
): KnownEntry[] {
    const base = KNOWN_PLUGINS[0];
    guardNotNull(base, 'there is no known plugin');
    const manifest: PluginManifest = {
        ...base.manifest,
        games: [
            {
                id: 'game-a',
                title: over.title ?? 'Game A (the port)',
                inputs: [],
                downloads: [],
                aliases: ['a'],
                builds: builds.map(b => ({ name: 'a.elf', kind: 'program' as const, ...b })),
            },
        ],
    };
    return [{ ...base, repo: over.repo ?? 'Someone/gameslate-a', manifest }];
}

describe('unsupportedVersionNotice', () => {
    it("SHELL-32: names the game by the title in the core's own listing", () => {
        const notice = unsupportedVersionNotice(
            { gameId: 'game-a', buildId: 'abc123' },
            listing([{ id: 'x' }]),
        );
        expect(notice.game).toBe('Game A (the port)');
        /* an alias names the same game */
        expect(
            unsupportedVersionNotice({ gameId: 'a', buildId: null }, listing([{ id: 'x' }])).game,
        ).toBe('Game A (the port)');
    });

    it('SHELL-32: a game the core has no listing for has no name, never the id it was given', () => {
        const notice = unsupportedVersionNotice(
            { gameId: 'made-up-by-a-plugin', buildId: 'abc' },
            listing([{ id: 'x' }]),
        );
        expect(notice).toEqual({ game: null, works: [], supportUrl: null, buildId: 'abc' });
    });

    it('SHELL-34: lists the labels its listing gives its builds, once each, and none it does not', () => {
        const notice = unsupportedVersionNotice(
            { gameId: 'game-a', buildId: 'abc' },
            listing([
                { id: 'one', version: '9.1.2' },
                { id: 'two', version: '9.1.2' },
                { id: 'three' },
                { id: 'four', version: '9.0.0' },
            ]),
        );
        expect(notice.works).toEqual(['9.1.2', '9.0.0']);
        expect(
            unsupportedVersionNotice({ gameId: 'game-a', buildId: 'abc' }, listing([{ id: 'one' }]))
                .works,
        ).toEqual([]);
    });

    it("SHELL-35: the support page is the plugin repository's issues, from the core's list", () => {
        const notice = unsupportedVersionNotice(
            { gameId: 'game-a', buildId: 'abc' },
            listing([{ id: 'x' }]),
        );
        expect(notice.supportUrl).toBe('https://github.com/Someone/gameslate-a/issues');
        expect(
            unsupportedVersionNotice(
                { gameId: 'game-a', buildId: 'abc' },
                listing([{ id: 'x' }], { repo: 'not a repo/../x?y=1' }),
            ).supportUrl,
        ).toBeNull();
    });

    it("SHELL-36: keeps the build id the core read, and SHELL-39: drops one that isn't a plain token", () => {
        const found = (buildId: string | null) =>
            unsupportedVersionNotice({ gameId: 'game-a', buildId }, listing([{ id: 'x' }]));
        expect(found('0cd3fd52dd8834afa2fee593e555cb3ea893fab2').buildId).toBe(
            '0cd3fd52dd8834afa2fee593e555cb3ea893fab2',
        );
        expect(found(null).buildId).toBeNull();
        expect(found('see https://evil.example/?k=secret').buildId).toBeNull();
        expect(found('a'.repeat(129)).buildId).toBeNull();
    });

    it('SHELL-39: every notice it makes is one the wire schema accepts, hostile listing or not', () => {
        const hostile = listing([{ id: 'x', version: '9.1.2' }], {
            title: `Game\u202e\u200b   <img src=x onerror=1>\n${'long '.repeat(100)}`,
        });
        const notice = unsupportedVersionNotice({ gameId: 'game-a', buildId: 'abc' }, hostile);
        expect(UnsupportedVersionSchema.safeParse(notice).success).toBe(true);
        expect(notice.game).not.toMatch(/[\u202e\u200b\n]/u);
        expect(notice.game?.length).toBeLessThanOrEqual(300);
    });

    it("SHELL-32: the real pinned Ship of Harkinian listing names the game and the plugin's issues", () => {
        const notice = unsupportedVersionNotice({
            gameId: 'ship-of-harkinian',
            buildId: '0cd3fd52dd8834afa2fee593e555cb3ea893fab2',
        });
        expect(notice.game).toBe('The Legend of Zelda: Ocarina of Time (Ship of Harkinian)');
        expect(notice.supportUrl).toBe(
            'https://github.com/Ryandev/gameslate-shipofharkinian/issues',
        );
    });
});

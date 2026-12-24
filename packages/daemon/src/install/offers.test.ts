import { describe, expect, it } from 'vitest';
import { makeRelease } from '../testing/plugin-release.js';
import { knownView, type KnownEntry } from './known-plugins.js';
import { InstallOffers, SCAN_REUSE_MS } from './offers.js';

const entryOf = (id: string, games: string[]): KnownEntry => {
    const release = makeRelease({
        id,
        games,
        builds: [{ id: `${id}-build`, name: 'game.exe', kind: 'program' }],
    });
    return {
        id,
        repo: `o/gameslate-${id}`,
        version: release.manifest.version,
        url: `https://github.com/o/gameslate-${id}/releases/download/v${release.manifest.version}/${id}-${release.manifest.version}.zip`,
        sha256: 'a'.repeat(64),
        manifest: release.manifest,
    };
};

const buildOf = (entry: KnownEntry, game: number): string => {
    const id = entry.manifest.games[game]?.builds?.[0]?.id;
    if (!id) throw new Error('no build');
    return id;
};

function offersFor(
    entries: KnownEntry[],
    state: { running: string[]; installed: string[]; scans: number; now: number },
) {
    return new InstallOffers({
        index: entries,
        uninstalled: () => entries.filter(e => !state.installed.includes(e.id)).map(knownView),
        runningBuildIds: () => {
            state.scans++;
            return new Set(state.running);
        },
        now: () => state.now,
    });
}

describe('InstallOffers', () => {
    const demo = entryOf('demo', ['demo-game', 'second']);
    const other = entryOf('other', ['other-game']);

    it('SETTINGS-101, 123: offers an uninstalled plugin when a build it lists runs, and nothing when none does', () => {
        const state = { running: [] as string[], installed: [] as string[], scans: 0, now: 0 };
        const offers = offersFor([demo, other], state);
        expect(offers.current()).toBeNull();
        state.running = ['not-a-build', buildOf(demo, 0)];
        state.now = SCAN_REUSE_MS;
        const offer = offers.current();
        expect(offer?.plugin.id).toBe('demo');
        expect(offer?.game).toEqual({ id: 'demo-game', title: demo.manifest.games[0]?.title });
        /* the offer carries the pinned zip's hash for Install to send back, never a URL */
        expect(offer?.plugin.sha256).toBe(demo.sha256);
        expect(JSON.stringify(offer)).not.toContain('github.com');
    });

    it('SETTINGS-101: an installed plugin is not offered', () => {
        const state = { running: [buildOf(demo, 0)], installed: ['demo'], scans: 0, now: 0 };
        expect(offersFor([demo, other], state).current()).toBeNull();
    });

    it('SETTINGS-101: Not now silences that game only, until Settings opens', () => {
        const state = {
            running: [buildOf(demo, 0)],
            installed: [] as string[],
            scans: 0,
            now: 0,
        };
        const offers = offersFor([demo], state);
        expect(offers.current()?.game.id).toBe('demo-game');
        offers.notNow('demo', 'demo-game');
        expect(offers.current()?.game.id).toBe('second');
        offers.notNow('demo', 'second');
        expect(offers.current()).toBeNull();
        offers.settingsOpened();
        expect(offers.current()?.game.id).toBe('demo-game');
    });

    it('SETTINGS-123: the programs are looked at again only after a few seconds', () => {
        const state = { running: [buildOf(demo, 0)], installed: [] as string[], scans: 0, now: 0 };
        const offers = offersFor([demo], state);
        offers.current();
        state.now = SCAN_REUSE_MS - 1;
        offers.current();
        expect(state.scans).toBe(1);
        state.now = SCAN_REUSE_MS;
        offers.current();
        expect(state.scans).toBe(2);
    });

    it('SETTINGS-123: a plugin the running core cannot load is not offered', () => {
        const blocked = entryOf('blocked', ['g']);
        const needsNewer: KnownEntry = {
            ...blocked,
            manifest: { ...blocked.manifest, minSdk: '999.0.0' },
        };
        const state = {
            running: [buildOf(blocked, 0)],
            installed: [] as string[],
            scans: 0,
            now: 0,
        };
        expect(offersFor([needsNewer], state).current()).toBeNull();
    });

    it('SETTINGS-123: with no uninstalled plugin to offer, the running programs are not looked at', () => {
        const state = { running: [buildOf(demo, 0)], installed: ['demo'], scans: 0, now: 0 };
        expect(offersFor([demo], state).current()).toBeNull();
        expect(state.scans).toBe(0);
    });

    it("SETTINGS-123: a build that pins its game's code is not offered on the program's id alone", () => {
        const pinned: KnownEntry = {
            ...demo,
            manifest: {
                ...demo.manifest,
                games: demo.manifest.games.map(g => ({
                    ...g,
                    builds: (g.builds ?? []).map(b => ({ ...b, gameCodeSha1: ['b'.repeat(40)] })),
                })),
            },
        };
        const state = { running: [buildOf(demo, 0)], installed: [] as string[], scans: 0, now: 0 };
        expect(offersFor([pinned], state).current()).toBeNull();
    });
});

import { describe, expect, it } from 'vitest';
import { leaks, routePaths } from '../tools/demo-snapshot.mjs';

describe('the demo snapshot tool', () => {
    it('DEMO-18: a recording that names this computer, its user or a user folder is refused', () => {
        expect(leaks('{"hostname":"Ats-MBP.local"}', ['ats-mbp.local'], [])).toEqual([
            'ats-mbp.local',
        ]);
        expect(leaks('the user ats ran it', ['ats'], [])).toEqual(['ats']);
        const userFolder = ['', 'Users', 'x', 'games'].join('/');
        expect(leaks(`{"p":"${userFolder}"}`, [], [])).toEqual(['a user folder path']);
        expect(leaks('{"p":"C:\\\\Users\\\\x"}', [], [])).toEqual(['a user folder path']);
        expect(leaks('"/tmp/gs-1/a"', [], ['/tmp/gs-1'])).toEqual(['/tmp/gs-1']);
    });

    it('DEMO-18: a short user name inside another word is not a leak', () => {
        expect(leaks('3 stats, 4 plats', ['ats'], [])).toEqual([]);
    });

    it("DEMO-03: the snapshot lists the game's pack, plugins, registry and local assets", () => {
        expect(routePaths('doom', ['manifest.json', 'maps/a.svg'])).toEqual([
            '/api/packs/doom',
            '/api/plugins',
            '/api/maps-built/doom',
            '/registry/games/doom/manifest.json',
            '/registry/games/doom/hints.json',
            '/local-assets/doom/manifest.json',
            '/local-assets/doom/maps/a.svg',
        ]);
    });
});

import { describe, expect, it } from 'vitest';
import { SPOILERS_KEY, gameToAskAbout, SpoilerPrefsSchema } from '../spoilers/spoiler-prefs.js';
import { seedDemoSpoilers } from './demoSpoilers.js';

function store(initial?: string) {
    const data = new Map<string, string>();
    if (initial !== undefined) data.set(SPOILERS_KEY, initial);
    return {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
    };
}
const read = (s: ReturnType<typeof store>) =>
    SpoilerPrefsSchema.parse(JSON.parse(s.getItem(SPOILERS_KEY) ?? 'null'));

describe('the demo answers the first-open spoiler question', () => {
    it('DEMO-27: a fresh device has the demo game answered, at everything', () => {
        const s = store();
        seedDemoSpoilers(s, 'doom');
        const prefs = read(s);
        expect(gameToAskAbout(prefs, 'doom', true)).toBeNull();
        expect(prefs.games.doom?.level).toBe('all');
        expect(prefs.startLevel).toBe('all');
    });

    it("DEMO-27: a visitor's own choice for the game is kept", () => {
        const own = JSON.stringify({
            startLevel: 'found',
            games: { doom: { level: 'found', reveals: ['x'] } },
        });
        const s = store(own);
        seedDemoSpoilers(s, 'doom');
        expect(s.getItem(SPOILERS_KEY)).toBe(own);
    });

    it('DEMO-27: other saved settings stay when the game is added', () => {
        const s = store(
            JSON.stringify({
                startLevel: 'found',
                games: { other: { level: 'left', reveals: [] } },
            }),
        );
        seedDemoSpoilers(s, 'doom');
        const prefs = read(s);
        expect(prefs.startLevel).toBe('found');
        expect(prefs.games.other?.level).toBe('left');
        expect(prefs.games.doom?.level).toBe('all');
    });

    it.each([['not json {'], [JSON.stringify({ level: 'all' })]])(
        'DEMO-27: a saved value that is not the settings (%s) counts as never saved',
        bad => {
            const s = store(bad);
            seedDemoSpoilers(s, 'doom');
            const prefs = read(s);
            expect(prefs.startLevel).toBe('all');
            expect(gameToAskAbout(prefs, 'doom', true)).toBeNull();
        },
    );

    it('DEMO-27: storage that refuses is not an error', () => {
        const refusing = {
            getItem: () => {
                throw new Error('denied');
            },
            setItem: () => {
                throw new Error('denied');
            },
        };
        expect(() => seedDemoSpoilers(refusing, 'doom')).not.toThrow();
    });
});

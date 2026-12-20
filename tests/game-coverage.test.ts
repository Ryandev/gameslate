import { describe, expect, it } from 'vitest';
import {
    parseArgs,
    rankGames,
    renderCoverage,
    summarisePack,
    type CoverageGame,
} from '../tools/game-coverage.mjs';

const catalogue = (over: Record<string, unknown> = {}) => ({
    missions: [],
    reference: [],
    chips: [],
    collectibles: [],
    ...over,
});
const pack = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    title: `Game ${id}`,
    catalogue: catalogue(over),
});
const game = (id: string, over: Record<string, unknown> = {}): CoverageGame => ({
    plugin: 'p',
    version: '1.0.0',
    row: summarisePack(pack(id, over)),
    readme: null,
});
const section = (id: string, title: string, entries: number) => ({
    id,
    title,
    entries: Array.from({ length: entries }, (_, i) => ({ id: `e${i}`, title: `E${i}` })),
});

describe('game-coverage', () => {
    it('counts missions, steps, Ref pages, enemies and chips from a catalogue', () => {
        const row = summarisePack(
            pack('a', {
                missions: [
                    { id: 'm1', group: 'main', steps: [{ id: 's1' }, { id: 's2' }] },
                    { id: 'm2', group: 'side' },
                ],
                reference: [section('tips', 'Tips', 3), section('bestiary', 'Bestiary', 5)],
                chips: [{ label: 'One' }],
            }),
        );
        expect(row).toMatchObject({
            main: 1,
            side: 1,
            steps: 2,
            refSections: 1,
            refEntries: 3,
            enemyEntries: 5,
            chips: 1,
            gaps: [],
        });
        expect(row.enemySections).toEqual([{ title: 'Bestiary', entries: 5 }]);
    });

    it('names each empty area as a gap, and counts a local enemies page as present', () => {
        expect(summarisePack(pack('a')).gaps).toEqual([
            'no missions',
            'no enemies in Ref',
            'no other Ref pages',
            'no chat chips',
        ]);
        const local = summarisePack(
            pack('b', { actorNotes: { file: 'f.json', reference: { id: 'e', title: 'Enemies' } } }),
        );
        expect(local.gaps).not.toContain('no enemies in Ref');
    });

    it('ranks the named games first, then the most gaps, then the least content', () => {
        const full = game('full', {
            missions: [{ id: 'm', group: 'main' }],
            reference: [section('a', 'A', 1), section('e', 'Enemies', 1)],
            chips: [{ label: 'c' }],
        });
        const empty = game('empty');
        const thin = game('thin', { chips: [{ label: 'c' }] });
        const ids = (first: string[]) => rankGames([full, thin, empty], first).map(g => g.row.id);
        expect(ids([])).toEqual(['empty', 'thin', 'full']);
        expect(ids(['full', 'thin'])).toEqual(['full', 'thin', 'empty']);
    });

    it('matches an enemies page by its id, not by its title', () => {
        const row = summarisePack(
            pack('a', {
                reference: [
                    section('boss-rewards-x', 'Prizes', 2),
                    section('items', 'Boss loot', 4),
                ],
            }),
        );
        expect(row.enemyEntries).toBe(2);
        expect(row.refEntries).toBe(4);
    });

    it('renders every game in the table and its README limits, and says how it was made', () => {
        const games = [
            { ...game('a'), readme: { path: 'x/README.md', url: 'https://example.test/r' } },
            game('b', { chips: [{ label: 'Where next?' }] }),
        ];
        const text = renderCoverage(games, { first: ['b'], generated: 'p 1.0.0' });
        expect(text).toContain('--first b');
        expect(text.indexOf('(`b`)')).toBeLessThan(text.indexOf('(`a`)'));
        expect(text).not.toContain('Where next?');
        expect(text).toContain('[x/README.md](https://example.test/r)');
        expect(text).toContain('not found where the tool looks');
    });

    it('parses --first and refuses anything else', () => {
        expect(parseArgs(['--first', 'a,b'])).toEqual({
            first: ['a', 'b'],
        });
        expect(() => parseArgs(['--first'])).toThrow(/needs game ids/);
        expect(() => parseArgs(['--check'])).toThrow(/unknown argument/);
    });
});

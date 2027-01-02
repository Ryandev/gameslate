import { describe, expect, it } from 'vitest';
import { GameSupportSchema, renderSupportTable } from './game-support.js';
import {
    fileFromSupport,
    parseSupportFile,
    supportFromFile,
    type SupportFile,
} from './support-file.js';
import {
    GAME_SUPPORT_END,
    GAME_SUPPORT_START,
    insertGameSupportBlock,
    renderGameSupportBlock,
    spliceGameSupportBlock,
    stripSupportFrontmatter,
} from './support-render.js';
import type { FeatureValue } from './support-features.js';
import { LEGACY_FLAGS, partialFeatureIds } from './support-legacy.js';
import { supportEntryText, supportGroups } from './support-stars.js';
import { parseSupportYaml } from './yaml.js';
import { SAMPLE_BODY, SAMPLE_README, SAMPLE_YAML } from './testing/sample-game.js';

const legacy = GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML));
const base = (): SupportFile => fileFromSupport(legacy);
const full = (): SupportFile =>
    parseSupportFile(
        JSON.stringify({
            ...base(),
            displayName: 'Sample Port',
            links: [{ label: 'The port', url: 'https://example.org/port' }],
            tested: [
                {
                    version: '1.2.0',
                    system: 'linux',
                    runsIn: 'RetroArch',
                    how: 'live_played',
                    testedBy: 'human',
                },
            ],
        }),
    );

describe("a game's README block, generated from its record", () => {
    it('SUPPORT-08: holds the support table row the top README gets, under the name to show', () => {
        const file = full();
        const block = renderGameSupportBlock(file);
        const row = renderSupportTable([
            {
                support: { ...supportFromFile(file), title: 'Sample Port' },
                readmeRelPath: 'README.md',
            },
        ]);
        expect(block.startsWith(GAME_SUPPORT_START)).toBe(true);
        expect(block.endsWith(GAME_SUPPORT_END)).toBe(true);
        expect(block).toContain(row);
        expect(block).toContain('[Sample Port](README.md)');
    });

    it('SUPPORT-08: lists what was tested and the links, and leaves their headings out when there are none', () => {
        const block = renderGameSupportBlock(full());
        expect(block).toContain('| 1.2.0 | Linux | RetroArch | live_played | human |');
        expect(block).toContain('- [The port](https://example.org/port)');
        const bare = renderGameSupportBlock(base());
        expect(bare).not.toContain('Tested');
        expect(bare).not.toContain('Links');
    });

    it('SUPPORT-08: names an AI tester as AI, a person as human, and Windows as Windows', () => {
        const file = parseSupportFile(
            JSON.stringify({
                ...base(),
                tested: [
                    {
                        version: '1',
                        system: 'windows',
                        runsIn: 'RPCS3',
                        how: 'tas_verified',
                        testedBy: 'AI',
                    },
                ],
            }),
        );
        expect(renderGameSupportBlock(file)).toContain(
            '| 1 | Windows | RPCS3 | tas_verified | AI |',
        );
    });

    it('SUPPORT-08: splices between its markers and, spliced twice, changes nothing', () => {
        const doc = `# Sample\n\n${GAME_SUPPORT_START}\nold\n${GAME_SUPPORT_END}\n\n## Map\n`;
        const once = spliceGameSupportBlock(doc, full());
        expect(once).toContain('Sample Port');
        expect(once).not.toContain('\nold\n');
        expect(once.endsWith('\n\n## Map\n')).toBe(true);
        expect(spliceGameSupportBlock(once, full())).toBe(once);
    });

    it('SUPPORT-08: refuses a README with no markers, naming them', () => {
        expect(() => spliceGameSupportBlock('# Sample\n', full())).toThrow(
            /missing <!-- mabel:game-support:start --> \.\.\. <!-- mabel:game-support:end --> markers/,
        );
    });

    it('SUPPORT-08: puts a new block under the README title, once', () => {
        const once = insertGameSupportBlock('# Sample\n\n## Map\n\nText.\n', full());
        expect(once.indexOf('# Sample')).toBeLessThan(once.indexOf(GAME_SUPPORT_START));
        expect(once.indexOf(GAME_SUPPORT_END)).toBeLessThan(once.indexOf('## Map'));
        expect(insertGameSupportBlock(once, full())).toBe(once);
    });
});

describe('the YAML at the top of a README', () => {
    it('SUPPORT-09: comes off, leaving the sections and nothing before the title', () => {
        const stripped = stripSupportFrontmatter(SAMPLE_README);
        expect(stripped).toBe(SAMPLE_BODY);
        expect(stripSupportFrontmatter(stripped)).toBe(stripped);
    });
});

describe('SUPPORT-26: a partial whose note is still to be filled in', () => {
    it('SUPPORT-26: the block says the note is to be filled in, never "partial, " with nothing after', () => {
        const file = fileFromSupport(
            GameSupportSchema.parse(
                parseSupportYaml(SAMPLE_YAML.replace('items: full', 'items: partial')),
            ),
        );
        expect(file.features['items.carried']).toEqual({ state: 'partial', note: '' });
        const block = renderGameSupportBlock(file);
        expect(block).not.toMatch(/partial, ?(\||$)/m);
        const entry = supportGroups(file)
            .flatMap(g => g.entries)
            .find(e => e.id === 'items.carried');
        expect(entry && supportEntryText(entry)).toBe('Items carried: partial, to be filled in');
    });
});

/* SUPPORT-67: every feature id whose mark a table cell prints as a word, the column it is in, and
 * the text the row holds when the mark is partial. Where a word is built from two marks, the
 * others are yes beside it. */
const PARTIAL_WORDS: ReadonlyArray<{ id: string; column: number; partial: string[] }> = [
    { id: 'map.rotate', column: 4, partial: ['2D rotate (partial)'] },
    { id: 'map.tilt3d', column: 4, partial: ['3D tilt (partial)'] },
    { id: 'map.playerPosition', column: 5, partial: ['player (heading+room) (partial)'] },
    { id: 'map.playerHeading', column: 5, partial: ['heading (partial)'] },
    { id: 'map.floors', column: 5, partial: ['room (partial)'] },
    { id: 'map.exits', column: 6, partial: ['exits (partial)'] },
    { id: 'map.items', column: 6, partial: ['items (partial)'] },
    { id: 'missions.showOnMap', column: 6, partial: ['objectives (partial)'] },
    { id: 'map.pointsOfInterest', column: 6, partial: ['POIs (partial)'] },
    { id: 'map.clearsFound', column: 6, partial: ['auto-hide (partial)'] },
    { id: 'map.routes', column: 6, partial: ['wayfind (partial)'] },
    { id: 'map.routes', column: 8, partial: ['wayfind UI (partial)'] },
    { id: 'items.equipment', column: 7, partial: ['gear (partial)'] },
    { id: 'items.counts', column: 7, partial: ['counters (partial)'] },
    { id: 'missions.main', column: 7, partial: ['main (partial)'] },
    { id: 'missions.side', column: 7, partial: ['side (partial)'] },
    { id: 'missions.collectibles', column: 7, partial: ['collectibles (partial)'] },
    { id: 'missions.timeline', column: 8, partial: ['timeline (partial)'] },
    { id: 'chat.suggestions', column: 8, partial: ['chips (partial)'] },
    { id: 'chat.hints', column: 8, partial: ['hints (partial)'] },
];

/* marks no cell prints as a word: the app gives them (never partial: the schema says so), or a cell
 * has its own word for them (items are `items (partial)` from the inventory's own count) */
const NOT_A_CELL_WORD = ['chat.knowsYourGame', 'items.carried', 'map.notes'];

describe('SUPPORT-67: a half reads as a half in every cell that prints a word from a mark', () => {
    const recordWith = (marked: string | undefined, state: 'yes' | 'partial'): SupportFile => {
        const file = base();
        /* counters are named only where there is no item grid */
        const stateOf = (id: string): FeatureValue => {
            if (id === 'items.carried') return 'no';
            return id === marked ? state : 'yes';
        };
        const features = Object.fromEntries(
            LEGACY_FLAGS.map(row => [
                row.id,
                { state: stateOf(row.id), note: 'A note', seen: 'a test' },
            ]),
        );
        return parseSupportFile(
            JSON.stringify({ ...file, features: { ...file.features, ...features } }),
        );
    };
    const rowOf = (file: SupportFile): string[] =>
        renderSupportTable([
            {
                support: supportFromFile(file),
                readmeRelPath: 'README.md',
                partialIds: partialFeatureIds(file),
            },
        ])
            .split('\n')[2]
            ?.split('|')
            .map(cell => cell.trim()) ?? [];

    it('SUPPORT-67: the table names every id the legacy list has, or says why it is left out', () => {
        const named = new Set([...PARTIAL_WORDS.map(word => word.id), ...NOT_A_CELL_WORD]);
        expect(LEGACY_FLAGS.map(row => row.id).filter(id => !named.has(id))).toEqual([]);
    });

    it.each(PARTIAL_WORDS)(
        'SUPPORT-67: $id partial reads (partial), yes reads the bare word',
        word => {
            const half = rowOf(recordWith(word.id, 'partial'));
            const cell = half[word.column] ?? '';
            for (const text of word.partial) expect(cell, text).toContain(text);
            /* nothing else in the row says partial: one mark, its words in this cell and the other */
            const words = PARTIAL_WORDS.filter(other => other.id === word.id).length;
            expect(half.join('|').split('(partial)').length - 1).toBe(words);
            const whole = rowOf(recordWith(word.id, 'yes'));
            expect(whole.join('|')).not.toContain('(partial)');
            expect(whole[word.column] ?? '').toContain(
                word.partial[0]?.replace(' (partial)', '') ?? '',
            );
        },
    );

    it('SUPPORT-67: a game block and the top README say the same', () => {
        const file = recordWith('map.routes', 'partial');
        expect(renderGameSupportBlock(file)).toContain('wayfind (partial)');
        expect(renderGameSupportBlock(file)).toContain('wayfind UI (partial)');
        expect(renderGameSupportBlock(recordWith('map.routes', 'yes'))).not.toContain('(partial)');
    });
});

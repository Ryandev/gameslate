import { describe, expect, it } from 'vitest';
import { renderSupportTable } from './game-support.js';
import { GameSupportSchema } from './game-support-schema.js';
import { supportFromFile } from './support-file.js';
import { fileFromSupport, parseSupportFile, type SupportFile } from './support-file-schema.js';
import {
    GAME_SUPPORT_END,
    GAME_SUPPORT_START,
    insertGameSupportBlock,
    renderGameSupportBlock,
    spliceGameSupportBlock,
    stripSupportFrontmatter,
} from './support-render.js';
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

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GameSupportSchema } from './game-support-schema.js';
import { fileFromSupport, parseSupportFile, type SupportFile } from './support-file-schema.js';
import {
    GAME_SUPPORT_END,
    insertGameSupportBlock,
    renderGameSupportBlock,
    spliceGameSupportBlock,
    splitSupportFrontmatter,
} from './support-render.js';
import { supportStarsText } from './support-stars.js';
import {
    markdownText,
    NAME_MAX_CHARS,
    playerTextProblem,
    SPEC_PREFIXES,
    REASON_MAX_CHARS,
} from './support-text.js';
import { SAMPLE_YAML } from './testing/sample-game.js';
import { parseSupportYaml } from './yaml.js';

/* SUPPORT-17 to SUPPORT-20: what a record's free text may hold, and how it is written into the
 * README's block. */

const sample = (): SupportFile =>
    fileFromSupport(GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML)));
const text = (file: unknown): string => JSON.stringify(file);
const withLink = (url: string, label = 'Official page') =>
    text({ ...sample(), links: [{ label, url }] });
const NASTY = ['a|b', 'a`b', 'a\\|b', 'a\nb', 'a\\', 'a[b](c)', 'a<b>', '# head'];

/* a record whose reason, so a feature and text field carry `nasty` */
const withText = (nasty: string): SupportFile => {
    const base = sample();
    return parseSupportFile(
        text({
            ...base,
            displayName: nasty,
            links: [{ label: nasty, url: 'https://example.org/page' }],
            tested: [
                {
                    version: nasty,
                    system: 'linux',
                    runsIn: nasty,
                    how: 'live_played',
                    testedBy: 'human',
                },
            ],
            features: { ...base.features, 'map.rotate': { state: 'na' } },
            notInGameReasons: { 'map.rotate': nasty.length < 2 ? 'a b' : `a b ${nasty}` },
        }),
    );
};

describe('SUPPORT-17: one escape for text in a Markdown cell or line', () => {
    it('collapses white space and line breaks and escapes backslash first, then | [ ] < > and `', () => {
        expect(markdownText('a|b')).toBe('a\\|b');
        expect(markdownText('a\\|b')).toBe('a\\\\\\|b');
        expect(markdownText('a\n# H\t b')).toBe('a # H b');
        expect(markdownText('`x` [l](u) <b>')).toBe('\\`x\\` \\[l\\](u) \\<b\\>');
        expect(markdownText('trailing\\')).toBe('trailing\\\\');
    });

    it('writes every kind of nasty text on one line, with no cell or link or tag it did not make', () => {
        for (const nasty of NASTY) {
            const block = renderGameSupportBlock(withText(nasty));
            const lines = block.split('\n');
            /* the table rows keep their column count: every unescaped | is a cell edge */
            for (const row of lines.filter(l => l.startsWith('| ') && l.includes('Linux'))) {
                expect(row.replace(/\\\\/g, '').replace(/\\\|/g, '').split('|').length, nasty).toBe(
                    7,
                );
            }
            /* no line of the block starts a heading the text made */
            expect(
                lines.filter(l => l.startsWith('#')),
                nasty,
            ).toEqual([]);
            expect(block.split(GAME_SUPPORT_END).length, nasty).toBe(2);
        }
    });

    it('SUPPORT-17: the reason in "Not in this game" cannot start a heading or end the block', () => {
        const block = renderGameSupportBlock(withText('first\n# Heading\nthen <!-- x -->'));
        const line = block.split('\n').find(l => l.startsWith('Not in this game'));
        expect(line).toContain('first # Heading then \\<!-- x --\\>');
        expect(block.split('\n').filter(l => l.startsWith('# '))).toEqual([]);
    });

    it('SUPPORT-17: the game title in the table is escaped too', () => {
        const base = sample();
        const file = parseSupportFile(text({ ...base, displayName: 'Evil](https://x.org) |' }));
        const row = renderGameSupportBlock(file)
            .split('\n')
            .find(l => l.includes('README.md'));
        expect(row).toContain('[Evil\\](https://x.org) \\|](README.md)');
    });
});

describe('SUPPORT-18: the block markers are refused in any text field', () => {
    it('refuses the end marker in a reason, title, version, runsIn, label and name', () => {
        const base = sample();
        const marker = `x ${GAME_SUPPORT_END}`;
        const bad = (patch: object) => () => parseSupportFile(text({ ...base, ...patch }));
        expect(bad({ title: marker })).toThrow(/title/);
        expect(bad({ displayName: marker })).toThrow(/displayName/);
        expect(bad({ links: [{ label: marker, url: 'https://example.org/p' }] })).toThrow(/label/);
        const row = { system: 'linux', how: 'live_played', testedBy: 'human' };
        expect(bad({ tested: [{ ...row, version: marker, runsIn: 'RetroArch' }] })).toThrow(
            /version/,
        );
        expect(bad({ tested: [{ ...row, version: '1', runsIn: marker }] })).toThrow(/runsIn/);
        const na = { ...base.features, 'map.rotate': { state: 'na' } };
        expect(bad({ features: na, notInGameReasons: { 'map.rotate': marker } })).toThrow(
            /notInGameReasons/,
        );
    });
});

describe('SUPPORT-19: every text field has a length cap', () => {
    it('refuses a name, label, version, runsIn or vitals entry over its cap and a reason over its own', () => {
        const base = sample();
        const long = 'x'.repeat(NAME_MAX_CHARS + 1);
        const bad = (patch: object) => () => parseSupportFile(text({ ...base, ...patch }));
        expect(bad({ title: long })).toThrow(/title/);
        expect(bad({ displayName: long })).toThrow(/displayName/);
        expect(bad({ links: [{ label: long, url: 'https://example.org/p' }] })).toThrow(/label/);
        const row = { system: 'linux', how: 'live_played', testedBy: 'human' };
        expect(bad({ tested: [{ ...row, version: long, runsIn: 'x' }] })).toThrow(/version/);
        expect(bad({ tested: [{ ...row, version: 'x', runsIn: long }] })).toThrow(/runsIn/);
        expect(bad({ vitals: [long] })).toThrow(/vitals/);
        const na = { ...base.features, 'map.rotate': { state: 'na' } };
        const reason = (n: number) => ({
            features: na,
            notInGameReasons: { 'map.rotate': `a b ${'x'.repeat(n - 4)}` },
        });
        expect(parseSupportFile(text({ ...base, ...reason(REASON_MAX_CHARS) })).gameId).toBe(
            base.gameId,
        );
        expect(bad(reason(REASON_MAX_CHARS + 1))).toThrow(/notInGameReasons/);
        expect(
            parseSupportFile(text({ ...base, title: 'x'.repeat(NAME_MAX_CHARS) })).title,
        ).toHaveLength(NAME_MAX_CHARS);
    });
});

describe('SUPPORT-20: a link is written from its parsed address and nothing can break out of it', () => {
    it('refuses a space, line break, bracket, quote or backslash in the raw address', () => {
        for (const url of [
            'https://example.org/a\n# Heading',
            'https://example.org/a\tb',
            'https://example.org/a b',
            'https://example.org/a)b',
            'https://example.org/a(b',
            'https://example.org/a<b',
            'https://example.org/a>b',
            'https://example.org/a"b',
            "https://example.org/a'b",
            'https://example.org/a`b',
            'https://example.org/a\\b',
        ]) {
            expect(() => parseSupportFile(withLink(url)), url).toThrow(/links\.0\.url/);
        }
    });

    it('writes the label escaped and the address as the URL class prints it', () => {
        const file = parseSupportFile(withLink('https://Example.org', 'A ] [x](y) <b>'));
        const line = renderGameSupportBlock(file)
            .split('\n')
            .find(l => l.startsWith('- ['));
        expect(line).toBe('- [A \\] \\[x\\](y) \\<b\\>](https://example.org/)');
    });

    it('refuses a game file by a hidden extension: %2E, a trailing slash, ;params, a double escape', () => {
        for (const url of [
            'https://x.org/game%2Ezip',
            'https://x.org/a.zip/',
            'https://x.org/a.zip;v=1',
            'https://x.org/a.zip//',
            'https://x.org/game%252Ezip',
            'https://x.org/dir;x=1/a.ISO',
        ]) {
            expect(() => parseSupportFile(withLink(url)), url).toThrow(/links\.0\.url/);
        }
        expect(() => parseSupportFile(withLink('https://x.org/a%zzb'))).toThrow(/bad escape/);
        expect(parseSupportFile(withLink('https://x.org/zip/page%20two')).links).toHaveLength(1);
    });

    it('refuses a machine or an address: a trailing dot, .local, .internal, .localhost, no dot', () => {
        for (const url of [
            'https://localhost./a',
            'https://example.org./a',
            'https://printer.local/a',
            'https://wiki.internal/a',
            'https://app.localhost/a',
            'https://intranet/a',
            'https://127.0.0.1/a',
        ]) {
            expect(() => parseSupportFile(withLink(url)), url).toThrow(/links\.0\.url/);
        }
    });
});

describe('SUPPORT-13: the popup says what holds the stars at 4.5', () => {
    it('says "needs a playthrough for 5" only where that is what holds it at 4.5', () => {
        const plain = {
            stars: 4.5,
            percent: 97,
            missing: [],
            notInGame: [],
            needsPlaythrough: true,
        };
        expect(supportStarsText(plain)).toBe('4.5 stars: 97% (needs a playthrough for 5)');
        expect(supportStarsText({ ...plain, needsPlaythrough: false })).toBe('4.5 stars: 97%');
    });
});

describe('SUPPORT-08: the block is found by its own markers', () => {
    it('splices into a README once even when text mentions a marker-like string', () => {
        const file = sample();
        const once = insertGameSupportBlock('# T\n\nbody\n', file);
        expect(spliceGameSupportBlock(once, file)).toBe(once);
    });

    it('splits the frontmatter of an empty YAML and of a README that ends on the closing ---', () => {
        expect(splitSupportFrontmatter('---\n---\n# Title\n')).toEqual({
            yaml: '',
            body: '# Title\n',
        });
        expect(splitSupportFrontmatter('---\ngameId: x\n---')).toEqual({
            yaml: 'gameId: x',
            body: '',
        });
        expect(splitSupportFrontmatter('---\ngameId: x\n---\n\nbody\n---\nmore')).toEqual({
            yaml: 'gameId: x',
            body: 'body\n---\nmore',
        });
        expect(splitSupportFrontmatter('# no yaml\n')).toEqual({
            yaml: undefined,
            body: '# no yaml\n',
        });
    });
});

describe("SUPPORT-21: the record's game id is a folder name", () => {
    it('refuses a path, a parent or a hidden name as the id', () => {
        for (const gameId of ['../x', 'a/b', 'a\\b', '..', '.git']) {
            expect(() => parseSupportFile(text({ ...sample(), gameId })), gameId).toThrow(/gameId/);
        }
        expect(parseSupportFile(text({ ...sample(), gameId: 'ship-2.0' })).gameId).toBe('ship-2.0');
    });
});

describe('SUPPORT-27: a note, a `seen` and a reason are for players', () => {
    const BAD = [
        'see support-file.test.ts',
        'checked in map.json',
        'SUPPORT-24 says so',
        'shown in the headless run',
        'a fixture of the level',
        'the fixtures differ',
        'passes in Vitest',
        'checked in support.json',
        'see README.md',
        'made by build-plugin.mjs',
        'MAP-103 covers it',
        'run with ui:demo',
        'listed in spec-trace',
    ];
    const GOOD = [
        'Only the first floor shows',
        'looked at on Linux, in the game itself',
        'the board is flat',
        'Doom 64 and Doom II differ',
        'TimeSplitters-2 only',
        'DK64-2 and PS-2 differ',
        'GBA-3 and MK-8 and U2-1',
        'Mega Man X-2',
        'the Next.js and Three.js pages',
        'item 1.json, e.g.json and level 1.md',
        'works on level 1.5 and e.g. it',
        'a test harness is English',
    ];

    const recordWith = (field: 'note' | 'seen' | 'reason', words: string): string => {
        const base = sample();
        const features: Record<string, unknown> = { ...base.features };
        const extra: Record<string, unknown> = {};
        if (field === 'note') features['map.rotate'] = { state: 'partial', note: words };
        if (field === 'seen') features['map.rotate'] = { state: 'yes', seen: words };
        if (field === 'reason') {
            features['map.rotate'] = { state: 'na' };
            extra.notInGameReasons = { 'map.rotate': words };
        }
        return text({ ...base, ...extra, features });
    };

    it.each(['note', 'seen', 'reason'] as const)(
        'SUPPORT-27: refuses what players should not read in a %s',
        field => {
            for (const words of BAD)
                expect(() => parseSupportFile(recordWith(field, words)), words).toThrow(
                    /read by players/,
                );
        },
    );

    it.each(['note', 'seen', 'reason'] as const)(
        'SUPPORT-27: accepts plain words in a %s',
        field => {
            for (const words of GOOD)
                expect(() => parseSupportFile(recordWith(field, words)), words).not.toThrow();
        },
    );

    it('SUPPORT-27: says which of the three it found', () => {
        expect(playerTextProblem('see map.ts')).toMatch(/file/);
        expect(playerTextProblem('see MAP-12')).toMatch(/spec id/);
        expect(playerTextProblem('headless')).toMatch(/working word/);
        expect(playerTextProblem('fine')).toBeUndefined();
    });
});

describe('SUPPORT-27: the spec prefixes the check knows are the specs’ own', () => {
    it('SUPPORT-27: every criterion id prefix in docs/specs is in SPEC_PREFIXES, and none is made up', () => {
        const dir = path.resolve(import.meta.dirname, '../../../../docs/specs');
        const found = new Set<string>();
        for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.md')))
            for (const m of fs
                .readFileSync(path.join(dir, file), 'utf8')
                .matchAll(/^- \*\*([A-Z][A-Z0-9]*)-\d+\*\*/gm))
                found.add(m[1] ?? '');
        expect([...SPEC_PREFIXES].sort()).toEqual([...found].sort());
    });
});

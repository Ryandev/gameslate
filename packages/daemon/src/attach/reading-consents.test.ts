import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    CONSENTS_DAMAGED,
    CONSENTS_FULL,
    CONSENTS_UNWRITABLE,
    MAX_CONSENTS,
    ReadingConsents,
    type ConsentEntry,
} from './reading-consents.js';

let dir = '';
let lines: string[] = [];
const file = () => path.join(dir, 'reading-consents.json');
const consents = () => new ReadingConsents(dir, line => lines.push(line));
const allow = (over: Partial<ConsentEntry> = {}): ConsentEntry => ({
    pluginId: 'p',
    gameId: 'g',
    builds: ['b1'],
    listed: ['b1'],
    answer: 'allow',
    ...over,
});
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-consents-'));
    lines = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('ReadingConsents', () => {
    it('SETTINGS-118: an absent file means nothing was answered', () => {
        expect(consents().now()).toEqual({ kind: 'ok', entries: [] });
    });

    it('SETTINGS-108: an answer is kept after a restart, by the ids alone', () => {
        expect(consents().record(allow(), false)).toBeNull();
        const again = new ReadingConsents(dir, () => {}).now();
        expect(again).toEqual({ kind: 'ok', entries: [allow()] });
        /* no name, path, process id or plugin text: only these keys are on disk */
        const disk = z.object({ entries: z.array(z.record(z.unknown())) });
        const [entry] = disk.parse(JSON.parse(fs.readFileSync(file(), 'utf8'))).entries;
        expect(Object.keys(entry ?? {}).sort()).toEqual([
            'answer',
            'builds',
            'gameId',
            'listed',
            'pluginId',
        ]);
        expect(fs.readdirSync(dir)).toEqual(['reading-consents.json']);
    });

    it.each([
        ['not JSON', '{nope'],
        ['empty', ''],
        ['truncated', '{"entries":[{"pluginId":"p"'],
        ['the wrong shape', '{"entries":"p"}'],
        [
            'a name smuggled into an entry',
            JSON.stringify({ entries: [{ ...allow(), name: 'Zelda' }] }),
        ],
        [
            'a build that is no build id',
            JSON.stringify({ entries: [{ ...allow(), builds: ['a b‮'] }] }),
        ],
    ])('SETTINGS-118: a file that is %s allows nothing, and is never overwritten', (_n, text) => {
        fs.writeFileSync(file(), text);
        const c = consents();
        const now = c.now();
        expect(now).toMatchObject({ kind: 'problem', reason: CONSENTS_DAMAGED, entries: [] });
        expect(CONSENTS_DAMAGED).toContain('reading-consents.json');
        /* an answer given now holds for this session, in memory only */
        expect(c.record(allow(), false)).toBeNull();
        expect(c.now()).toMatchObject({ kind: 'problem', entries: [allow()] });
        expect(fs.readFileSync(file(), 'utf8')).toBe(text);
        /* the log names the file and the parser's words, said once, never the contents */
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain(file());
        expect(lines[0]).not.toContain('Zelda');
    });

    it.each([
        ['text that is not JSON', 'SECRET-TOKEN {nope', ': SyntaxError)'],
        [
            'JSON cut off in the middle of a value',
            '{"entries":[{"pluginId":"SECRET-TOKEN',
            ': SyntaxError at position 37)',
        ],
        [
            'a value of the wrong kind',
            '{"entries":[{"pluginId":"SECRET-TOKEN","gameId":5}]}',
            ': invalid_type at entries.0.gameId)',
        ],
        [
            'a key it does not know',
            '{"entries":[],"SECRET-TOKEN":1}',
            ': unrecognized_keys at the top)',
        ],
    ])(
        "SETTINGS-118: the log carries the parser's name and position for %s, never the file's contents",
        (_n, text, where) => {
            fs.writeFileSync(file(), text);
            consents().now();
            expect(lines).toHaveLength(1);
            expect(lines[0]).toContain(`${file()}${where}`);
            expect(lines[0]).not.toContain('SECRET');
        },
    );

    it('SETTINGS-118: an Allow in a file that later turns damaged is not honoured', () => {
        consents().record(allow(), false);
        fs.writeFileSync(file(), '{');
        expect(consents().now()).toMatchObject({ kind: 'problem', entries: [] });
    });

    it('SETTINGS-118: a file that is a folder allows nothing', () => {
        fs.mkdirSync(file());
        expect(consents().now().kind).toBe('problem');
    });

    it('SETTINGS-118: at most 500 entries; the next is refused, forgetting is always allowed', () => {
        const c = consents();
        for (let i = 0; i < MAX_CONSENTS; i++)
            expect(c.record(allow({ gameId: `g${i}` }), false)).toBeNull();
        expect(c.record(allow({ gameId: 'one-more' }), false)).toBe(CONSENTS_FULL);
        expect(c.now().entries).toHaveLength(MAX_CONSENTS);
        expect(c.forget('p', 'g0')).toBeNull();
        expect(c.record(allow({ gameId: 'one-more' }), false)).toBeNull();
    });

    it('SETTINGS-118: an answer that is no id of ours is refused, not written', () => {
        expect(consents().record(allow({ builds: ['has space'] }), false)).toMatch(/not one/);
        expect(fs.existsSync(file())).toBe(false);
    });

    it('SETTINGS-112: an update answer replaces every earlier one of the plugin for the game', () => {
        const c = consents();
        c.record(allow({ builds: ['b1'] }), false);
        c.record(allow({ builds: ['b2'], listed: ['b1', 'b2'] }), false);
        c.record(allow({ gameId: 'other' }), false);
        c.record(allow({ builds: ['b1', 'b2', 'b3'], listed: ['b1', 'b2', 'b3'] }), true);
        expect(c.now().entries.map(e => [e.gameId, e.builds])).toEqual([
            ['other', ['b1']],
            ['g', ['b1', 'b2', 'b3']],
        ]);
    });

    it('SETTINGS-108: Never and Allow of one build replace each other, others stay', () => {
        const c = consents();
        c.record(allow({ builds: ['b1'], answer: 'never' }), false);
        c.record(allow({ builds: ['b2'] }), false);
        c.record(allow({ builds: ['b1'] }), false);
        expect(c.now().entries.map(e => [e.builds, e.answer])).toEqual([
            [['b2'], 'allow'],
            [['b1'], 'allow'],
        ]);
    });

    it('SETTINGS-118: an answer that could not be saved says so', () => {
        fs.chmodSync(dir, 0o500);
        const result = consents().record(allow(), false);
        fs.chmodSync(dir, 0o700);
        expect(result).toBe(CONSENTS_UNWRITABLE);
        expect(lines.some(l => l.includes(CONSENTS_UNWRITABLE))).toBe(true);
    });

    it('SETTINGS-125: every Allow of the plugin goes, for every game, and a plugin whose id only begins with it keeps its own', () => {
        const c = consents();
        for (const [pluginId, gameId] of [
            ['demo', 'g1'],
            ['demo-2', 'g1'],
            ['demo', 'g2'],
            ['demo-2', 'g2'],
        ] as const) {
            c.record(allow({ pluginId, gameId }), false);
        }
        c.record(allow({ pluginId: 'demo', gameId: 'g3', answer: 'never' }), false);
        expect(c.forgetAllows('demo')).toBe('forgot');
        expect(c.now().entries.map(e => `${e.pluginId}:${e.gameId}:${e.answer}`)).toEqual([
            'demo-2:g1:allow',
            'demo-2:g2:allow',
            'demo:g3:never',
        ]);
        expect(c.forgetAllows('demo')).toBe('had-none');
    });

    it('SETTINGS-906: an Allow keeps only the builds named for its game, one left with none goes, another plugin, a Never and the file keys stay', () => {
        /* a file as an earlier Mabel wrote it: these keys, and no others, are read */
        const written = {
            entries: [
                {
                    pluginId: 'demo',
                    gameId: 'g',
                    builds: ['a', 'x'],
                    listed: ['a', 'x', 'c'],
                    answer: 'allow',
                },
                {
                    pluginId: 'demo',
                    gameId: 'g',
                    builds: ['c'],
                    listed: ['a', 'x', 'c'],
                    answer: 'never',
                },
                { pluginId: 'demo', gameId: 'h', builds: ['x'], listed: ['x'], answer: 'allow' },
                { pluginId: 'demo-2', gameId: 'g', builds: ['x'], listed: ['x'], answer: 'allow' },
                { pluginId: 'demo', gameId: 'g', builds: ['x'], listed: ['x'], answer: 'never' },
            ],
        };
        fs.writeFileSync(file(), JSON.stringify(written));
        const c = consents();
        expect(c.now().kind).toBe('ok');
        expect(
            c.keepBuildAllows('demo', [
                { gameId: 'g', buildId: 'a' },
                { gameId: 'g', buildId: 'c' },
            ]),
        ).toBe('forgot');
        const kept = z
            .object({ entries: z.array(z.record(z.unknown())) })
            .parse(JSON.parse(fs.readFileSync(file(), 'utf8')));
        expect(kept.entries).toEqual([
            { pluginId: 'demo', gameId: 'g', builds: ['a'], listed: ['a', 'c'], answer: 'allow' },
            written.entries[1],
            written.entries[3],
            written.entries[4],
        ]);
        for (const entry of kept.entries)
            expect(Object.keys(entry).sort()).toEqual([
                'answer',
                'builds',
                'gameId',
                'listed',
                'pluginId',
            ]);
        const same = [
            { gameId: 'g', buildId: 'a' },
            { gameId: 'g', buildId: 'c' },
        ];
        expect(c.keepBuildAllows('demo', same)).toBe('had-none');
        /* nothing kept forgets every Allow of the plugin, in every game, and no other */
        expect(c.keepBuildAllows('demo', [])).toBe('forgot');
        const now = c.now();
        expect(now.kind).toBe('ok');
        expect(now.entries.map(e => [e.pluginId, e.answer])).toEqual([
            ['demo', 'never'],
            ['demo-2', 'allow'],
            ['demo', 'never'],
        ]);
    });

    it('SETTINGS-906: while the file is damaged it throws and changes nothing', () => {
        fs.writeFileSync(file(), '{ not json');
        expect(() => consents().keepBuildAllows('demo', [{ gameId: 'g', buildId: 'x' }])).toThrow(
            CONSENTS_DAMAGED,
        );
        expect(fs.readFileSync(file(), 'utf8')).toBe('{ not json');
    });

    it('SETTINGS-906: checkWritable passes on a sound or absent file and throws on a damaged one, writing nothing', () => {
        expect(() => consents().checkWritable()).not.toThrow();
        expect(fs.existsSync(file())).toBe(false);
        fs.writeFileSync(file(), '{ not json');
        expect(() => consents().checkWritable()).toThrow(CONSENTS_DAMAGED);
        expect(fs.readFileSync(file(), 'utf8')).toBe('{ not json');
    });
});

describe('what an answer takes the place of', () => {
    const kept = (list: ReadingConsents) =>
        list
            .now()
            .entries.map(entry => `${entry.gameId}:${entry.builds.join('+')}:${entry.answer}`);

    it('SETTINGS-112, 665: an update’s Allow takes the place of an earlier Allow of other builds, and no Never', () => {
        const answers = consents();
        answers.record(allow({ builds: ['b1'] }), false);
        answers.record(allow({ builds: ['b2'], answer: 'never' }), false);
        expect(answers.record(allow({ builds: ['b3'] }), true)).toBeNull();
        expect(kept(answers)).toEqual(['g:b2:never', 'g:b3:allow']);
    });

    it('SETTINGS-108: a Never for one of the builds an Allow covered ends that Allow whole', () => {
        const answers = consents();
        answers.record(allow({ builds: ['b1', 'b2'] }), false);
        expect(answers.record(allow({ builds: ['b1'], answer: 'never' }), false)).toBeNull();
        expect(kept(answers)).toEqual(['g:b1:never']);
    });

    it('SETTINGS-118: while the file is damaged a game is forgotten for this session, the others stay', () => {
        fs.writeFileSync(file(), '{ nope');
        const answers = consents();
        answers.record(allow({ gameId: 'g' }), false);
        answers.record(allow({ gameId: 'h' }), false);
        expect(answers.forget('p', 'g')).toBeNull();
        expect(kept(answers)).toEqual(['h:b1:allow']);
        expect(fs.readFileSync(file(), 'utf8')).toBe('{ nope');
    });

    it('SETTINGS-906: a build kept for one game keeps no other game’s Allow of a build of that name', () => {
        const answers = consents();
        answers.record(allow({ gameId: 'g' }), false);
        answers.record(allow({ gameId: 'h' }), false);
        expect(answers.keepBuildAllows('p', [{ gameId: 'h', buildId: 'b1' }])).toBe('forgot');
        expect(kept(answers)).toEqual(['h:b1:allow']);
    });

    it('SETTINGS-906: a build that was only listed when it was answered is taken out too', () => {
        const answers = consents();
        answers.record(allow({ builds: ['b1'], listed: ['b1', 'b2'] }), false);
        expect(answers.keepBuildAllows('p', [{ gameId: 'g', buildId: 'b1' }])).toBe('forgot');
        expect(answers.now().entries).toEqual([allow({ builds: ['b1'], listed: ['b1'] })]);
    });
});

describe('a forgetting that can’t be done is never said to be', () => {
    afterEach(() => fs.chmodSync(dir, 0o700));

    it('SETTINGS-906: a folder or a file that can’t be written stops an install before it starts', () => {
        consents().record(allow(), false);
        fs.chmodSync(dir, 0o500);
        expect(() => consents().checkWritable()).toThrow(CONSENTS_UNWRITABLE);
        fs.chmodSync(dir, 0o700);
        fs.chmodSync(file(), 0o400);
        expect(() => consents().checkWritable()).toThrow(CONSENTS_UNWRITABLE);
        fs.chmodSync(file(), 0o600);
        expect(() => consents().checkWritable()).not.toThrow();
    });

    it.each([
        ['one game’s answers', (answers: ReadingConsents) => answers.forgetGame('g', 'all')],
        [
            'the builds an update left out',
            (answers: ReadingConsents) => answers.keepBuildAllows('p', []),
        ],
        ['a plugin’s Allows', (answers: ReadingConsents) => answers.forgetAllows('p')],
    ])('SETTINGS-125, 272, 906: %s: throws, and the Allow is still there', (_what, forget) => {
        consents().record(allow(), false);
        fs.chmodSync(dir, 0o500);
        expect(() => forget(consents())).toThrow(CONSENTS_UNWRITABLE);
        fs.chmodSync(dir, 0o700);
        expect(consents().now().entries).toEqual([allow()]);
        const text = '{ nope';
        fs.writeFileSync(file(), text);
        expect(() => forget(consents())).toThrow(CONSENTS_DAMAGED);
        expect(fs.readFileSync(file(), 'utf8')).toBe(text);
    });
});

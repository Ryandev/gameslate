import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { loadRigPlugins, newRigRoot, writeRigPlugin } from '../testing/open-rig.js';
import { loadSafely } from './loader.js';

/* A plugin that describes far too much, or wrongly a million times over, is refused with a short
 * reason, and the others load (PLUGINLOAD-30). */

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
function newRoot(): string {
    const root = newRigRoot();
    roots.push(root);
    return root;
}

/* statements that make `describe` answer `text`, a script's expression, whatever the rig says */
const describing = (text: string) =>
    `Object.defineProperty(globalThis, '__gs', { configurable: true, set(api) {
        api.describe = () => ${text};
        Object.defineProperty(globalThis, '__gs', { value: api });
    } });`;
const source = (hints: string) =>
    `'{"id":"b-bad","packs":[],"sources":[{"gameId":"b-game","stateSchemaVersion":2,' +
     '"capabilities":[],"supportedBuildIds":[],"executableHints":[' + ${hints} + ']}]}'`;
/* a pack whose pin rules are `rules`, a script's expression */
const withRules = (rules: string) =>
    `'{"id":"b-bad","sources":[],"packs":[{"id":"b-game","title":"g","world":{"unitsPerMeter":1},' +
     '"catalogue":{"items":[],"counters":[],"flagSets":[],"inventoryLayouts":[],"missions":[],' +
     '"collectibles":[],"reference":[],"chips":[],"pinRules":[' + ${rules} + ']}}]}'`;
/* every rule's condition is of no kind: each makes an issue for every kind there is */
const wrongRules = (count: number) =>
    withRules(`'{"hiddenWhen":{}},'.repeat(${count}) + '{"hiddenWhen":{}}'`);
/* one rule's condition, `depth` deep round `width` empty ones */
const deepRule = (depth: number, width: number) =>
    withRules(
        `'{"hiddenWhen":' + '{"not":'.repeat(${depth}) + '{"all":[' + '{},'.repeat(${width}) +
         '{}]}' + '}'.repeat(${depth}) + '}'`,
    );
/* room for a loaded machine; not a budget */
const ROOM_MS = 120_000;

describe('PLUGINLOAD-30: what a plugin describes', () => {
    it.each([
        ['five million wrong values', source("'0,'.repeat(5_000_000) + '0'"), /characters/],
        ['a million wrong values', source("'0,'.repeat(1_000_000) + '0'"), /values/],
        ['conditions wrong in every way', wrongRules(150_000), /too many places/],
        ['a small condition, far too deep', deepRule(1_300, 23_000), /deep/],
        [
            'a condition as deep as may be, wrong everywhere',
            deepRule(80, 60_000),
            /places|hiddenWhen/,
        ],
        ['one wrong value', source("'0'"), /executableHints\.0/],
        ['more program names than a source may have', source(`'"a",'.repeat(60) + '"a"'`), /50/],
        ['no JSON', "'{'", /JSON/],
    ])(
        'PLUGINLOAD-30: %s is a short refusal, and the others load',
        async (_what, text, reason) => {
            const root = newRoot();
            writeRigPlugin(root, { id: 'a-good', game: 'a-game' });
            writeRigPlugin(root, { id: 'b-bad', game: 'b-game', code: { top: describing(text) } });
            writeRigPlugin(root, { id: 'c-good', game: 'c-game' });
            const loaded = await loadRigPlugins(root);
            expect(loaded.plugins.map(p => p.manifest.id)).toEqual(['a-good', 'c-good']);
            expect(loaded.refused.map(r => r.name)).toEqual(['b-bad']);
            expect(loaded.refused[0]?.reason).toMatch(reason);
            expect(loaded.refused[0]?.reason.length).toBeLessThan(600);
        },
        ROOM_MS,
    );

    it('PLUGINLOAD-30: a manifest far over any real size is a short refusal too', async () => {
        const root = newRoot();
        writeRigPlugin(root, { id: 'a-good', game: 'a-game' });
        const bad = writeRigPlugin(root, { id: 'b-bad', game: 'b-game' });
        fs.writeFileSync(`${bad}/manifest.json`, `{"games":[${'0,'.repeat(3_000_000)}0]}`);
        const loaded = await loadRigPlugins(root);
        expect(loaded.plugins.map(p => p.manifest.id)).toEqual(['a-good']);
        expect(loaded.refused[0]?.reason.length).toBeLessThan(600);
    });

    it('PLUGINLOAD-30: an error that cannot even be read is a refusal', () => {
        const unreadable = new Error();
        Object.defineProperty(unreadable, 'message', {
            get: () => {
                throw new RangeError('Invalid string length');
            },
        });
        const candidate = {
            dir: '/nowhere',
            get manifest(): never {
                throw unreadable;
            },
        };
        const reason = loadSafely(null as never, candidate, {
            coreVersion: '9.9.9',
            log: () => undefined,
            gameFolders: null as never,
        });
        expect(reason).toMatch(/^failed to load/);
    });
});

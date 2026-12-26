import { describe, expect, it } from 'vitest';
import { checkMapsAgainstManifest, withMapsSince } from '../tools/release-maps.mjs';

/* RELPLUG-03 to RELPLUG-07: what a release says of its maps, checked before and after it is made. */

/* a plugin repo's manifest as written by hand: games over several lines, other keys around them */
const manifest = (over: { minSdk?: string; oneSince?: string; compact?: boolean } = {}) =>
    [
        '{',
        '    "id": "demo",',
        '    "version": "0.8.19",',
        ...(over.minSdk ? [`    "minSdk": "${over.minSdk}",`] : []),
        '    "assets": { "file": "assets.js", "sha256": "abc" },',
        '    "games": [',
        over.compact
            ? '        { "id": "one", "title": "One" },'
            : `        {\n            "id": "one",\n            "title": "One",\n            "inputs": [{ "name": "rom" }]${over.oneSince ? `,\n            "mapsSince": "${over.oneSince}"` : ''}\n        },`,
        '        { "id": "two", "title": "Two", "mapsSince": "0.8.1" }',
        '    ],',
        '    "sdkApi": 5',
        '}',
        '',
    ].join('\n');

const changedLines = (a: string, b: string) => {
    const [x, y] = [a.split('\n'), b.split('\n')];
    return y.filter(l => !x.includes(l));
};

describe('withMapsSince edits the text in place (RELPLUG-05)', () => {
    it('adds mapsSince to a game written over several lines, touching nothing else', () => {
        const before = manifest({ minSdk: '0.44.0' });
        const after = withMapsSince(before, 'one', '0.8.19', 'f');
        expect(JSON.parse(after).games[0].mapsSince).toBe('0.8.19');
        expect(changedLines(before, after)).toEqual(['            "mapsSince": "0.8.19",']);
        expect(after.replace('            "mapsSince": "0.8.19",\n', '')).toBe(before);
    });

    it('adds it to a game written on one line, and replaces one a game already has', () => {
        const compact = withMapsSince(manifest({ compact: true }), 'one', '0.8.19', 'f');
        expect(compact).toContain('{ "id": "one", "mapsSince": "0.8.19", "title": "One" },');
        const raised = withMapsSince(manifest(), 'two', '0.8.19', 'f');
        expect(changedLines(manifest(), raised)).toEqual([
            '        { "id": "two", "title": "Two", "mapsSince": "0.8.19" }',
        ]);
    });

    it('is refused for a game the manifest does not list', () => {
        expect(() => withMapsSince(manifest(), 'nine', '0.8.19', 'f')).toThrow(
            /f lists no game "nine"/,
        );
    });
});

describe('what a declaration can be checked against before any release (RELPLUG-06)', () => {
    const check = (declared: Array<[string, boolean]>, text: string) =>
        checkMapsAgainstManifest(
            declared.map(([game, changed]) => ({ id: 'demo', game, changed })),
            text,
            "demo's plugin/manifest.json",
        );

    it('passes a game the manifest lists, said "changed" with a minSdk that reads mapsSince', () => {
        expect(() => check([['one', true]], manifest({ minSdk: '0.44.0' }))).not.toThrow();
        expect(() => check([['two', false]], manifest())).not.toThrow();
    });

    it('refuses an unknown game, naming the ones there are', () => {
        expect(() => check([['nine', true]], manifest({ minSdk: '0.44.0' }))).toThrow(
            /lists no game "nine".*one, two/,
        );
    });

    it('refuses "same" for a game with no mapsSince', () => {
        expect(() => check([['one', false]], manifest())).toThrow(/one has no mapsSince/);
    });

    it.each([undefined, '0.43.0', '0.14.0'])(
        'refuses "changed" while minSdk is %s, saying to raise it first',
        minSdk => {
            expect(() => check([['one', true]], manifest(minSdk ? { minSdk } : {}))).toThrow(
                /raise minSdk to 0\.44\.0 or later first/,
            );
        },
    );
});

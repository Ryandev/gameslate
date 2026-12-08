import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addSnapshot, marked, tempSnapshotRoot } from '../testing/snapshots.js';
import {
    describeInexact,
    finishPlay,
    type InexactPlay,
    readInexact,
    recordInexact,
} from './inexact-snapshot.js';

let root = '';
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function snapshotDir(marker?: string): string {
    root = tempSnapshotRoot();
    return addSnapshot(root, 500, marker);
}

describe('marking snapshots that replay the movie inexactly', () => {
    it.each<{
        name: string;
        prior: InexactPlay | null;
        clamped: number[];
        oppositeC: number[];
        written: InexactPlay | null;
    }>([
        {
            name: 'a play with clamped frames',
            prior: null,
            clamped: [12, 7],
            oppositeC: [],
            written: { clamped: 2, oppositeC: 0, firstFrames: [7, 12] },
        },
        {
            name: 'a play with opposite C frames sent as neither',
            prior: null,
            clamped: [],
            oppositeC: [9],
            written: { clamped: 0, oppositeC: 1, firstFrames: [9] },
        },
        {
            name: 'a frame both clamped and holding opposite C buttons',
            prior: null,
            clamped: [5],
            oppositeC: [5],
            written: { clamped: 1, oppositeC: 1, firstFrames: [5] },
        },
        {
            name: 'an exact play',
            prior: null,
            clamped: [],
            oppositeC: [],
            written: null,
        },
        {
            name: 'an exact play resumed from a marked snapshot',
            prior: marked,
            clamped: [],
            oppositeC: [],
            written: marked,
        },
        {
            name: 'a lossy play resumed from a marked snapshot',
            prior: marked,
            clamped: [600, 601, 602, 603],
            oppositeC: [610],
            written: { clamped: 6, oppositeC: 2, firstFrames: [30, 31, 40, 600, 601] },
        },
    ])('$name', ({ prior, clamped, oppositeC, written }) => {
        const dir = snapshotDir();
        expect(recordInexact(dir, prior, clamped, oppositeC)).toEqual(written);
        expect(readInexact(dir)).toEqual(written);
        expect(fs.existsSync(path.join(dir, 'inexact.json'))).toBe(written !== null);
    });

    it('drops a stale marker when an exact play files over the snapshot', () => {
        const dir = snapshotDir(JSON.stringify(marked));
        recordInexact(dir, null, [], []);
        expect(fs.existsSync(path.join(dir, 'inexact.json'))).toBe(false);
    });

    it.each([
        {
            reason: 'a negative count',
            text: JSON.stringify({ ...marked, clamped: -1 }),
            error: /inexact\.json is malformed/,
        },
        {
            reason: 'a missing field',
            text: JSON.stringify({ clamped: 2, oppositeC: 1 }),
            error: /inexact\.json is malformed/,
        },
        {
            reason: 'an extra key',
            text: JSON.stringify({ ...marked, exact: false }),
            error: /inexact\.json is malformed/,
        },
        {
            reason: 'no count at all',
            text: JSON.stringify({ clamped: 0, oppositeC: 0, firstFrames: [3] }),
            error: /inexact\.json is malformed/,
        },
        {
            reason: 'more frames than a note names',
            text: JSON.stringify({ ...marked, firstFrames: [1, 2, 3, 4, 5, 6] }),
            error: /inexact\.json is malformed/,
        },
        { reason: 'text that is not JSON', text: '{clamped', error: /inexact\.json isn't JSON/ },
    ])('refuses a marker with $reason rather than reading it as exact', ({ text, error }) => {
        const dir = snapshotDir(text);
        expect(() => readInexact(dir)).toThrow(error);
    });

    it("keeps the parser's error as the cause of a marker that isn't JSON", () => {
        const dir = snapshotDir('{clamped');
        let error: unknown;
        try {
            readInexact(dir);
        } catch (e) {
            error = e;
        }
        expect(error).toBeInstanceOf(Error);
        expect(error instanceof Error ? error.cause : null).toBeInstanceOf(SyntaxError);
    });
});

describe('describing a marker', () => {
    it.each([
        {
            marker: marked,
            text: "snapshot 9 doesn't replay the movie exactly: 2 frames had the stick clamped, 1 held opposite C buttons sent as neither (first at 30, 31, 40)",
        },
        {
            marker: { clamped: 3, oppositeC: 0, firstFrames: [4] },
            text: "snapshot 9 doesn't replay the movie exactly: 3 frames had the stick clamped (first at 4)",
        },
        {
            marker: { clamped: 0, oppositeC: 1, firstFrames: [4] },
            text: "snapshot 9 doesn't replay the movie exactly: 1 held opposite C buttons sent as neither (first at 4)",
        },
    ])('names only the causes it has: $text', ({ marker, text }) => {
        expect(describeInexact(marker, 9)).toBe(text);
    });
});

describe('finishing a play', () => {
    it.each<{
        name: string;
        /** the snapshot the play starts from, and its marker; none for power-on */
        from: { frame: number; marker?: string } | null;
        stale?: string;
        clamped: number[];
        written: InexactPlay | null;
        logged: number;
    }>([
        {
            name: 'a resume from a marked snapshot carries its marker forward and logs it',
            from: { frame: 100, marker: JSON.stringify(marked) },
            clamped: [150],
            written: { clamped: 3, oppositeC: 1, firstFrames: [30, 31, 40, 150] },
            logged: 1,
        },
        {
            name: 'an exact resume from an exact snapshot leaves no marker',
            from: { frame: 100 },
            clamped: [],
            written: null,
            logged: 0,
        },
        {
            name: 'a lossy resume from an exact snapshot counts only its own frames',
            from: { frame: 100 },
            clamped: [150],
            written: { clamped: 1, oppositeC: 0, firstFrames: [150] },
            logged: 0,
        },
        {
            name: 'an exact power-on play drops a stale marker',
            from: null,
            stale: JSON.stringify(marked),
            clamped: [],
            written: null,
            logged: 0,
        },
    ])('$name', ({ from, stale, clamped, written, logged }) => {
        root = tempSnapshotRoot();
        if (from) addSnapshot(root, from.frame, from.marker);
        const dir = stale === undefined ? path.join(root, '000200') : addSnapshot(root, 200, stale);
        const lines: string[] = [];
        const play = { from: from?.frame ?? 0, to: 200, resume: from !== null };
        expect(
            finishPlay(root, play, { clamped, oppositeC: [] }, line => lines.push(line)),
        ).toEqual(written);
        expect(readInexact(dir)).toEqual(written);
        expect(lines).toHaveLength(logged);
        if (logged > 0) expect(lines[0]).toMatch(/^snapshot 100 doesn't replay the movie exactly/);
    });

    it('files the marker before the snapshot has a state', () => {
        root = tempSnapshotRoot();
        finishPlay(
            root,
            { from: 0, to: 200, resume: false },
            { clamped: [7], oppositeC: [] },
            () => {},
        );
        expect(fs.readdirSync(path.join(root, '000200'))).toEqual(['inexact.json']);
    });
});

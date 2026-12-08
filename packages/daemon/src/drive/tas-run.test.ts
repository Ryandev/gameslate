import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { MovieFrame, N64Button } from './bk2.js';
import type { InexactPlay } from './inexact-snapshot.js';
import {
    type TasRunOptions,
    nearestSnapshot,
    runTasTo,
    planTasRun,
    replayFailure,
    replayFrames,
    replayLogVerdict,
    snapshotRoot,
    waypointBefore,
} from './tas-run.js';

const idle = (): MovieFrame => ({ reset: false, pad: { x: 0, y: 0, buttons: new Set() } });
const held = (button: N64Button): MovieFrame => ({
    reset: false,
    pad: { x: 0, y: 0, buttons: new Set([button]) },
});

/** n idle frames, with these frames changed */
function movie(n: number, changes: Record<number, MovieFrame> = {}): MovieFrame[] {
    return Array.from({ length: n }, (_, i) => changes[i] ?? idle());
}

describe('planning a TAS replay', () => {
    it('plays from power-on straight to the frame', () => {
        expect(planTasRun(movie(100), 0, 60)).toEqual({ from: 0, to: 60, resume: false });
    });

    it('resumes from a snapshot, standing in for its frame with the input-less one', () => {
        const frames = movie(100, { 41: held('A') });
        const play = planTasRun(frames, 40, 60);
        expect(play).toEqual({ from: 40, to: 60, resume: true });
        expect(replayFrames(frames, play)).toHaveLength(19);
        expect(replayFrames(frames, play)[0]?.pad.buttons).toEqual(new Set(['A']));
    });

    it("refuses to resume where the movie holds input: RetroArch's first frame gets none", () => {
        expect(() => planTasRun(movie(100, { 40: held('A') }), 40, 60)).toThrow(
            /can't resume at frame 40/,
        );
        expect(() => planTasRun(movie(100), 40, 41)).toThrow(/one past the snapshot/);
    });

    it('stops before a reset rather than play past it', () => {
        const frames = movie(400, { 50: { ...idle(), reset: true } });
        expect(planTasRun(frames, 0, 50)).toEqual({ from: 0, to: 50, resume: false });
        expect(() => planTasRun(frames, 0, 51)).toThrow(/resets at frame 50/);
    });

    it('refuses frames the movie lacks, or not after the start', () => {
        expect(() => planTasRun(movie(10), 0, 11)).toThrow(/has 10 frames/);
        expect(() => planTasRun(movie(10), 5, 5)).toThrow(/isn't after/);
    });
});

describe('finding a snapshot to start from', () => {
    let root = '';
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    function snapshots(...frames: number[]): string {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'tas-snapshots-'));
        for (const f of frames) {
            const dir = path.join(root, String(f).padStart(6, '0'));
            fs.mkdirSync(dir);
            fs.writeFileSync(path.join(dir, 'core.state'), 'state');
        }
        return root;
    }

    it('takes the latest neutral one before the frame, or the frame itself', () => {
        const frames = movie(100, { 70: held('A') });
        const dir = snapshots(20, 50, 70, 90);
        expect(nearestSnapshot(dir, frames, 80)).toBe(50);
        expect(nearestSnapshot(dir, frames, 90)).toBe(90);
        expect(nearestSnapshot(dir, frames, 10)).toBe(0);
        /* one frame past a snapshot can't be reached from it */
        expect(nearestSnapshot(dir, frames, 51)).toBe(20);
    });

    it('starts from power-on without any snapshots', () => {
        expect(nearestSnapshot(path.join(os.tmpdir(), 'no-such-gameslate-dir'), movie(10), 5)).toBe(
            0,
        );
    });
});

describe('returning a cached snapshot', () => {
    let root = '';
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    function snapshotDir(marker?: string): string {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'tas-inexact-'));
        const dir = path.join(root, '000500');
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'core.state'), 'state');
        if (marker !== undefined) fs.writeFileSync(path.join(dir, 'inexact.json'), marker);
        return dir;
    }

    const marked: InexactPlay = { clamped: 2, oppositeC: 1, firstFrames: [30, 31, 40] };

    it.each([
        { name: 'logs a marked snapshot again', marker: JSON.stringify(marked), logged: 1 },
        { name: 'says nothing of an exact one', marker: undefined, logged: 0 },
    ])('a cached return $name', async ({ marker, logged }) => {
        const dir = snapshotDir(marker);
        const lines: string[] = [];
        const opts: TasRunOptions = {
            retroarch: '/no/retroarch',
            core: '/no/core.so',
            coreOptions: {},
            rom: '/no/rom.z64',
            frames: movie(1000),
            snapshotDir: path.dirname(dir),
            port: 0,
            log: line => lines.push(line),
            allowOppositeC: true,
        };
        expect(await runTasTo(opts, 500)).toBe(dir);
        expect(lines).toHaveLength(logged);
        if (logged > 0)
            expect(lines[0]).toMatch(
                /snapshot 500 doesn't replay the movie exactly: 2 frames had the stick clamped, 1 held opposite C buttons sent as neither \(first at 30, 31, 40\)/,
            );
    });
});

describe('waypoints', () => {
    it('stops at the last neutral frame before a target that holds input', () => {
        const frames = movie(3000, { 2500: held('A'), 2499: held('A'), 2497: held('Z') });
        expect(waypointBefore(frames, 0, 2500)).toBe(2498);
        expect(waypointBefore(frames, 0, 2400)).toBeNull();
        expect(waypointBefore(frames, 2000, 2500)).toBeNull();
    });
});

describe("reading RetroArch's log of a replay", () => {
    it.each([
        ['[INFO] [Replay] Starting movie playback.', null],
        ['[INFO] [Replay] Input replay movie playback ended.', 'ended'],
        ['[ERROR] [Replay] Failed to deserialize checkpoint', 'failed'],
        ['[WARN] [Replay] Failed to load movie checkpoint', 'failed'],
        /* matches the generic error too: the specific verdict wins */
        ['[ERROR] [Replay] Invalid replay token 0x0', 'bad-token'],
        [
            '[ERROR] [Replay] Invalid replay token 0x0\n[INFO] [Replay] Input replay movie playback ended.',
            'bad-token',
        ],
    ])('%s -> %s', (log, verdict) => {
        expect(replayLogVerdict(log)).toBe(verdict);
    });

    it('names the byte-40 cause only for a version 1 replay, from power-on', () => {
        const logFile = '/home/user/retroarch.log';
        expect(replayFailure('bad-token', { fromPowerOn: true, logFile })).toMatch(
            /byte 24, not 40/,
        );
        expect(replayFailure('bad-token', { fromPowerOn: false, logFile })).toBe(
            `RetroArch misread the replay's frames (see ${logFile})`,
        );
        expect(replayFailure('failed', { fromPowerOn: true, logFile })).toBe(
            `RetroArch couldn't play the replay (see ${logFile})`,
        );
    });
});

describe('where snapshots live', () => {
    /* pinned: snapshots made before the v1 replay padding (retroarch-replay.ts) are some frames
       early, so the key must keep its generation and never match theirs */
    it('keys a movie by core, options and snapshot generation', () => {
        const dir = snapshotRoot(
            'a'.repeat(40),
            'b'.repeat(40),
            '/home/user/mupen64plus_next_libretro.so',
            {
                'mupen64plus-cpucore': 'dynamic_recompiler',
            },
        );
        expect(path.basename(dir)).toBe('bbbbbbbbbbbb-b5ed02b1');
        expect(path.basename(path.dirname(dir))).toBe('a'.repeat(40));
    });
});

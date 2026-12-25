import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cancelRun, forgetRun, recordRun, startMarked } from '../tools/remote-check-cancel.mjs';
import { parseRunnerArgs, runnerLayout } from '../tools/remote-check-runner.mjs';

/* the PC's side of stopping a run (REMOTE-17 to 19): a fake process table, no real signals */

const RUN = '0123456789abcdef';
const OTHER = 'fedcba9876543210';
const folders: string[] = [];

afterEach(() => {
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function pc() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cancel-'));
    folders.push(root);
    const layout = runnerLayout(root);
    fs.mkdirSync(layout.pids, { recursive: true });
    fs.mkdirSync(layout.results, { recursive: true });
    const signals: Array<[number, string]> = [];
    const starts = new Map<number, string>();
    const deps = {
        readStart: (pid: number) => starts.get(pid) ?? 'gone',
        kill: (pid: number, signal: string) => void signals.push([pid, signal]),
    };
    return { layout, signals, starts, deps };
}

describe('gs-check cancel', () => {
    it('REMOTE-18: signals the run own pid with SIGTERM, and only that run', () => {
        const { layout, signals, starts, deps } = pc();
        starts.set(100, '555');
        starts.set(200, '777');
        recordRun(layout, { runId: RUN, pid: 100, procStart: '555' });
        recordRun(layout, { runId: OTHER, pid: 200, procStart: '777' });
        expect(cancelRun(layout, RUN, deps).kind).toBe('signalled');
        expect(signals).toEqual([[100, 'SIGTERM']]);
    });

    it("REMOTE-18: never signals a pid that is now another program's (its start time differs)", () => {
        const { layout, signals, starts, deps } = pc();
        starts.set(100, '999');
        recordRun(layout, { runId: RUN, pid: 100, procStart: '555' });
        expect(cancelRun(layout, RUN, deps).kind).toBe('gone');
        expect(signals).toEqual([]);
    });

    it('REMOTE-18: never signals when the record has no start time to compare', () => {
        const { layout, signals, starts, deps } = pc();
        starts.set(100, '555');
        recordRun(layout, { runId: RUN, pid: 100, procStart: null });
        expect(cancelRun(layout, RUN, deps).kind).toBe('gone');
        expect(signals).toEqual([]);
    });

    it('REMOTE-18: does nothing for a run that has a result, and leaves no mark', () => {
        const { layout, signals, starts, deps } = pc();
        starts.set(100, '555');
        recordRun(layout, { runId: RUN, pid: 100, procStart: '555' });
        fs.writeFileSync(layout.result(RUN), '{}');
        expect(cancelRun(layout, RUN, deps).kind).toBe('finished');
        expect(signals).toEqual([]);
        expect(startMarked(layout, RUN)).toBe(false);
    });

    it('REMOTE-18: a second cancel changes nothing once the run has gone', () => {
        const { layout, signals, starts, deps } = pc();
        starts.set(100, '555');
        recordRun(layout, { runId: RUN, pid: 100, procStart: '555' });
        expect(cancelRun(layout, RUN, deps).kind).toBe('signalled');
        starts.delete(100);
        expect(cancelRun(layout, RUN, deps).kind).toBe('gone');
        expect(cancelRun(layout, RUN, deps).kind).toBe('gone');
        expect(signals).toEqual([[100, 'SIGTERM']]);
    });

    it('REMOTE-18: a run that forgot itself on ending is not signalled', () => {
        const { layout, signals, starts, deps } = pc();
        starts.set(100, '555');
        recordRun(layout, { runId: RUN, pid: 100, procStart: '555' });
        forgetRun(layout, RUN);
        expect(cancelRun(layout, RUN, deps).kind).toBe('marked');
        expect(signals).toEqual([]);
    });

    it('REMOTE-19: a cancel before the run started leaves a mark the run reads', () => {
        const { layout, deps } = pc();
        expect(startMarked(layout, RUN)).toBe(false);
        expect(cancelRun(layout, RUN, deps).kind).toBe('marked');
        expect(startMarked(layout, RUN)).toBe(true);
        expect(startMarked(layout, OTHER)).toBe(false);
    });

    it('REMOTE-18: takes only a well-formed run id', () => {
        expect(parseRunnerArgs(['cancel', RUN])).toEqual({ kind: 'cancel', runId: RUN });
        expect(typeof parseRunnerArgs(['cancel', '../x'])).toBe('string');
        expect(typeof parseRunnerArgs(['cancel'])).toBe('string');
    });
});

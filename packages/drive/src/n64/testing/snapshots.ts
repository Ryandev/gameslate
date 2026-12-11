import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { InexactPlay } from '../inexact-snapshot.js';
import { frameDir } from '../../common/snapshot-series.js';

/** A marker as a lossy play from power-on leaves it. */
export const marked: InexactPlay = { clamped: 2, oppositeC: 1, firstFrames: [30, 31, 40] };

/** A fresh snapshot root in the temp dir; the caller removes it. */
export function tempSnapshotRoot(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'tas-snapshots-'));
}

/** Files a snapshot of `frame` under `root`, with `marker` as its inexact.json if given. */
export function addSnapshot(root: string, frame: number, marker?: string): string {
    const dir = frameDir(root, frame);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'core.state'), 'state');
    if (marker !== undefined) fs.writeFileSync(path.join(dir, 'inexact.json'), marker);
    return dir;
}

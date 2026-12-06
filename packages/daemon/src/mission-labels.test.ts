import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { localMissionLabels, readMissionLabels } from './mission-labels.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-labels-'));

function writeLabels(dir: string, id: string, missions: unknown, schemaVersion = 1): void {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ schemaVersion, missions }));
}

describe('readMissionLabels', () => {
    /* expected before the player's first build: the catalogue's titles stand */
    it('has no labels when nothing was extracted', () => {
        expect(readMissionLabels(path.join(tmp(), 'labels'))).toEqual({});
    });

    it("merges every asset's labels file", () => {
        const dir = tmp();
        writeLabels(dir, 'a', { m1: 'One' });
        writeLabels(dir, 'b', { m2: 'Two' });
        expect(readMissionLabels(dir)).toEqual({ m1: 'One', m2: 'Two' });
    });

    it.each([
        ['a title that is not text', { m1: 3 }, 1],
        ['an empty title', { m1: '' }, 1],
        ['an unknown file version', { m1: 'One' }, 2],
    ])('throws on a file with %s, naming it', (_what, missions, version) => {
        const dir = tmp();
        writeLabels(dir, 'bad', missions, version);
        expect(() => readMissionLabels(dir)).toThrow(/bad\.json is not a labels file/);
    });

    it('throws on a file that is not JSON', () => {
        const dir = tmp();
        fs.writeFileSync(path.join(dir, 'bad.json'), '{');
        expect(() => readMissionLabels(dir)).toThrow();
    });

    it('throws when two files label one mission', () => {
        const dir = tmp();
        writeLabels(dir, 'a', { m1: 'One' });
        writeLabels(dir, 'b', { m1: 'Uno' });
        expect(() => readMissionLabels(dir)).toThrow(/m1 is labelled by both a\.json and b\.json/);
    });
});

describe('localMissionLabels', () => {
    it("reads each game's folder, and again after a rebuild changes it", () => {
        const root = tmp();
        const labels = localMissionLabels(root);
        expect(labels('g')).toEqual({});
        writeLabels(path.join(root, 'g', 'labels'), 'a', { m1: 'One' });
        expect(labels('g')).toEqual({ m1: 'One' });
        writeLabels(path.join(root, 'g', 'labels'), 'a', { m1: 'One, rebuilt' });
        expect(labels('g')).toEqual({ m1: 'One, rebuilt' });
        expect(labels('other')).toEqual({});
    });
});

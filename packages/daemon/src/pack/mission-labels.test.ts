import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Catalogue } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { localMissionLabels, missionLabelsFor, readMissionLabels } from './mission-labels.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-labels-'));

function writeLabels(dir: string, id: string, missions: unknown, schemaVersion = 1): void {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ schemaVersion, missions }));
}

describe('readMissionLabels', () => {
    /* expected before the player's first build: the catalogue's titles stand */
    it('has no labels when nothing was extracted', () => {
        expect(readMissionLabels(path.join(tmp(), 'labels')).labels).toEqual({});
    });

    it("merges every asset's labels file, remembering which file gave each", () => {
        const dir = tmp();
        writeLabels(dir, 'a', { m1: 'One' });
        writeLabels(dir, 'b', { m2: 'Two' });
        const read = readMissionLabels(dir);
        expect(read.labels).toEqual({ m1: 'One', m2: 'Two' });
        expect(read.fileOf.get('m2')).toBe(path.join(dir, 'b.json'));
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

    it('throws on a file that is not JSON, naming it', () => {
        const dir = tmp();
        fs.writeFileSync(path.join(dir, 'bad.json'), '{');
        expect(() => readMissionLabels(dir)).toThrow(/bad\.json is not JSON/);
    });

    it('throws when two files label one mission', () => {
        const dir = tmp();
        writeLabels(dir, 'a', { m1: 'One' });
        writeLabels(dir, 'b', { m1: 'Uno' });
        expect(() => readMissionLabels(dir)).toThrow(
            /m1 is labelled by both .*a\.json and .*b\.json/,
        );
    });
});

describe('localMissionLabels', () => {
    it("reads each game's folder, and again after a rebuild changes it", () => {
        const root = tmp();
        const labels = localMissionLabels(root);
        expect(labels('g').labels).toEqual({});
        writeLabels(path.join(root, 'g', 'labels'), 'a', { m1: 'One' });
        expect(labels('g').labels).toEqual({ m1: 'One' });
        writeLabels(path.join(root, 'g', 'labels'), 'a', { m1: 'One, rebuilt' });
        expect(labels('g').labels).toEqual({ m1: 'One, rebuilt' });
        expect(labels('other').labels).toEqual({});
    });

    it('reads nothing again while the folder is unchanged, and has none once its file is gone', () => {
        const root = tmp();
        const dir = path.join(root, 'g', 'labels');
        writeLabels(dir, 'a', { m1: 'One' });
        const labels = localMissionLabels(root);
        const first = labels('g');
        expect(labels('g')).toBe(first);
        fs.rmSync(path.join(dir, 'a.json'));
        expect(labels('g').labels).toEqual({});
    });

    it('fails again, without re-reading, until the broken file changes', () => {
        const root = tmp();
        const dir = path.join(root, 'g', 'labels');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'a.json'), '{');
        const labels = localMissionLabels(root);
        expect(() => labels('g')).toThrow(/a\.json is not JSON/);
        expect(() => labels('g')).toThrow(/a\.json is not JSON/);
        writeLabels(dir, 'a', { m1: 'Fixed' });
        expect(labels('g').labels).toEqual({ m1: 'Fixed' });
    });
});

describe('missionLabelsFor', () => {
    const catalogue: Catalogue = {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [{ id: 'm1', title: 'Star 1', group: 'main', done: { flag: 'a' } }],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    };
    const from =
        (labels: Record<string, string>, file = '/la/g/labels/a.json') =>
        () => ({
            labels,
            fileOf: new Map(Object.keys(labels).map(id => [id, file])),
        });

    it('gives the labels when every one names a mission of the pack', () => {
        expect(missionLabelsFor(catalogue, from({ m1: 'One' }))).toEqual({
            labels: { m1: 'One' },
            problem: null,
        });
    });

    /* never applied in part: the build is for another version of the pack */
    it('applies none, naming the file and the ids, when some name missions the pack lacks', () => {
        const out = missionLabelsFor(catalogue, from({ m1: 'One', m7: 'x', m8: 'y' }));
        expect(out.labels).toEqual({});
        expect(out.problem).toBe(
            'Labels built for another version of this pack: /la/g/labels/a.json labels m7, m8. ' +
                "Missions show their committed titles until the game's assets are rebuilt (the cog's Build button).",
        );
    });

    it('MISSIONS-29: gives a label naming a step of the pack', () => {
        const stepped: Catalogue = {
            ...catalogue,
            missions: [
                {
                    id: 'm1',
                    title: 'Star 1',
                    group: 'main',
                    done: { flag: 'a' },
                    steps: [{ id: 'm1.a', label: 'Do it', done: { flag: 'a' } }],
                },
            ],
        };
        expect(missionLabelsFor(stepped, from({ 'm1.a': 'Do it under 1:30' }))).toEqual({
            labels: { 'm1.a': 'Do it under 1:30' },
            problem: null,
        });
    });

    it('MISSIONS-30: applies none, naming the file, when a label names a step the pack lacks', () => {
        const out = missionLabelsFor(catalogue, from({ 'm1.zz': 'x' }));
        expect(out.labels).toEqual({});
        expect(out.problem).toMatch(
            /another version of this pack: \/la\/g\/labels\/a\.json labels m1\.zz/,
        );
    });

    it('MISSIONS-30: applies none, naming the file, when a label names more than one thing', () => {
        const clash: Catalogue = {
            ...catalogue,
            missions: [
                {
                    id: 'm1',
                    title: 'Star 1',
                    group: 'main',
                    done: { flag: 'a' },
                    steps: [{ id: 'm2', label: 'Do it', done: { flag: 'a' } }],
                },
                { id: 'm2', title: 'Star 2', group: 'main', done: { flag: 'b' } },
            ],
        };
        const out = missionLabelsFor(clash, from({ m2: 'x' }));
        expect(out.labels).toEqual({});
        expect(out.problem).toMatch(/name more than one thing.*\/la\/g\/labels\/a\.json labels m2/);
    });

    it('applies none, saying why, when the labels cannot be read', () => {
        const out = missionLabelsFor(catalogue, () => {
            throw new Error('/la/g/labels/a.json is not JSON');
        });
        expect(out.labels).toEqual({});
        expect(out.problem).toMatch(/^\/la\/g\/labels\/a\.json is not JSON\. Missions show/);
    });
});

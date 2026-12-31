import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalManifestSchema, type AssetOutputWire } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { MemoryAssetStore } from '@mabelguide/sdk/assets-core';
import { AssetStamps } from './stamps.js';
import { AssetWriter, MANIFEST } from './writer.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-writer-throttle-'));
const readText = (dir: string) => fs.readFileSync(path.join(dir, MANIFEST), 'utf8');
const listed = (dir: string) =>
    Object.keys(LocalManifestSchema.parse(JSON.parse(readText(dir))).locations).sort();
const landmark = (id: string) => ({ id, label: id, world: [0, 0, 0] as [number, number, number] });

const part = (n: number): AssetOutputWire[] => {
    const id = `c.map${String(n).padStart(3, '0')}`;
    return [
        {
            kind: 'floorplan',
            id,
            drawing: {
                width: 10,
                height: 20,
                background: '#000000',
                layers: [{ fill: '#112233', fillRule: 'evenodd', paths: ['M0 0L1 1Z'] }],
            },
        },
        {
            kind: 'location',
            id,
            location: {
                name: id,
                map: {
                    viewBox: [10, 20],
                    hysteresisMs: 500,
                    layers: [
                        {
                            id,
                            name: id,
                            priority: 1,
                            rooms: [],
                            svg: `maps/${id}.svg`,
                            affine: [1, 0, 0, 0, 1, 0],
                            headingOffsetDeg: 0,
                            headingSign: 1,
                            landmarks: ['a', 'b', 'c'].map(landmark),
                        },
                    ],
                },
            },
        },
    ];
};

/* a clock the test steps, and a count of the times the manifest file was replaced */
function setup() {
    const dir = tmp();
    let ms = 5_000;
    const writer = new AssetWriter(dir, 'game', null, { gapMs: 1000, now: () => ms });
    return {
        dir,
        writer,
        advance: (by: number) => (ms += by),
    };
}

describe('ASSETS-70: the built map list is written compact', () => {
    it('has no indenting, and an older indented file is read and rewritten compact', () => {
        const t = setup();
        t.writer.write(part(1), []);
        t.writer.finish({ complete: true });
        const text = readText(t.dir);
        expect(text).not.toMatch(/\n\s+"/);
        expect(text.trim().split('\n')).toHaveLength(1);

        /* an older build's file: the same content, indented */
        const indented = `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
        fs.writeFileSync(path.join(t.dir, MANIFEST), indented);
        expect(listed(t.dir)).toEqual(['c.map001']);
        const again = new AssetWriter(t.dir, 'game');
        again.write(part(2), []);
        again.finish({ complete: false });
        expect(readText(t.dir)).not.toMatch(/\n\s+"/);
        expect(listed(t.dir)).toEqual(['c.map001', 'c.map002']);
    });

    it('writes the assets list compact too', () => {
        const t = setup();
        t.writer.write(part(1), []);
        t.writer.finish({ complete: true });
        const text = fs.readFileSync(path.join(t.dir, 'assets-manifest.json'), 'utf8');
        expect(text.trim().split('\n')).toHaveLength(1);
    });
});

describe('ASSETS-71: at most one write of the lists a second', () => {
    /* counts replacements by watching what the file holds after each part */
    const holds = (dir: string) => (fs.existsSync(path.join(dir, MANIFEST)) ? listed(dir) : []);

    it('writes the first part at once, and the rest of 318 finishing in one second not at all', () => {
        const t = setup();
        let writes = 0;
        let last = '';
        for (let n = 1; n <= 318; n++) {
            t.writer.write(part(n), []);
            t.advance(3); // 318 parts in 954 ms
            const now = holds(t.dir).join();
            if (now !== last) writes++;
            last = now;
        }
        expect(writes).toBe(1);
        expect(holds(t.dir)).toEqual(['c.map001']);
    });

    it('writes again once a second has passed, with every part finished by then', () => {
        const t = setup();
        t.writer.write(part(1), []);
        t.advance(999);
        t.writer.write(part(2), []);
        expect(holds(t.dir)).toEqual(['c.map001']);
        t.advance(1);
        t.writer.write(part(3), []);
        expect(holds(t.dir)).toEqual(['c.map001', 'c.map002', 'c.map003']);
    });
});

describe('ASSETS-72: written whole at the end and on a stop, so a restart resumes', () => {
    it('finish lists every part, however fast they came', () => {
        const t = setup();
        for (let n = 1; n <= 50; n++) t.writer.write(part(n), []);
        expect(listed(t.dir)).toEqual(['c.map001']);
        t.writer.finish({ complete: true });
        expect(listed(t.dir)).toHaveLength(50);
    });

    it('flush (a cancel or a failure) lists the parts held back, and only when there are some', () => {
        const t = setup();
        t.writer.write(part(1), []);
        t.writer.flush();
        const before = fs.statSync(path.join(t.dir, MANIFEST), { bigint: true }).mtimeNs;
        t.writer.write(part(2), []);
        t.writer.write(part(3), []);
        t.writer.flush();
        expect(listed(t.dir)).toEqual(['c.map001', 'c.map002', 'c.map003']);
        const after = fs.statSync(path.join(t.dir, MANIFEST), { bigint: true }).mtimeNs;
        expect(after).toBeGreaterThan(before);
        /* nothing new since: no rewrite */
        t.writer.flush();
        expect(fs.statSync(path.join(t.dir, MANIFEST), { bigint: true }).mtimeNs).toBe(after);
    });

    it('a build stopped midway keeps what finished, and a restarted one skips those', () => {
        const t = setup();
        const stamps = new AssetStamps(t.dir, 'key');
        for (let n = 1; n <= 5; n++) {
            const written = t.writer.write(part(n), []);
            stamps.built(`a${n}`, written);
        }
        stamps.save();
        /* the stop: the job flushes, then ends with no finish */
        t.writer.flush();
        const restarted = new AssetStamps(t.dir, 'key');
        for (let n = 1; n <= 5; n++) expect(restarted.isUpToDate(`a${n}`)).toBe(true);
    });

    it('a process killed with no flush loses only parts the lists never named: a restart rebuilds them, for a stamp counts only once its places are listed', () => {
        const t = setup();
        const stamps = new AssetStamps(t.dir, 'key');
        for (let n = 1; n <= 3; n++) stamps.built(`a${n}`, t.writer.write(part(n), []));
        stamps.save();
        const restarted = new AssetStamps(t.dir, 'key');
        expect(restarted.isUpToDate('a1')).toBe(true);
        expect(restarted.isUpToDate('a2')).toBe(false);
        expect(restarted.isUpToDate('a3')).toBe(false);
    });
});

const manifestOf = (store: MemoryAssetStore) =>
    Object.keys(LocalManifestSchema.parse(JSON.parse(store.readText(MANIFEST) ?? '')).locations);

describe('ASSETS-70: the sdk writer has no gap unless one is given', () => {
    it('lists every part as it lands with the default options, in the same millisecond', () => {
        const store = new MemoryAssetStore();
        const writer = new AssetWriter(store, 'game');
        for (let n = 1; n <= 5; n++) {
            writer.write(part(n), []);
            expect(manifestOf(store)).toHaveLength(n);
        }
    });
});

describe('ASSETS-72: a failed write of the lists leaves them due', () => {
    it('a flush after one that threw writes them, for they were not marked fresh', () => {
        let failNext = false;
        class FlakyStore extends MemoryAssetStore {
            override writeAtomic(file: string, text: string): void {
                if (failNext && file === 'manifest.json') {
                    failNext = false;
                    throw new Error('disk full');
                }
                super.writeAtomic(file, text);
            }
        }
        const store = new FlakyStore();
        const writer = new AssetWriter(store, 'game', null, { gapMs: 1000, now: () => 0 });
        writer.write(part(1), []);
        writer.write(part(2), []);
        failNext = true;
        expect(() => writer.flush()).toThrow('disk full');
        writer.flush();
        expect(manifestOf(store).sort()).toEqual(['c.map001', 'c.map002']);
    });
});

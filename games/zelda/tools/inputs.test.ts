import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readActorsBundle } from './inputs.js';

describe('readActorsBundle', () => {
    it('is empty when no actor dump was given', () => {
        expect(readActorsBundle(undefined)).toEqual({ oot: {}, mm: {} });
    });
    it('throws when a given actor dump is missing', () => {
        const missing = path.join(os.tmpdir(), 'gs-no-such-dir', 'zelda-actors-raw.json');
        expect(() => readActorsBundle(missing)).toThrow(/ENOENT/);
    });
    it('reads a given actor dump', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-actors-'));
        const file = path.join(dir, 'zelda-actors-raw.json');
        fs.writeFileSync(file, '{"oot": {}, "mm": {}}');
        expect(readActorsBundle(file)).toEqual({ oot: {}, mm: {} });
    });
});

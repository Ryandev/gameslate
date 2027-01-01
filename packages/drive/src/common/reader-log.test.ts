import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { followPhases } from './reader-log.js';

let dir: string;
let file: string;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-log-'));
    file = path.join(dir, 'reader.jsonl');
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const says = (phase: string | null) =>
    `${JSON.stringify({ t: 1, state: phase === null ? null : { phase, locationId: 'é' } })}\n`;

describe('followPhases', () => {
    it('gives each phase written since it was opened, once', () => {
        fs.writeFileSync(file, says('title'));
        const next = followPhases(file);
        expect(next()).toEqual([]);
        fs.appendFileSync(file, says('menu') + says('in_stage'));
        expect(next()).toEqual(['menu', 'in_stage']);
        expect(next()).toEqual([]);
    });

    it('leaves out a sample with no state, and lines about something else', () => {
        fs.writeFileSync(file, '');
        const next = followPhases(file);
        fs.appendFileSync(file, `${says(null)}{"note":"attached"}\n${says('paused')}`);
        expect(next()).toEqual(['paused']);
    });

    it('waits for the rest of a line that is half written, a letter of two bytes included', () => {
        fs.writeFileSync(file, '');
        const next = followPhases(file);
        const line = Buffer.from(says('in_stage'));
        const cut = line.indexOf(0xc3) + 1;
        fs.appendFileSync(file, line.subarray(0, cut));
        expect(next()).toEqual([]);
        fs.appendFileSync(file, line.subarray(cut));
        expect(next()).toEqual(['in_stage']);
    });

    it('drops the end of a line that was half written when it was opened', () => {
        const line = says('in_stage');
        fs.writeFileSync(file, line.slice(0, 12));
        const next = followPhases(file);
        fs.appendFileSync(file, line.slice(12) + says('title'));
        expect(next()).toEqual(['title']);
    });

    it('says so when there is no log, or a line in it is no JSON', () => {
        expect(() => followPhases(file)).toThrow(/ENOENT/);
        fs.writeFileSync(file, '');
        const next = followPhases(file);
        fs.appendFileSync(file, 'oops\n');
        expect(next).toThrow(/reader.jsonl: a line isn't JSON/);
    });
});

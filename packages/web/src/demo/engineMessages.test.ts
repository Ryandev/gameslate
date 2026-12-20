import { describe, expect, it } from 'vitest';
import { fileWantedByEngine, ticsFromEngine } from './engineMessages.js';

const origin = 'https://demo.example';
const frame = {};
const good = { type: 'gameslate-demo:tics', tics: 35 };

describe('what the engine frame may tell the page', () => {
    it('DEMO-09: its own tic message is taken', () => {
        expect(ticsFromEngine({ origin, source: frame, data: good }, frame, origin)).toBe(35);
    });
    it('DEMO-09: a message from another window, another origin, or with no frame is ignored', () => {
        expect(ticsFromEngine({ origin, source: {}, data: good }, frame, origin)).toBeUndefined();
        expect(
            ticsFromEngine(
                { origin: 'https://evil.test', source: frame, data: good },
                frame,
                origin,
            ),
        ).toBeUndefined();
        expect(ticsFromEngine({ origin, source: frame, data: good }, null, origin)).toBeUndefined();
    });
    it('DEMO-09: any other shape from the frame is ignored', () => {
        for (const data of [
            { type: 'x' },
            { type: 'gameslate-demo:tics', tics: -1 },
            'tics',
            null,
        ]) {
            expect(ticsFromEngine({ origin, source: frame, data }, frame, origin)).toBeUndefined();
        }
    });
    it("DEMO-35: the frame's ask for a game file is taken from its own window and origin only, with a name", () => {
        const ask = { type: 'gameslate-demo:need-file', name: 'freedoom1.wad' };
        expect(fileWantedByEngine({ origin, source: frame, data: ask }, frame, origin)).toBe(
            'freedoom1.wad',
        );
        expect(
            fileWantedByEngine({ origin, source: {}, data: ask }, frame, origin),
        ).toBeUndefined();
        expect(
            fileWantedByEngine(
                { origin: 'https://evil.test', source: frame, data: ask },
                frame,
                origin,
            ),
        ).toBeUndefined();
        for (const data of [
            { type: 'gameslate-demo:need-file' },
            { type: 'gameslate-demo:need-file', name: '' },
            { type: 'gameslate-demo:need-file', name: 'x'.repeat(65) },
            good,
        ]) {
            expect(
                fileWantedByEngine({ origin, source: frame, data }, frame, origin),
            ).toBeUndefined();
        }
    });
});

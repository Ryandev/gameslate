import { describe, expect, it } from 'vitest';
import { ticsFromEngine } from './engineMessages.js';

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
});

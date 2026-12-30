// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { PageProblemBody } from '@mabelguide/sdk';
import {
    ownScript,
    rejectionBody,
    postMapNotDrawn,
    reportPageProblems,
    uncaughtErrorBody,
} from './page-problems.js';

const ORIGIN = 'http://192.168.1.23:8080';
const SCRIPT = `${ORIGIN}/assets/index-AbC123.js`;
const LABEL = 'Steam ticket from a plugin label';

describe("the page's own failures", () => {
    it("REPORTS-18: an uncaught error sends the event's own position in the app's script, and nothing else", () => {
        expect(uncaughtErrorBody({ filename: SCRIPT, lineno: 1, colno: 4567 }, ORIGIN)).toEqual({
            kind: 'uncaught-error',
            script: 'index-AbC123.js',
            at: { line: 1, column: 4567 },
        });
        /* another site's script, or not an asset of the app, gives no position */
        for (const filename of ['https://evil.example/assets/x.js', `${ORIGIN}/other/x.js`, '']) {
            expect(uncaughtErrorBody({ filename, lineno: 1, colno: 1 }, ORIGIN)).toEqual({
                kind: 'uncaught-error',
            });
        }
    });

    it('REPORTS-18: a rejection whose message holds a label, a forged frame and the address sends none of them', () => {
        const err = new Error(`${LABEL}\n    at f (${ORIGIN}/assets/index-AbC123.js:9:99)`);
        err.stack = `${Error.prototype.toString.call(err)}\n    at real (${SCRIPT}:1:200)\n    at x (${SCRIPT}:1:5)`;
        const body = rejectionBody(err, ORIGIN);
        expect(body).toEqual({
            kind: 'unhandled-rejection',
            script: 'index-AbC123.js',
            at: { line: 1, column: 200 },
        });
        expect(JSON.stringify(body)).not.toMatch(/Steam|192\.168|99/);
    });

    it("REPORTS-18: reads WebKit's frames, and a rejection that isn't an Error has no position", () => {
        const err = new Error('boom');
        err.stack = `load@${SCRIPT}:2:30\nglobal code@${SCRIPT}:1:1`;
        expect(rejectionBody(err, ORIGIN)).toEqual({
            kind: 'unhandled-rejection',
            script: 'index-AbC123.js',
            at: { line: 2, column: 30 },
        });
        expect(rejectionBody({ stack: `at f (${SCRIPT}:1:1)` }, ORIGIN)).toEqual({
            kind: 'unhandled-rejection',
        });
        expect(rejectionBody(LABEL, ORIGIN)).toEqual({ kind: 'unhandled-rejection' });
    });

    it('REPORTS-18: a script name is a plain file under /assets/ on the page origin', () => {
        expect(ownScript(`${ORIGIN}/assets/../secret.js`, ORIGIN)).toBeUndefined();
        expect(ownScript(`${ORIGIN}/assets/a/b.js`, ORIGIN)).toBeUndefined();
        expect(ownScript(SCRIPT, ORIGIN)).toBe('index-AbC123.js');
    });
});

/* jsdom has no PromiseRejectionEvent; the browsers the page runs in do */
class TestRejectionEvent extends Event {
    constructor(readonly reason: unknown) {
        super('unhandledrejection');
    }
}
if (!('PromiseRejectionEvent' in globalThis))
    Object.defineProperty(globalThis, 'PromiseRejectionEvent', { value: TestRejectionEvent });

describe("sending the page's failures", () => {
    const listen = () => {
        const target = new EventTarget();
        const sent: PageProblemBody[] = [];
        reportPageProblems(target, ORIGIN, b => sent.push(b));
        return { target, sent };
    };
    const errorAt = (line: number) =>
        new ErrorEvent('error', { filename: SCRIPT, lineno: line, colno: 1 });

    it('PAIRING-72: the result stops the reports', () => {
        const target = new EventTarget();
        const sent: PageProblemBody[] = [];
        const stop = reportPageProblems(target, ORIGIN, b => sent.push(b));
        stop();
        target.dispatchEvent(errorAt(1));
        expect(sent).toEqual([]);
    });

    it('REPORTS-18: sends each distinct failure once, and at most 20 a page', () => {
        const { target, sent } = listen();
        target.dispatchEvent(errorAt(1));
        target.dispatchEvent(errorAt(1));
        expect(sent).toHaveLength(1);
        for (let i = 2; i <= 30; i++) target.dispatchEvent(errorAt(i));
        expect(sent).toHaveLength(20);
    });

    it("REPORTS-18: a plain 'error' event (an image that didn't load) is no failure of the page", () => {
        const { target, sent } = listen();
        target.dispatchEvent(new Event('error'));
        expect(sent).toEqual([]);
        const err = new Error('boom');
        err.stack = `Error: boom\n    at f (${SCRIPT}:1:9)`;
        target.dispatchEvent(new TestRejectionEvent(err));
        expect(sent).toEqual([
            { kind: 'unhandled-rejection', script: 'index-AbC123.js', at: { line: 1, column: 9 } },
        ]);
    });

    it('REPORTS-18: a headerless stack that repeats its message gives no position (it could forge one)', () => {
        const message = `f@${SCRIPT}:9:99`;
        const err = new Error(message);
        err.stack = `${message}\nload@${SCRIPT}:2:30`;
        expect(rejectionBody(err, ORIGIN)).toEqual({ kind: 'unhandled-rejection' });
    });
});

describe('a Map the device could not draw', () => {
    it('REPORTS-56: tells the PC one word of ours, once each in a page’s life', () => {
        const sent: PageProblemBody[] = [];
        for (const why of ['gl-error', 'gl-error', 'no-context'] as const)
            postMapNotDrawn(why, b => sent.push(b));
        expect(sent).toEqual([
            { kind: 'map-not-drawn', reason: 'gl-error' },
            { kind: 'map-not-drawn', reason: 'no-context' },
        ]);
    });
});

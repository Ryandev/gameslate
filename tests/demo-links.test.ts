// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inPart } from '../tools/demo-reach.mjs';
import { lookForLinks, watchLinks } from '../tools/demo-links.mjs';

/* jsdom lays nothing out, so each link drawn says so; its colour is the style's own */
const link = (words: string, style: string, drawn = true) => {
    const a = document.createElement('a');
    a.href = '#x';
    a.textContent = words;
    a.setAttribute('style', style);
    a.getClientRects = () => Object.assign([], { length: drawn ? 1 : 0 }) as unknown as DOMRectList;
    document.body.append(a);
};
const BLUE = 'color: rgb(0, 0, 238)';

describe('DEMO-82: a link in the browser’s own blue fails the demo', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    it('DEMO-82: tells each such link once, and one that comes later', () => {
        const told: string[] = [];
        Object.assign(window, { mabelDefaultLink: (where: string) => told.push(where) });
        lookForLinks(['rgb(0, 0, 238)', 250]);
        link('coloured', 'color: rgb(255, 200, 100)');
        link('not drawn', BLUE, false);
        vi.advanceTimersByTime(600);
        expect(told).toEqual([]);
        link('Set up an AI', BLUE);
        vi.advanceTimersByTime(600);
        expect(told).toEqual(['"Set up an AI" on #']);
    });

    it('DEMO-82: watches every context of the browser, and tells it as the part that opened it', async () => {
        const bindings: ((from: unknown, where: string) => void)[] = [];
        const scripts: unknown[] = [];
        const ctx = {
            exposeBinding: (_name: string, heard: (from: unknown, where: string) => void) => {
                bindings.push(heard);
                return Promise.resolve();
            },
            addInitScript: (script: unknown) => {
                scripts.push(script);
                return Promise.resolve();
            },
        };
        const { currentPart } = await import('../tools/demo-reach.mjs');
        const found: [string | undefined, string][] = [];
        const browser = watchLinks({ newContext: () => Promise.resolve(ctx) }, (where: string) =>
            found.push([currentPart(), where]),
        );
        await inPart('doom', () => browser.newContext());
        await inPart('the shell', () => browser.newContext());
        expect(scripts).toEqual([lookForLinks, lookForLinks]);
        bindings[1]?.(null, '"a" on #');
        bindings[0]?.(null, '"b" on #');
        expect(found).toEqual([
            ['the shell', '"a" on #'],
            ['doom', '"b" on #'],
        ]);
    });
});

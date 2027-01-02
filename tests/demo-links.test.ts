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

describe('DEMO-82: a link in the browser’s own colour fails the demo', () => {
    /* the browser's own colours, as today's Chromium and WebKit give them: jsdom has none for a dark page */
    const OWN: Record<string, string> = {
        light: 'rgb(0, 0, 238)',
        dark: 'rgb(158, 158, 255)',
    };
    beforeEach(() => {
        vi.useFakeTimers();
        const real = window.getComputedStyle.bind(window);
        vi.spyOn(window, 'getComputedStyle').mockImplementation(el => {
            if (!(el instanceof HTMLElement)) return real(el);
            const colorScheme = el.style.getPropertyValue('--scheme') || el.style.colorScheme;
            const color =
                el.dataset.linkProbe === undefined ? el.style.color : (OWN[colorScheme] ?? '');
            return { color, colorScheme } as CSSStyleDeclaration;
        });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        document.body.replaceChildren();
    });

    it.each(['light', 'dark'])(
        'DEMO-82: on a %s page tells each once, one that comes later too',
        scheme => {
            const told: string[] = [];
            Object.assign(window, { mabelDefaultLink: (where: string) => told.push(where) });
            lookForLinks(250);
            const drawnIn = (colour: string) =>
                `color: ${colour}; color-scheme: ${scheme}; --scheme: ${scheme}`;
            link('coloured', drawnIn('rgb(255, 200, 100)'));
            link('not drawn', drawnIn(OWN[scheme] ?? ''), false);
            vi.advanceTimersByTime(600);
            expect(told).toEqual([]);
            link('Set up an AI', drawnIn(OWN[scheme] ?? ''));
            vi.advanceTimersByTime(600);
            expect(told).toEqual(['"Set up an AI" on #']);
            expect(document.querySelector('[data-link-probe]')).toBeNull();
        },
    );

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

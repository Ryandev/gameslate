// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { engineBridge } from './engineBridge.js';
import { loadSteps, type LoadSteps } from './loadSteps.js';
import { isStage, layoutFrom, stageLoading, startStage, tellGameHasKeys } from './stage.js';

/* The demo on the site's own screens (docs/specs/site.md, SITE-25). */
const ORIGIN = 'https://site.test';
const rect = { left: 1, top: 2, width: 30, height: 40 };
const layout = { type: 'gameslate-stage:layout', game: rect, app: { ...rect, left: 50 } };
const DONE: LoadSteps = {
    engineFiles: 'done',
    gameFiles: 'done',
    engine: 'done',
    sandbox: 'done',
    map: 'done',
    live: 'done',
};

describe('the demo on the front page’s screens', () => {
    it('SITE-25: only an address that asks for it is the stage', () => {
        expect(isStage('?stage')).toBe(true);
        expect(isStage('')).toBe(false);
        expect(isStage('?x=stage')).toBe(false);
    });

    it('SITE-25: takes a layout from the page around it only, and only a whole one', () => {
        const parent = {};
        const from = (over: object) =>
            layoutFrom({ origin: ORIGIN, source: parent, data: layout, ...over }, parent, ORIGIN);
        expect(from({})).toEqual(layout);
        expect(from({ origin: 'https://else.test' })).toBeUndefined();
        expect(from({ source: {} })).toBeUndefined();
        expect(from({ data: { ...layout, app: { ...rect, width: '100%' } } })).toBeUndefined();
        expect(from({ data: { ...layout, app: { ...rect, width: Infinity } } })).toBeUndefined();
        expect(from({ data: 'gameslate-stage:layout' })).toBeUndefined();
    });

    it('SITE-25: says how far the game and the app are, a step at a time', () => {
        const at = (over: Partial<LoadSteps>) => {
            const { game, app } = stageLoading({ ...DONE, ...over }, {}, {});
            return `${game}/${app}`;
        };
        const opening = {
            engineFiles: 'working',
            gameFiles: 'working',
            engine: 'waiting',
            sandbox: 'working',
            map: 'waiting',
            live: 'waiting',
        } as const;
        expect(at(opening)).toBe('getting/opening');
        expect(at({ ...opening, sandbox: 'done' })).toBe('getting/waiting');
        expect(at({ engine: 'working', map: 'waiting', live: 'waiting' })).toBe('starting/waiting');
        expect(at({ map: 'working', live: 'working' })).toBe('running/drawing');
        expect(at({ live: 'working' })).toBe('running/waiting');
        expect(at({})).toBe('running/ready');
        /* a map that could not be drawn is the app's own to say */
        expect(at({ map: 'failed' })).toBe('running/ready');
        expect(at({ live: 'failed' })).toBe('running/stopped');
        expect(at({ sandbox: 'failed' })).toBe('running/failed');
        expect(at({ engine: 'failed', live: 'skipped' })).toBe('failed/ready');
        expect(at({ engine: 'skipped', engineFiles: 'skipped', live: 'skipped' })).toBe(
            'failed/ready',
        );
    });

    it('SITE-25: counts every file against the whole, those not begun too', () => {
        const { loaded, total } = stageLoading(
            DONE,
            { 'a.wad': { loaded: 5, total: 10, done: false, failed: false } },
            { 'a.wad': 10, 'b.wasm': 20 },
        );
        expect([loaded, total]).toEqual([5, 30]);
    });
});

describe('the stage as it runs', () => {
    const root = document.documentElement;
    const sent: unknown[] = [];
    beforeEach(() => {
        loadSteps.reset();
        document.body.innerHTML = '<div id="app"></div>';
        vi.spyOn(window, 'postMessage').mockImplementation((message: unknown) => {
            sent.push(message);
        });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        sent.length = 0;
        for (const k of Object.keys(root.dataset)) delete root.dataset[k];
        root.removeAttribute('style');
    });

    it('SITE-25: sits where it is told, reports each change and says which screen is in use', () => {
        startStage({ 'a.wad': 10 });
        expect(sent[0]).toEqual({ type: 'gameslate-stage:here' });
        expect(sent[1]).toMatchObject({ game: 'getting', app: 'opening', loaded: 0, total: 10 });
        expect(root.dataset.stage).toBe('loading');
        window.dispatchEvent(
            new MessageEvent('message', {
                origin: window.location.origin,
                source: window,
                data: layout,
            }),
        );
        expect(root.dataset.stage).toBe('placed');
        expect(root.style.getPropertyValue('--app-left')).toBe('50px');
        expect(root.style.getPropertyValue('--game-height')).toBe('40px');
        loadSteps.set('sandbox', 'done');
        expect(sent.at(-1)).toMatchObject({ app: 'waiting' });
        expect(root.dataset.app).toBe('waiting');
        document.getElementById('app')?.dispatchEvent(new Event('pointerdown'));
        expect(sent.at(-1)).toEqual({ type: 'gameslate-stage:using', what: 'app' });
        tellGameHasKeys();
        expect(sent.at(-1)).toEqual({ type: 'gameslate-stage:using', what: 'game' });
        /* the reading that stops is told too */
        loadSteps.set('live', 'working');
        engineBridge.setStatus({ state: 'failed', message: 'over-time' });
        expect(sent.at(-1)).toMatchObject({ app: 'stopped' });
    });
});

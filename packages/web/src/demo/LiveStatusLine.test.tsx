import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { engineBridge, type LiveStatus } from './engineBridge.js';
import { LiveStatusLine } from './LiveStatusLine.js';
import { loadSteps } from './loadSteps.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

beforeEach(() => loadSteps.set('live', 'skipped'));
afterEach(() => {
    engineBridge.setStatus({ state: 'recorded' });
    loadSteps.reset();
});

describe('the live status line', () => {
    it('DEMO-32: before the page has chosen its line it does not say "a recording" (the loading bar says what is happening)', () => {
        loadSteps.reset();
        const host = document.createElement('div');
        const root = createRoot(host);
        act(() => root.render(<LiveStatusLine />));
        expect(host.textContent).toBe('');
        act(() => loadSteps.set('live', 'skipped'));
        expect(host.textContent).toBe('The app shows a recording of the game.');
        act(() => root.unmount());
    });

    it('DEMO-32: a live line whose engine failed says the app shows the recording, as the loading bar does', () => {
        loadSteps.reset();
        const host = document.createElement('div');
        const root = createRoot(host);
        act(() => root.render(<LiveStatusLine />));
        act(() => {
            loadSteps.set('live', 'working');
            loadSteps.set('engine', 'failed');
        });
        expect(host.textContent).toBe('The app shows a recording of the game.');
        act(() => root.unmount());
    });

    it.each<[string, LiveStatus, string]>([
        ['a recording', { state: 'recorded' }, 'The app shows a recording of the game.'],
        ['reading live', { state: 'running', readings: 3 }, 'The app is reading the game live.'],
        [
            'a failure, with its reason',
            { state: 'failed', message: 'the plugin ran past its budget' },
            'The live reading stopped (the plugin ran past its budget): the app shows the last thing it read, or the recording.',
        ],
    ])('DEMO-23: %s says so on the page', (_name, status, text) => {
        engineBridge.setStatus(status);
        const host = document.createElement('div');
        const root = createRoot(host);
        act(() => root.render(<LiveStatusLine />));
        const line = host.querySelector('[data-testid=live-status]');
        expect(line?.textContent).toBe(text);
        expect(line?.getAttribute('data-readings')).toBe(
            status.state === 'running' ? String(status.readings) : null,
        );
        /* where the player is, said only while reading live and only when the reading has it */
        expect(line?.getAttribute('data-location')).toBeNull();
        expect(line?.getAttribute('data-position')).toBeNull();
        act(() => engineBridge.setStatus({ state: 'recorded' }));
        expect(line?.textContent).toBe('The app shows a recording of the game.');
        act(() => root.unmount());
    });

    it.each([
        [
            'a place and a position',
            { phase: 'in_stage', locationId: 'freedoom1.e1m1', x: -416, y: 0, heading: 90 },
            'freedoom1.e1m1',
            { position: '-416,0', heading: '90' },
        ],
        [
            'a place and no position',
            { phase: 'title', locationId: 'title', x: null, y: null, heading: null },
            'title',
            { position: 'null,null', heading: '' },
        ],
    ] as const)(
        'DEMO-30: while reading live the line says %s as data',
        (_name, last, location, { position, heading }) => {
            engineBridge.setStatus({ state: 'running', readings: 1, last });
            const host = document.createElement('div');
            const root = createRoot(host);
            act(() => root.render(<LiveStatusLine />));
            const line = host.querySelector('[data-testid=live-status]');
            expect(line?.getAttribute('data-phase')).toBe(last.phase);
            expect(line?.getAttribute('data-location')).toBe(location);
            expect(line?.getAttribute('data-position')).toBe(position);
            /* DEMO-31: which way the player faces, for the check that the mouse does not turn them */
            expect(line?.getAttribute('data-heading')).toBe(heading);
            act(() => engineBridge.setStatus({ state: 'failed', message: 'x' }));
            expect(line?.getAttribute('data-location')).toBeNull();
            expect(line?.getAttribute('data-position')).toBeNull();
            expect(line?.getAttribute('data-heading')).toBeNull();
            act(() => root.unmount());
        },
    );
});

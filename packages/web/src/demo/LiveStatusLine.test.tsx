import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { engineBridge, type LiveStatus } from './engineBridge.js';
import { LiveStatusLine } from './LiveStatusLine.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

afterEach(() => engineBridge.setStatus({ state: 'recorded' }));

describe('the live status line', () => {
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
        act(() => engineBridge.setStatus({ state: 'recorded' }));
        expect(line?.textContent).toBe('The app shows a recording of the game.');
        act(() => root.unmount());
    });
});

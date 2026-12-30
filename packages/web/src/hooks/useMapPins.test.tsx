import type { CustomMapPin } from '@mabelguide/sdk';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import type { LiveSession } from './useLiveSession.js';
import { useMapPins } from './useMapPins.js';

const NOTE: CustomMapPin = {
    id: 'n1',
    locationId: 'temple',
    label: 'Chest',
    note: 'plain words',
    world: [0, 0, 0],
    layerId: 'f1',
    u: 0,
    v: 0,
    createdAt: 0,
};

/* what the toast says as the note is saved */
function saidOnSave(note: CustomMapPin): string {
    const flashToast = vi.fn<(msg: string, ms?: number) => void>();
    let save: (pin: CustomMapPin) => void = () => {};
    const live = {
        gameId: 'game',
        gameIdRef: { current: 'game' },
        gameState: null,
        activeTrail: null,
        completedPinsByGame: {},
        customPinsByGame: {},
        updateCustomPins: vi.fn(),
        send: vi.fn(),
        broadcastTrail: vi.fn(),
    } as unknown as LiveSession;
    function Page() {
        save = useMapPins(live, flashToast, text => text.includes('KEY')).upsertPin;
        return null;
    }
    render(<Page />);
    act(() => save(note));
    return flashToast.mock.calls.map(c => c[0]).join();
}

it('CHAT-30: saving a note that looks like it holds a key says it is never sent', () => {
    expect(saidOnSave(NOTE)).toBe('Saved note: Chest');
    expect(saidOnSave({ ...NOTE, note: 'my KEY' })).toContain('your AI is never sent it');
    expect(saidOnSave({ ...NOTE, label: 'KEY' })).not.toContain('KEY');
});

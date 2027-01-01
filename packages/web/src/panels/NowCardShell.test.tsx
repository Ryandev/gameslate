import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINK_GRACE_MS } from '../banners/NoGameBanner.js';
import type { AppModel } from '../hooks/useAppModel.js';
import { useLiveSession } from '../hooks/useLiveSession.js';
import { READING_WAIT_MS } from '../hooks/useReadingWait.js';
import { consentState } from '../testing/consent.js';
import { pluginsApi } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { settingsProps } from '../testing/settingsProps.js';
import { SettingsPage, shellSettingsProps } from './SettingsPage.js';

/* The card at the top of Settings over the shell's own link to the PC, message by message: Settings is
 * opened and closed under it, as the cog does. */

class FakeSocket {
    static last: FakeSocket;
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    constructor() {
        FakeSocket.last = this;
    }
    send = vi.fn();
    close = vi.fn();
}

const BEAT_MS = 2000;
const HELLO = {
    type: 'hello',
    protocolVersion: 1,
    sessionId: 's',
    seq: 1,
    hostname: 'pc',
    activeGameId: null,
    stateSchemaVersion: 2,
    connectedClients: 3,
};
const READING = consentState({
    reading: [{ game: { id: 'doom', name: 'Doom' }, plugin: { id: 'p', name: 'P' } }],
});
const PLAYING = {
    type: 'state:full',
    sessionId: 's',
    seq: 2,
    timestamp: 1,
    gameId: 'doom',
    stateSchemaVersion: 2,
    capabilities: [],
    state: {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'e1m1',
        position: { x: 0, y: 0, z: 0, headingDeg: 0 },
        inventory: [],
        objectives: {},
        flags: {},
    },
};

const plugins = pluginsApi();
function Shell(props: { open: boolean }) {
    const live = useLiveSession();
    const m = {
        live,
        shell: { problemFocus: null, pluginFocus: null, setSettingsFront: () => undefined },
    } as unknown as AppModel;
    if (!props.open) return null;
    return (
        <SettingsPage
            {...settingsProps({
                plugins,
                connStatus: live.connStatus,
                isGameRunning: live.isGameRunning,
                gameId: live.gameId,
                gameTitle: live.gameId === 'doom' ? 'Doom' : undefined,
                connectedClients: live.connectedClients,
            })}
            {...shellSettingsProps(m)}
        />
    );
}

const say = (msg: object) =>
    act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify({ sessionId: 's', ...msg }) }));
const drop = () => act(() => FakeSocket.last.onclose?.());
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
/* time passes with the PC there: it says so every 2 seconds, or the link counts as dropped */
const passLive = (ms: number) => {
    for (let t = 0; t < ms; t += BEAT_MS) {
        pass(BEAT_MS);
        say({ type: 'heartbeat', seq: 1, timestamp: 1 });
    }
};
const words = (r: ReturnType<typeof render>) =>
    r.container.querySelector('.settings-head [role="status"]')?.textContent;
const devices = (r: ReturnType<typeof render>) =>
    /\d+ devices? connected/.exec(
        r.container.querySelector('.settings-head')?.textContent ?? '',
    )?.[0];

const NONE = 'No game runningStart a game and it’ll appear here.';
const GONE = 'Can’t reach your PCTrying again…';
const UNREAD = 'A game is running, but Mabel isn’t reading it';

beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    window.location.hash = '#settings';
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.location.hash = '';
});

describe('the card at the top of Settings, over the shell’s link', () => {
    it('SETTINGS-897: a game that was allowed and sends nothing is waited for, then said to run unread, never "No game running"', () => {
        const r = render(<Shell open />);
        expect(words(r)).toBe('Connecting…');
        say(HELLO);
        expect(words(r)).toBe(NONE);
        say(READING);
        expect(words(r)).toBe('Waiting for Doom…');
        passLive(READING_WAIT_MS - BEAT_MS);
        expect(words(r)).toBe('Waiting for Doom…');
        passLive(2 * BEAT_MS);
        expect(words(r)).toBe(UNREAD);
        /* the PC says it is gone */
        say(consentState());
        expect(words(r)).toBe(NONE);
    });

    it('SETTINGS-898: Settings opened while the link is down says what it said before, for what is left of the 5 seconds', () => {
        const r = render(<Shell open={false} />);
        say(HELLO);
        drop();
        pass(LINK_GRACE_MS / 2);
        r.rerender(<Shell open />);
        expect(words(r)).toBe(NONE);
        expect(devices(r)).toBe('3 devices connected');
        pass(LINK_GRACE_MS / 2 + 1);
        expect(words(r)).toBe(GONE);
        expect(devices(r)).toBeUndefined();
    });

    it('SETTINGS-898: a link that drops while a game is played keeps the game and the devices for 5 seconds', () => {
        const r = render(<Shell open />);
        say(HELLO);
        say(PLAYING);
        expect(words(r)).toBe('Playing Doom');
        drop();
        pass(LINK_GRACE_MS - 1);
        expect(words(r)).toBe('Playing Doom');
        expect(devices(r)).toBe('3 devices connected');
        pass(2);
        expect(words(r)).toBe(GONE);
        expect(devices(r)).toBeUndefined();
    });

    it('SETTINGS-898: a waiting game’s link that drops and comes back inside the 5 seconds changes nothing', () => {
        const r = render(<Shell open />);
        say(HELLO);
        say(READING);
        drop();
        pass(LINK_GRACE_MS / 2);
        expect(words(r)).toBe('Waiting for Doom…');
    });
});

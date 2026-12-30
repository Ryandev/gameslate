import { act } from 'react';
import type { ReadingStopped, ServerWsMessage } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLiveSession } from './hooks/useLiveSession.js';
import { ReadingStoppedLine } from './ReadingStoppedLine.js';
import { render } from './testing/render.js';

/*
 * REPORTS-25 on the page: the line as the live session gives it, from the daemon's own messages
 * (the daemon decides when it shows and goes: reading-stopped.test.ts).
 */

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

beforeEach(() => vi.stubGlobal('WebSocket', FakeSocket));
afterEach(() => vi.unstubAllGlobals());

/* Ship of Harkinian's own listing: the longest names a plugin has today */
const STOPPED: ReadingStopped = {
    gameId: 'oot',
    plugin: 'Ship of Harkinian & 2 Ship 2 Harkinian',
    game: 'The Legend of Zelda: Ocarina of Time (Ship of Harkinian)',
    problemId: 4,
};
const LINE =
    'Ship of Harkinian & 2 Ship 2 Harkinian stopped reading The Legend of Zelda: Ocarina of Time (Ship of Harkinian).';

const hello: ServerWsMessage = {
    type: 'hello',
    protocolVersion: 1,
    sessionId: 's',
    seq: 1,
    hostname: 'pc',
    activeGameId: 'oot',
    stateSchemaVersion: 2,
};
const say = (msg: ServerWsMessage) =>
    act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify(msg) }));

function Shell({ onDetails }: { onDetails: (id: number | null) => void }) {
    const live = useLiveSession();
    return <ReadingStoppedLine stopped={live.readingStopped} onDetails={onDetails} />;
}

const lineText = (container: HTMLElement) =>
    container.querySelector('.reading-stopped[role="alert"] p')?.textContent ?? null;

describe('REPORTS-25: the stopped line', () => {
    it("names the plugin and the game from the plugin's listing, and Details opens the problem", () => {
        const onDetails = vi.fn();
        const r = render(<Shell onDetails={onDetails} />);
        say(hello);
        expect(lineText(r.container)).toBeNull();
        say({ type: 'game:reading', stopped: STOPPED });
        expect(lineText(r.container)).toBe(LINE);
        r.click(r.button('Details'));
        expect(onDetails).toHaveBeenCalledWith(4);
    });

    it('goes when the game reads again', () => {
        const r = render(<Shell onDetails={() => {}} />);
        say({ ...hello, readingStopped: STOPPED });
        expect(lineText(r.container)).toBe(LINE);
        /* the daemon's order: the line's end, then the state it read */
        say({ type: 'game:reading', stopped: null });
        expect(lineText(r.container)).toBeNull();
    });

    it("goes on the PC's word that comes with a game's close, and its stopped doesn't bring it back", () => {
        const r = render(<Shell onDetails={() => {}} />);
        say(hello);
        say({ type: 'game:reading', stopped: STOPPED });
        say({ type: 'game:reading', stopped: null });
        say({ type: 'game:stopped', sessionId: 's', seq: 2, timestamp: 0, gameId: 'oot' });
        expect(lineText(r.container)).toBeNull();
    });

    it("isn't shown while the PC can't be heard: what it said may be over", () => {
        const r = render(<Shell onDetails={() => {}} />);
        say({ ...hello, readingStopped: STOPPED });
        expect(lineText(r.container)).toBe(LINE);
        say({ type: 'daemon:shutdown', timestamp: 0 });
        expect(lineText(r.container)).toBeNull();
    });

    it("isn't shown on a page too old for the PC (SHELL-20): what it said may not be what this page reads", () => {
        const r = render(<Shell onDetails={() => {}} />);
        say({ ...hello, readingStopped: STOPPED });
        expect(lineText(r.container)).toBe(LINE);
        /* a hello this page can't read: the PC runs a newer core */
        act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify({ type: 'hello' }) }));
        expect(lineText(r.container)).toBeNull();
    });

    it("Details passes no problem when the PC's log holds none", () => {
        const onDetails = vi.fn();
        const r = render(
            <ReadingStoppedLine stopped={{ ...STOPPED, problemId: null }} onDetails={onDetails} />,
        );
        r.click(r.button('Details'));
        expect(onDetails).toHaveBeenCalledWith(null);
    });
});

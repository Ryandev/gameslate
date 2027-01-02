import { act } from 'react';
import type { ReadingStopped, ServerWsMessage } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLiveSession } from './hooks/useLiveSession.js';
import { useStoppedReading } from './hooks/useStoppedReading.js';
import { ReadingStoppedLine } from './ReadingStoppedLine.js';
import { render } from './testing/render.js';

/*
 * REPORTS-25, 58, 59 on the page: the line as the live session gives it, from the daemon's own
 * messages (the daemon decides when it shows and goes: reading-stopped.test.ts).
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
    retryInMs: 0,
};
const LINE =
    "Mabel lost track of The Legend of Zelda: Ocarina of Time (Ship of Harkinian). Your game isn't affected, and Mabel is trying again.";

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
    container.querySelector('.reading-stopped p')?.textContent ?? null;

describe('REPORTS-25: the stopped line', () => {
    it("names the game from the plugin's listing and no plugin, and Details opens the problem", () => {
        const onDetails = vi.fn();
        const r = render(<Shell onDetails={onDetails} />);
        say(hello);
        expect(lineText(r.container)).toBeNull();
        say({ type: 'game:reading', stopped: STOPPED });
        expect(lineText(r.container)).toBe(LINE);
        r.click(r.button('Details'));
        expect(onDetails).toHaveBeenCalledWith(4);
    });

    it("REPORTS-61: the PC's wait reaches the line, in its greeting and in its own message", () => {
        const drawn = render(<Shell onDetails={() => {}} />);
        say({ ...hello, readingStopped: { ...STOPPED, retryInMs: 239_000 } });
        expect(lineText(drawn.container)).toContain('tries again in 4 minutes.');
        say({ type: 'game:reading', stopped: { ...STOPPED, retryInMs: null } });
        expect(lineText(drawn.container)).toContain('To try again, save and restart');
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
            <ReadingStoppedLine
                stopped={{ ...STOPPED, problemId: null, next: { kind: 'soon' } }}
                onDetails={onDetails}
            />,
        );
        r.click(r.button('Details'));
        expect(onDetails).toHaveBeenCalledWith(null);
    });
});

describe('REPORTS-58, 59: what the line says of the next try', () => {
    afterEach(() => vi.useRealTimers());
    const MINUTE = 60_000;
    const doom = { ...STOPPED, game: 'Doom' };
    /* the line and its clock without the link, which a wait of minutes with no word would end */
    let tell: (stopped: ReadingStopped) => void = () => {};
    function Clocked() {
        const [stopped, setStopped] = useStoppedReading();
        tell = setStopped;
        return <ReadingStoppedLine stopped={stopped} onDetails={() => {}} />;
    }
    const shell = () => render(<Clocked />);
    const box = (drawn: ReturnType<typeof shell>) =>
        drawn.container.querySelector('.reading-stopped');
    const again = (end: string) =>
        `Mabel lost track of Doom. Your game isn't affected, and Mabel ${end}`;

    it('REPORTS-58: a try less than a minute away, or one the PC says nothing of, is "trying again", in the ordinary colour', () => {
        const { retryInMs: _, ...untold } = doom;
        for (const stopped of [doom, { ...doom, retryInMs: MINUTE - 1000 }, untold]) {
            const drawn = shell();
            act(() => tell(stopped));
            expect(lineText(drawn.container)).toBe(again('is trying again.'));
            expect(box(drawn)?.classList.contains('is-over')).toBe(false);
            expect(box(drawn)?.getAttribute('role')).toBe('status');
            drawn.unmount();
        }
    });

    it('REPORTS-58: a longer wait is said in minutes, rounded up and counted down by the page, then "is trying again"', () => {
        vi.useFakeTimers();
        const drawn = shell();
        act(() => tell({ ...doom, retryInMs: 3.5 * MINUTE }));
        const after = (ms: number) => {
            act(() => {
                vi.advanceTimersByTime(ms);
            });
            return lineText(drawn.container);
        };
        expect(lineText(drawn.container)).toBe(again('tries again in 4 minutes.'));
        expect(after(0.4 * MINUTE)).toBe(again('tries again in 4 minutes.'));
        expect(after(0.2 * MINUTE)).toBe(again('tries again in 3 minutes.'));
        expect(after(MINUTE)).toBe(again('tries again in 2 minutes.'));
        expect(after(MINUTE)).toBe(again('is trying again.'));
        expect(after(20 * MINUTE)).toBe(again('is trying again.'));
    });

    it('REPORTS-58: one minute is "1 minute", and a wait told anew replaces the one counted', () => {
        vi.useFakeTimers();
        const drawn = shell();
        act(() => tell({ ...doom, retryInMs: MINUTE }));
        expect(lineText(drawn.container)).toBe(again('tries again in 1 minute.'));
        act(() => tell({ ...doom, retryInMs: 15 * MINUTE }));
        act(() => {
            vi.advanceTimersByTime(MINUTE / 2);
        });
        expect(lineText(drawn.container)).toBe(again('tries again in 15 minutes.'));
    });

    it('REPORTS-59: given up until the game is started again it is red, says what to do, and never a time', () => {
        vi.useFakeTimers();
        const drawn = shell();
        act(() => tell({ ...doom, retryInMs: null }));
        act(() => {
            vi.advanceTimersByTime(60 * MINUTE);
        });
        expect(lineText(drawn.container)).toBe(
            "Mabel can't read Doom any more. Your game isn't affected. To try again, save and restart Doom.",
        );
        expect(box(drawn)?.classList.contains('is-over')).toBe(true);
        expect(box(drawn)?.getAttribute('role')).toBe('alert');
    });
});

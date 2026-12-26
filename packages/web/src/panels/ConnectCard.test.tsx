import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NetworkAccessResponse, PairingView } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import { ShellBanners } from '../banners/ShellBanners.js';
import type { AppModel } from '../hooks/useAppModel.js';
import { NoGameSteps } from '../banners/NoGameSteps.js';
import { ConnectBanner } from '../banners/ConnectBanner.js';
import {
    CONNECT_AFTER,
    CONNECT_BEFORE,
    CONNECT_JOINED,
    CONNECT_KEPT,
    CONNECT_LABEL,
    ConnectCard,
    FOCUS_QUIET_MS,
} from './ConnectCard.js';
import { NetworkProvider } from './NetworkSwitch.js';

/* Connect a phone or tablet, on the PC's own page (FIRSTRUN-01, 04, 06, 07, 08). The PC is the
 * test's own fetch. */

const PC: PairingView = { asker: 'pc', devices: [], pending: [], main: 'pc' };
const PHONE: PairingView = { asker: 'unpaired', hasMain: true };
const OFF: NetworkAccessResponse = {
    lan: false,
    fixed: false,
    link: null,
    pcOs: 'windows',
    here: true,
    problem: null,
};
const ON: NetworkAccessResponse = {
    lan: true,
    fixed: false,
    link: 'https://gamingpc.local:4310/',
    addressLink: 'http://192.168.1.20:4310/',
    secureLink: 'https://gamingpc.local:4310/',
    authority: null,
    checkProblem: null,
    pcOs: 'windows',
    here: true,
    problem: null,
};
const PUBLIC_LINE =
    'On public Wi-Fi (a café, a hotel, a train), anyone on that network could open GameSlate: turn this off there.';

interface Pc {
    network: NetworkAccessResponse;
    /** what POST /api/network answers: the PC's refusal when given */
    refuse?: string;
    asked?: boolean;
    /** what the PC says it met when it was asked (the tray's refusal) */
    askProblem?: string;
    /** a failed read of /api/network, until it is cleared */
    unreadable?: boolean;
    calls: Array<{ method: string; url: string; body: string }>;
}
function stubPc(pc: Pc) {
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            const method = init?.method ?? 'GET';
            pc.calls.push({ method, url, body: typeof init?.body === 'string' ? init.body : '' });
            if (url === '/api/connect-card')
                return Promise.resolve(
                    Response.json({ asked: pc.asked ?? false, problem: pc.askProblem ?? null }),
                );
            if (url === '/api/network' && method === 'POST') {
                if (pc.refuse !== undefined)
                    return Promise.resolve(Response.json({ error: pc.refuse }, { status: 500 }));
                pc.network = ON;
            }
            if (pc.unreadable) return Promise.resolve(Response.json({}, { status: 500 }));
            return Promise.resolve(Response.json(pc.network));
        }),
    );
}
const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));
const said = (r: { text: () => string }) => r.text().replace(/\s+/g, ' ').replace(/'/g, '’');

afterEach(() => vi.unstubAllGlobals());

async function card(pc: Pc, pairing: PairingView | null = PC, away: number | null = 1) {
    const view = pairing ?? undefined;
    stubPc(pc);
    const r = render(<ConnectCard pairing={view} away={away} />);
    await settle();
    return { r, away: (n: number | null) => r.rerender(<ConnectCard pairing={view} away={n} />) };
}

describe('the button, before the press', () => {
    it('FIRSTRUN-01: the PC’s page says what the press does first, and offers the one button, with no code yet', async () => {
        const { r } = await card({ network: OFF, calls: [] });
        expect(said(r)).toContain(CONNECT_BEFORE);
        expect(said(r)).toContain(PUBLIC_LINE.replace(/'/g, '’'));
        expect(said(r)).toContain('Windows may ask whether to allow GameSlate');
        expect(said(r)).toContain('turn this off in Settings, under Share with another device');
        expect(r.container.querySelectorAll('button')).toHaveLength(1);
        expect(r.container.querySelector('.share-qr')).toBeNull();
        expect(r.container.querySelector('button')?.textContent).toBe(CONNECT_LABEL);
    });

    it('FIRSTRUN-01: it is offered only once the page’s claim has been answered, and not while the PC has not answered', async () => {
        for (const waiting of [{ ...PC, main: 'none' as const }, null]) {
            const { r } = await card({ network: OFF, calls: [] }, waiting);
            expect(r.container.querySelector('button')).toBeNull();
            expect(r.container.querySelector('.connect-card')).toBeNull();
        }
    });

    it('FIRSTRUN-01: rendering it, with an address that asks for the card, turns nothing on and posts nothing', async () => {
        window.history.replaceState(null, '', '/?connect=1#connect');
        const pc: Pc = { network: OFF, calls: [] };
        await card(pc);
        expect(pc.calls.filter(c => c.method === 'POST')).toEqual([]);
        window.history.replaceState(null, '', '/');
    });
});

describe('the press and the code card', () => {
    it('FIRSTRUN-01: one press lets other devices connect, and the card shows the code with its line and a way to turn it off', async () => {
        const pc: Pc = { network: OFF, calls: [] };
        const { r } = await card(pc);
        r.click(r.button(CONNECT_LABEL));
        await settle();
        expect(pc.calls.filter(c => c.method === 'POST')).toEqual([
            { method: 'POST', url: '/api/network', body: '{"lan":true}' },
        ]);
        expect(said(r)).toContain(CONNECT_AFTER.replace(/'/g, '’'));
        expect(r.container.querySelector('.share-qr')).not.toBeNull();
        expect(r.container.querySelector('.share-url')?.textContent).toBe(ON.link);
        expect(r.button('Turn off')).toBeDefined();
        r.click(r.button('Turn off'));
        await settle();
        expect(pc.calls.at(-1)).toEqual({
            method: 'POST',
            url: '/api/network',
            body: '{"lan":false}',
        });
    });

    it('FIRSTRUN-01: a refusal is said in the PC’s words, and the button stays', async () => {
        const { r } = await card({
            network: OFF,
            refuse: 'this developer build listens on this computer only',
            calls: [],
        });
        r.click(r.button(CONNECT_LABEL));
        await settle();
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe(
            'this developer build listens on this computer only',
        );
        expect(r.button(CONNECT_LABEL)).toBeDefined();
    });

    it('FIRSTRUN-07: where the service keeps the network on, the card only shows the code: no button to press, nothing to turn off', async () => {
        const pc: Pc = { network: { ...ON, fixed: true }, calls: [] };
        const { r } = await card(pc);
        expect(said(r)).toContain(CONNECT_KEPT);
        expect(r.container.querySelector('.share-qr')).not.toBeNull();
        expect(r.button('Turn off')).toBeUndefined();
        expect(r.button(CONNECT_LABEL)).toBeUndefined();
        expect(pc.calls.filter(c => c.method === 'POST')).toEqual([]);
    });
});

describe('another device', () => {
    it('FIRSTRUN-06: has no card and no button, as the PC alone turns the network on', async () => {
        const { r } = await card({ network: { ...OFF, here: false }, calls: [] }, PHONE);
        expect(r.container.querySelector('.connect-card')).toBeNull();
        expect(r.container.querySelector('button')).toBeNull();
    });

    it('FIRSTRUN-06: on a network that is on already it shows nothing, as it has been let in', async () => {
        const { r } = await card({ network: { ...ON, here: false }, calls: [] }, PHONE);
        expect(r.container.querySelector('.connect-card')).toBeNull();
    });
});

describe('a device connecting', () => {
    it('FIRSTRUN-08: says “A device connected.” at the top when a device joins, and stays with a Done button, naming no one', async () => {
        const { r, away } = await card({ network: ON, calls: [] }, PC, 0);
        expect(said(r)).not.toContain(CONNECT_JOINED);
        expect(r.button('Done')).toBeUndefined();
        away(1);
        const card1 = r.container.querySelector('.connect-card');
        expect(card1?.children[1]?.textContent).toBe(CONNECT_JOINED);
        expect(r.container.querySelector('[role="status"]')?.textContent).toBe(CONNECT_JOINED);
        expect(r.container.querySelector('.share-qr')).not.toBeNull();
        r.click(r.button('Done'));
        expect(r.container.querySelector('.connect-card')).toBeNull();
    });

    it('FIRSTRUN-08: a device open before the code came up is not a device that connected', async () => {
        const { r } = await card({ network: ON, calls: [] }, PC, 3);
        expect(said(r)).not.toContain(CONNECT_JOINED);
    });

    it('FIRSTRUN-08: until the PC has said how many, there is no baseline, so the first count is never a rise', async () => {
        const { r, away } = await card({ network: ON, calls: [] }, PC, null);
        expect(said(r)).not.toContain(CONNECT_JOINED);
        away(1);
        expect(said(r)).not.toContain(CONNECT_JOINED);
        away(2);
        expect(said(r)).toContain(CONNECT_JOINED);
    });

    it('FIRSTRUN-08: one device leaving and another joining is seen, as the baseline falls with the count', async () => {
        const { r, away } = await card({ network: ON, calls: [] }, PC, 1);
        away(0);
        expect(said(r)).not.toContain(CONNECT_JOINED);
        away(1);
        expect(said(r)).toContain(CONNECT_JOINED);
    });

    it('FIRSTRUN-08: once said it stays, when the phone’s screen locks and the count falls again', async () => {
        const { r, away } = await card({ network: ON, calls: [] }, PC, 0);
        away(1);
        away(0);
        expect(said(r)).toContain(CONNECT_JOINED);
        expect(r.button('Done')).toBeDefined();
    });
});

describe('where the page shows it', () => {
    it('FIRSTRUN-01: the empty page the install opens holds the card, beside its steps', async () => {
        stubPc({ network: OFF, calls: [] });
        const r = render(<NoGameSteps lastPlayed={null} pairing={PC} away={1} />);
        await settle();
        expect(r.container.querySelector('.no-game-steps .connect-card')).not.toBeNull();
    });

    const shellOf = (
        stream: 'streaming' | 'not-streaming',
        pairing: PairingView | undefined = PC,
    ) => {
        const m = {
            prefs: { spoilers: { startLevel: 'found', games: {} } },
            live: {
                consent: null,
                unsupportedGame: null,
                isGameRunning: stream === 'streaming',
                connStatus: 'live',
                pageIsStale: false,
                readingStopped: null,
                gameId: null,
                screensAway: 0,
            },
            shell: { openPlugin: vi.fn(), openProblem: vi.fn() },
            pairingLink: { refused: null, dismiss: vi.fn() },
            packLoad: { error: null, pack: null, loading: false },
            assetProblems: [],
        } as unknown as AppModel;
        return <ShellBanners m={m} stream={stream} lastPlayed={null} mayChange pairing={pairing} />;
    };
    const shell = (streaming: boolean, pairing: PairingView | undefined = PC) =>
        render(shellOf(streaming ? 'streaming' : 'not-streaming', pairing));

    it('FIRSTRUN-03, 04: with a game showing, the card comes up over it only when the PC says it just asked, and can be closed', async () => {
        const asked: Pc = { network: ON, asked: true, calls: [] };
        stubPc(asked);
        const r = shell(true);
        await settle();
        expect(
            r.container.querySelector('[role="dialog"].connect-modal .connect-card'),
        ).not.toBeNull();
        r.click(r.button('Close'));
        expect(r.container.querySelector('.connect-modal')).toBeNull();
        /* asked by a POST only: no GET, and nothing in the address, reads it */
        expect(asked.calls.find(c => c.url === '/api/connect-card')?.method).toBe('POST');
        expect(asked.calls.filter(c => c.url === '/api/network' && c.method === 'POST')).toEqual(
            [],
        );
    });

    it('FIRSTRUN-04: not asked, no card over a game, however the page was opened', async () => {
        window.history.replaceState(null, '', '/?connect=1#connect');
        stubPc({ network: ON, asked: false, calls: [] });
        const r = shell(true);
        await settle();
        expect(r.container.querySelector('.connect-card')).toBeNull();
        window.history.replaceState(null, '', '/');
    });

    it('FIRSTRUN-04: with no game the banner leaves the card to the empty page, so it is never twice', async () => {
        stubPc({ network: ON, asked: true, calls: [] });
        const r = shell(false);
        await settle();
        expect(r.container.querySelector('.connect-card')).toBeNull();
    });
});

describe('a card that stays true to the PC (FIRSTRUN-06)', () => {
    it('FIRSTRUN-06: the card reads the network again when the PC says it changed, so it never says "will be" of a network that is on', async () => {
        const pc: Pc = { network: OFF, calls: [] };
        stubPc(pc);
        const tree = (told: boolean | null) => (
            <NetworkProvider told={told}>
                <ConnectCard pairing={PC} away={0} />
            </NetworkProvider>
        );
        const r = render(tree(false));
        await settle();
        expect(said(r)).toContain(CONNECT_BEFORE);
        /* the tray turned it on: the PC's next heartbeat says so */
        pc.network = ON;
        r.rerender(tree(true));
        await settle();
        expect(said(r)).not.toContain(CONNECT_BEFORE);
        expect(r.container.querySelector('.share-qr')).not.toBeNull();
        /* turned off in Settings or by another device */
        pc.network = OFF;
        r.rerender(tree(false));
        await settle();
        expect(said(r)).toContain(CONNECT_BEFORE);
        expect(r.container.querySelector('.share-qr')).toBeNull();
    });

    it('FIRSTRUN-06: it reads again when the window gets focus', async () => {
        const pc: Pc = { network: OFF, calls: [] };
        stubPc(pc);
        const r = render(
            <NetworkProvider told={null}>
                <ConnectCard pairing={PC} away={0} />
            </NetworkProvider>,
        );
        await settle();
        pc.network = ON;
        act(() => {
            window.dispatchEvent(new Event('focus'));
        });
        await settle();
        expect(r.container.querySelector('.share-qr')).not.toBeNull();
        expect(pc.calls.filter(c => c.url === '/api/network' && c.method === 'GET')).toHaveLength(
            2,
        );
    });

    it('FIRSTRUN-06: a change the PC tells is read once, not on every heartbeat', async () => {
        const pc: Pc = { network: OFF, calls: [] };
        stubPc(pc);
        const tree = (n: number) => (
            <NetworkProvider told>
                <ConnectCard pairing={PC} away={n} />
            </NetworkProvider>
        );
        const r = render(tree(0));
        await settle();
        for (const n of [0, 1, 2]) {
            r.rerender(tree(n));
            await settle();
        }
        /* the PC said "on" while the read said "off" once: one more read, and no more while it stays so */
        expect(pc.calls.filter(c => c.url === '/api/network' && c.method === 'GET')).toHaveLength(
            2,
        );
    });
});

describe('the card’s other looks', () => {
    it('FIRSTRUN-01: the code screen is the sentence to scan, the code, its address and the buttons beside it, and the long note is closed behind “About this connection”', async () => {
        const { r } = await card({ network: ON, calls: [] });
        expect(said(r)).toContain('Scan this with your phone’s camera');
        const side = r.container.querySelector('.connect-code .connect-side');
        expect(side?.querySelector('.share-url')?.textContent).toBe(ON.link);
        expect(side?.querySelector('button')?.textContent).toBe('Turn off');
        const about = r.container.querySelector('details.connect-about');
        expect(about?.hasAttribute('open')).toBe(false);
        expect(about?.querySelector('summary')?.textContent).toBe('About this connection');
        /* the long text (the security note, the address by number) is inside it, nothing of it outside */
        expect(about?.textContent).toContain(CONNECT_AFTER.replace(/'/g, '’'));
        expect(
            r.container.querySelector('.connect-card > .qr-help, .connect-card > .security-note'),
        ).toBeNull();
    });

    it('FIRSTRUN-03, 01: the code screen says the public Wi-Fi line and Windows’ own question, in one short line', async () => {
        const { r } = await card({ network: ON, calls: [] });
        expect(r.container.querySelector('.connect-wifi')?.textContent).toBe(
            'On public Wi-Fi, turn this off. Windows may ask whether to allow GameSlate: choose Allow.',
        );
        const other = await card({ network: { ...ON, pcOs: 'other' }, calls: [] });
        expect(other.r.container.querySelector('.connect-wifi')?.textContent).toBe(
            'On public Wi-Fi, turn this off.',
        );
    });

    it('FIRSTRUN-01: once a device has been paired, the empty page offers a small button that opens the whole card', async () => {
        const paired: PairingView = {
            ...PC,
            devices: [{ id: 'd', main: true, name: 'Phone', lastSeen: 1, connected: false }],
        };
        const { r } = await card({ network: OFF, calls: [] }, paired);
        expect(r.container.querySelector('.connect-small')?.textContent).toBe(CONNECT_LABEL);
        expect(r.container.querySelector('.connect-card')).toBeNull();
        r.click(r.button(CONNECT_LABEL));
        expect(said(r)).toContain(CONNECT_BEFORE);
    });

    it('FIRSTRUN-01: a first read of the switch that fails is said, with a way to try again', async () => {
        const pc: Pc = { network: OFF, unreadable: true, calls: [] };
        const { r } = await card(pc);
        expect(r.container.querySelector('[role="alert"]')).not.toBeNull();
        pc.unreadable = false;
        r.click(r.button('Try again'));
        await settle();
        expect(said(r)).toContain(CONNECT_BEFORE);
    });

    it('FIRSTRUN-01: a press within half a second of the window getting focus is ignored, and works after', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            const pc: Pc = { network: OFF, calls: [] };
            const { r } = await card(pc);
            act(() => {
                window.dispatchEvent(new Event('focus'));
            });
            r.click(r.button(CONNECT_LABEL));
            await settle();
            expect(pc.calls.filter(c => c.method === 'POST')).toEqual([]);
            vi.setSystemTime(Date.now() + FOCUS_QUIET_MS + 1);
            r.click(r.button(CONNECT_LABEL));
            await settle();
            expect(pc.calls.filter(c => c.method === 'POST')).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('FIRSTRUN-04: a press the PC refuses reads who the page is again, so a reset under an open page is claimed', async () => {
        const recheck = vi.fn();
        const pc: Pc = { network: OFF, refuse: 'GameSlate has no main device yet', calls: [] };
        stubPc(pc);
        const r = render(<ConnectCard pairing={PC} away={0} recheck={recheck} />);
        await settle();
        expect(recheck).not.toHaveBeenCalled();
        r.click(r.button(CONNECT_LABEL));
        await settle();
        expect(recheck).toHaveBeenCalledOnce();
    });
});

describe('the ask is spent (FIRSTRUN-04)', () => {
    const shellOf2 = (stream: 'streaming' | 'not-streaming') => (
        <ShellBanners
            m={
                {
                    prefs: { spoilers: { startLevel: 'found', games: {} } },
                    live: {
                        consent: null,
                        unsupportedGame: null,
                        isGameRunning: stream === 'streaming',
                        connStatus: 'live',
                        pageIsStale: false,
                        readingStopped: null,
                        gameId: null,
                        screensAway: 0,
                    },
                    shell: { openPlugin: vi.fn(), openProblem: vi.fn() },
                    pairingLink: { refused: null, dismiss: vi.fn() },
                    packLoad: { error: null, pack: null, loading: false },
                    assetProblems: [],
                } as unknown as AppModel
            }
            stream={stream}
            lastPlayed={null}
            mayChange
            pairing={PC}
        />
    );

    it('FIRSTRUN-04: asked with no game, shown on the empty page, and a game started later does not bring the card back over it', async () => {
        stubPc({ network: ON, asked: true, calls: [] });
        const r = render(shellOf2('not-streaming'));
        await settle();
        r.rerender(shellOf2('streaming'));
        await settle();
        expect(r.container.querySelector('.connect-modal')).toBeNull();
    });

    it('FIRSTRUN-04: asked over a game, it is gone at the end of the minute the PC allows', async () => {
        stubPc({ network: ON, asked: true, calls: [] });
        const r = render(
            <ConnectBanner pairing={PC} away={0} stream="streaming" askedForMs={40} />,
        );
        await settle();
        expect(r.container.querySelector('.connect-modal')).not.toBeNull();
        await act(async () => new Promise(resolve => setTimeout(resolve, 80)));
        expect(r.container.querySelector('.connect-modal')).toBeNull();
    });

    it('FIRSTRUN-04: a refusal the PC met on the tray’s press is shown, over the empty page too', async () => {
        stubPc({
            network: OFF,
            asked: true,
            askProblem: 'GameSlate couldn’t make its https certificate',
            calls: [],
        });
        const r = render(shellOf2('streaming'));
        await settle();
        expect(r.container.querySelector('.connect-modal [role="alert"]')?.textContent).toBe(
            'GameSlate couldn’t make its https certificate',
        );
    });
});

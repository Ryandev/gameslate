import { act, type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NetworkAccessResponse, PairingView } from '@mabelguide/sdk';
import { render } from '../testing/render.js';
import { ShellBanners } from '../banners/ShellBanners.js';
import type { AppModel } from '../hooks/useAppModel.js';
import { NoGameSteps } from '../banners/NoGameSteps.js';
import { ConnectBanner } from '../banners/ConnectBanner.js';
import type { StreamStatus } from '../banners/NoGameBanner.js';
import {
    CONNECT_AFTER,
    CONNECT_BEFORE,
    CONNECT_JOINED,
    CONNECT_KEPT,
    CONNECT_LABEL,
    CARD_ASKED_FOR_MS,
    ConnectCard,
    FOCUS_QUIET_MS,
    CardAskProvider,
} from './ConnectCard.js';
import { NetworkProvider } from './NetworkSwitch.js';
import { AddDeviceContext, ClosingFirst, THEN_ADD_LINE } from './ConnectThen.js';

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
    link: 'http://gamingpc.local:4310/',
    addressLink: 'http://192.168.1.20:4310/',
    secureLink: 'https://gamingpc.local:4310/',
    authority: null,
    checkProblem: null,
    pcOs: 'windows',
    here: true,
    problem: null,
};
const PUBLIC_LINE =
    'On public Wi-Fi (a café, a hotel, a train), anyone on that network could open Mabel: turn this off there.';

interface Pc {
    network: NetworkAccessResponse;
    /** what POST /api/network answers: the PC's refusal when given */
    refuse?: string;
    /** the PC's code for the refusal, when it gives one */
    refuseCode?: string;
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
                    return Promise.resolve(
                        Response.json({ error: pc.refuse, code: pc.refuseCode }, { status: 500 }),
                    );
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

/* the shell reads the PC's ask once and hands it down: these do the same */
function Banner(props: { stream: StreamStatus }) {
    return (
        <CardAskProvider>
            <ConnectBanner pairing={PC} away={0} stream={props.stream} />
        </CardAskProvider>
    );
}
function ShellWithAsk(props: ComponentProps<typeof ShellBanners>) {
    return (
        <CardAskProvider>
            <ShellBanners {...props} />
        </CardAskProvider>
    );
}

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
        expect(said(r)).toContain('Windows may ask whether to allow Mabel');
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
        expect(r.container.querySelector('.add-address')?.textContent).toBe(
            'http://192.168.1.20:4310',
        );
        expect(r.button('Turn off')).toBeDefined();
        r.click(r.button('Turn off'));
        await settle();
        expect(pc.calls.at(-1)).toEqual({
            method: 'POST',
            url: '/api/network',
            body: '{"lan":false}',
        });
    });

    it('SETTINGS-790: under the QR code the card says to press Add a device for its code, with the button', async () => {
        const pc: Pc = { network: ON, calls: [] };
        stubPc(pc);
        const onAdd = vi.fn();
        const r = render(
            <AddDeviceContext.Provider value={onAdd}>
                <ConnectCard pairing={PC} away={1} />
            </AddDeviceContext.Provider>,
        );
        await settle();
        const qr = r.container.querySelector('.share-qr');
        const then = r.container.querySelector('.connect-then');
        expect(then?.textContent).toContain(THEN_ADD_LINE);
        const order = qr && then ? qr.compareDocumentPosition(then) : 0;
        expect(order).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        r.click(r.button('Add a device'));
        expect(onAdd).toHaveBeenCalledTimes(1);
        /* it sends nothing of its own */
        expect(pc.calls.filter(c => c.method === 'POST')).toEqual([]);
        r.unmount();
        const none = render(<ConnectCard pairing={PC} away={1} />);
        await settle();
        expect(none.text()).not.toContain(THEN_ADD_LINE);
    });

    it('SETTINGS-790: over a game, the card closes first and then the code is made', async () => {
        const calls: string[] = [];
        stubPc({ network: ON, calls: [] });
        const r = render(
            <AddDeviceContext.Provider value={() => calls.push('add')}>
                <ClosingFirst onClose={() => calls.push('close')}>
                    <ConnectCard pairing={PC} away={1} />
                </ClosingFirst>
            </AddDeviceContext.Provider>,
        );
        await settle();
        r.click(r.button('Add a device'));
        expect(calls).toEqual(['close', 'add']);
    });

    it('SETTINGS-790: the pop-up over a game offers it, and pressing it takes the pop-up away', async () => {
        const add = vi.fn();
        stubPc({ network: ON, asked: true, calls: [] });
        const r = render(
            <AddDeviceContext.Provider value={add}>
                <Banner stream="streaming" />
            </AddDeviceContext.Provider>,
        );
        await settle();
        expect(r.container.querySelector('.connect-modal .connect-then')).not.toBeNull();
        r.click(r.button('Add a device'));
        expect(add).toHaveBeenCalledTimes(1);
        expect(r.container.querySelector('.connect-modal')).toBeNull();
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
    it('FIRSTRUN-01: the empty page the install opens holds the small button, even before a device is paired, and it opens the whole card with what the press does said first', async () => {
        stubPc({ network: OFF, calls: [] });
        const r = render(<NoGameSteps pairing={PC} away={1} />);
        await settle();
        const small = r.container.querySelector('.no-game-steps .connect-small');
        expect(small?.textContent).toBe(CONNECT_LABEL);
        expect(r.container.querySelector('.connect-card')).toBeNull();
        expect(said(r)).not.toContain(CONNECT_BEFORE);
        r.click(r.button(CONNECT_LABEL));
        expect(r.container.querySelector('.no-game-steps .connect-card')).not.toBeNull();
        expect(said(r)).toContain(CONNECT_BEFORE);
        /* the press is still the yes: nothing was turned on by opening the card */
        expect(r.container.querySelector('.share-qr')).toBeNull();
    });

    it('FIRSTRUN-01: the card the small button opens has the focus on its title, so a keyboard or a screen reader goes on from there', async () => {
        const pc: Pc = { network: OFF, calls: [], unreadable: true };
        stubPc(pc);
        const r = render(<NoGameSteps pairing={PC} away={1} />, { attached: true });
        await settle();
        r.button(CONNECT_LABEL)?.focus();
        r.click(r.button(CONNECT_LABEL));
        await settle();
        const title = r.container.querySelector('.connect-card h2');
        expect(title?.textContent).toBe(CONNECT_LABEL);
        expect(document.activeElement).toBe(title);
        /* once: the card drawn anew when the PC answers later leaves the player where they went */
        pc.unreadable = false;
        r.click(r.button('Try again'));
        const elsewhere = r.button('Is my game supported?');
        elsewhere?.focus();
        await settle();
        expect(r.container.querySelector('.connect-actions')).not.toBeNull();
        expect(document.activeElement).toBe(elsewhere);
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
        return (
            <ShellWithAsk
                m={m}
                stream={stream}
                mayChange
                pairing={pairing}
                hold={false}
                readAway={null}
                onReadAway={() => undefined}
            />
        );
    };
    const shell = (streaming: boolean, pairing: PairingView | undefined = PC) =>
        render(shellOf(streaming ? 'streaming' : 'not-streaming', pairing));

    it('FIRSTRUN-03, FIRSTRUN-04: with a game showing, the card comes up over it only when the PC says it just asked, and can be closed', async () => {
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
        expect(side?.querySelector('.add-address')?.textContent).toBe('http://192.168.1.20:4310');
        expect(side?.querySelector('button')?.textContent).toBe('Turn off');
        const about = r.container.querySelector('details.connect-about');
        expect(about?.hasAttribute('open')).toBe(false);
        expect(about?.querySelector('summary')?.textContent).toBe('About this connection');
        /* the long text (what the connection means) is inside it, nothing of it outside */
        expect(about?.textContent).toContain(CONNECT_AFTER.replace(/'/g, '’'));
        expect(
            r.container.querySelector('.connect-card > .qr-help, .connect-card > .security-note'),
        ).toBeNull();
    });

    it('FIRSTRUN-103: the QR code is the PC’s address, with the name to try under it; with no address it is the name alone', async () => {
        const qr = (r: ReturnType<typeof render>) =>
            r.container.querySelector('.share-qr')?.getAttribute('aria-label');
        const { r } = await card({ network: ON, calls: [] });
        expect(qr(r)).toBe('QR code for http://192.168.1.20:4310/');
        expect(said(r)).toContain('Doesn’t open? Try http://gamingpc.local:4310');
        const none = await card({ network: { ...ON, addressLink: null }, calls: [] });
        expect(qr(none.r)).toBe('QR code for http://gamingpc.local:4310/');
        expect(said(none.r)).not.toContain('Doesn’t open?');
    });

    it('FIRSTRUN-03, FIRSTRUN-01: the code screen says the public Wi-Fi line and Windows’ own question, in one short line', async () => {
        const { r } = await card({ network: ON, calls: [] });
        expect(r.container.querySelector('.connect-wifi')?.textContent).toBe(
            'On public Wi-Fi, turn this off. Windows may ask whether to allow Mabel: choose Allow.',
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

    it('FIRSTRUN-04: a press the PC refuses for want of a primary device (its code) reads who the page is again, so a reset under an open page is claimed', async () => {
        const recheck = vi.fn();
        const pc: Pc = {
            network: OFF,
            refuse: 'Mabel has no primary device yet',
            refuseCode: 'no-primary-device',
            calls: [],
        };
        stubPc(pc);
        const r = render(<ConnectCard pairing={PC} away={0} recheck={recheck} />);
        await settle();
        expect(recheck).not.toHaveBeenCalled();
        r.click(r.button(CONNECT_LABEL));
        await settle();
        expect(recheck).toHaveBeenCalledOnce();
    });

    it('FIRSTRUN-04: any other refusal, even one with the same words, never reads pairing again', async () => {
        const recheck = vi.fn();
        const pc: Pc = {
            network: OFF,
            refuse: 'Mabel has no primary device yet',
            calls: [],
        };
        stubPc(pc);
        const r = render(<ConnectCard pairing={PC} away={0} recheck={recheck} />);
        await settle();
        r.click(r.button(CONNECT_LABEL));
        await settle();
        expect(r.container.querySelector('[role="alert"]')).not.toBeNull();
        expect(recheck).not.toHaveBeenCalled();
    });

    it('FIRSTRUN-04: a page that is not the PC’s own never rechecks, whatever network error it meets', async () => {
        const recheck = vi.fn();
        stubPc({ network: OFF, unreadable: true, calls: [] });
        render(<ConnectCard pairing={PHONE} away={0} recheck={recheck} />);
        await settle();
        stubPc({ network: OFF, refuse: 'x', refuseCode: 'no-primary-device', calls: [] });
        const phone = render(<ConnectCard pairing={PHONE} away={0} recheck={recheck} />);
        await settle();
        phone.unmount();
        expect(recheck).not.toHaveBeenCalled();
    });

    it('FIRSTRUN-04: with a device already paired, the empty page told of the tray’s ask shows the whole card and why a turn-on was refused', async () => {
        const paired: PairingView = {
            ...PC,
            devices: [{ id: 'd', main: true, name: 'Phone', lastSeen: 1, connected: false }],
        };
        stubPc({ network: OFF, calls: [] });
        const quiet = render(<NoGameSteps pairing={paired} away={0} />);
        await settle();
        expect(quiet.container.querySelector('.connect-small')).not.toBeNull();
        quiet.unmount();
        stubPc({
            network: OFF,
            asked: true,
            askProblem: 'Mabel couldn’t make its https certificate',
            calls: [],
        });
        const told = render(
            <CardAskProvider>
                <NoGameSteps pairing={paired} away={0} />
            </CardAskProvider>,
        );
        await settle();
        expect(told.container.querySelector('.connect-small')).toBeNull();
        expect(told.container.querySelector('.connect-card [role="alert"]')?.textContent).toBe(
            'Mabel couldn’t make its https certificate',
        );
    });
});

describe('the tray’s refusal goes stale (FIRSTRUN-04)', () => {
    const TOLD = 'Mabel couldn’t make its https certificate';

    it('FIRSTRUN-04: what the tray met shows while the network is off, and not once a later press worked', async () => {
        stubPc({ network: OFF, calls: [] });
        const r = render(<ConnectCard pairing={PC} away={0} told={TOLD} />);
        await settle();
        expect(said(r)).toContain(TOLD);
        r.click(r.button(CONNECT_LABEL));
        await settle();
        expect(said(r)).not.toContain(TOLD);
        expect(r.container.querySelector('.connect-code')).not.toBeNull();
    });

    it('FIRSTRUN-04: a later press that is refused shows its own words, not the tray’s', async () => {
        stubPc({ network: OFF, refuse: 'the port is taken', calls: [] });
        const r = render(<ConnectCard pairing={PC} away={0} told={TOLD} />);
        await settle();
        r.click(r.button(CONNECT_LABEL));
        await settle();
        expect(said(r)).toContain('the port is taken');
        expect(said(r)).not.toContain(TOLD);
    });
});

describe('the card is a named extra of the no-game page (SHELL-57)', () => {
    it('SHELL-57: the card, whole or as the small button, is one element marked data-connect-card, which tools/ui-check-no-game.mjs counts apart', async () => {
        stubPc({ network: OFF, calls: [] });
        const whole = render(<ConnectCard pairing={PC} away={0} />);
        await settle();
        expect(whole.container.querySelectorAll('[data-connect-card]')).toHaveLength(1);
        expect(whole.container.firstElementChild?.hasAttribute('data-connect-card')).toBe(true);
        whole.unmount();
        const paired: PairingView = {
            ...PC,
            devices: [{ id: 'd', main: true, name: 'Phone', lastSeen: 1, connected: false }],
        };
        const small = render(<ConnectCard pairing={paired} away={0} />);
        await settle();
        expect(small.container.firstElementChild?.hasAttribute('data-connect-card')).toBe(true);
    });
});

describe('the ask is spent (FIRSTRUN-04)', () => {
    const shellOf2 = (stream: 'streaming' | 'not-streaming') => (
        <ShellWithAsk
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
            mayChange
            pairing={PC}
            hold={false}
            readAway={null}
            onReadAway={() => undefined}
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

    /* the fake timers stand in for the minute; the fetches answer without a timer */
    const flush = () =>
        act(async () => {
            for (let i = 0; i < 5; i++) await Promise.resolve();
        });

    it('FIRSTRUN-04: a card not yet shown is stopped at the end of the minute: a game that starts later is not met with it', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            stubPc({ network: ON, asked: true, calls: [] });
            /* asked while no game was there to show it over: the link is still coming up */
            const r = render(<Banner stream="unknown" />);
            await flush();
            expect(r.container.querySelector('.connect-modal')).toBeNull();
            act(() => {
                vi.advanceTimersByTime(CARD_ASKED_FOR_MS + 1);
            });
            r.rerender(<Banner stream="streaming" />);
            await flush();
            expect(r.container.querySelector('.connect-modal')).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('FIRSTRUN-04: a card that is up stays up past the minute (the certificate steps take longer); only Close, Done, Escape, a press outside or the game stopping ends it', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            stubPc({ network: ON, asked: true, calls: [] });
            const r = render(<Banner stream="streaming" />);
            await flush();
            expect(r.container.querySelector('.connect-modal')).not.toBeNull();
            act(() => {
                vi.advanceTimersByTime(CARD_ASKED_FOR_MS * 3);
            });
            expect(r.container.querySelector('.connect-modal')).not.toBeNull();
            /* the game stopping ends it */
            r.rerender(<Banner stream="not-streaming" />);
            await flush();
            expect(r.container.querySelector('.connect-modal')).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('FIRSTRUN-04: Escape and a press outside close it', async () => {
        stubPc({ network: ON, asked: true, calls: [] });
        const r = render(<Banner stream="streaming" />);
        await settle();
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        });
        expect(r.container.querySelector('.connect-modal')).toBeNull();
        const again = render(<Banner stream="streaming" />);
        await settle();
        const backdrop = again.container.querySelector<HTMLElement>('.settings-backdrop');
        act(() => backdrop?.click());
        expect(again.container.querySelector('.connect-modal')).toBeNull();
    });

    it('FIRSTRUN-04: a refusal the PC met on the tray’s press is shown, over the empty page too', async () => {
        stubPc({
            network: OFF,
            asked: true,
            askProblem: 'Mabel couldn’t make its https certificate',
            calls: [],
        });
        const r = render(shellOf2('streaming'));
        await settle();
        expect(r.container.querySelector('.connect-modal [role="alert"]')?.textContent).toBe(
            'Mabel couldn’t make its https certificate',
        );
    });
});

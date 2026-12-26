import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NetworkAccessResponse, PairingView } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import { ShellBanners } from '../banners/ShellBanners.js';
import type { AppModel } from '../hooks/useAppModel.js';
import { NoGameSteps } from '../banners/NoGameSteps.js';
import {
    CONNECT_AFTER,
    CONNECT_BEFORE,
    CONNECT_ELSEWHERE,
    CONNECT_JOINED,
    CONNECT_KEPT,
    CONNECT_LABEL,
    ConnectCard,
} from './ConnectCard.js';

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
    calls: Array<{ method: string; url: string; body: string }>;
}
function stubPc(pc: Pc) {
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            const method = init?.method ?? 'GET';
            pc.calls.push({ method, url, body: typeof init?.body === 'string' ? init.body : '' });
            if (url === '/api/connect-card')
                return Promise.resolve(Response.json({ asked: pc.asked ?? false }));
            if (url === '/api/network' && method === 'POST') {
                if (pc.refuse !== undefined)
                    return Promise.resolve(Response.json({ error: pc.refuse }, { status: 500 }));
                pc.network = ON;
            }
            return Promise.resolve(Response.json(pc.network));
        }),
    );
}
const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));
const said = (r: { text: () => string }) => r.text().replace(/\s+/g, ' ').replace(/'/g, '’');

afterEach(() => vi.unstubAllGlobals());

async function card(pc: Pc, pairing: PairingView | null = PC, screens = 1) {
    const view = pairing ?? undefined;
    stubPc(pc);
    const r = render(<ConnectCard pairing={view} screens={screens} />);
    await settle();
    return { r, screens: (n: number) => r.rerender(<ConnectCard pairing={view} screens={n} />) };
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
    it('FIRSTRUN-06: has no button and is told the PC does it', async () => {
        const { r } = await card({ network: { ...OFF, here: false }, calls: [] }, PHONE);
        expect(said(r)).toContain(CONNECT_ELSEWHERE.replace(/'/g, '’'));
        expect(r.container.querySelector('button')).toBeNull();
    });

    it('FIRSTRUN-06: on a network that is on already it shows nothing, as it has been let in', async () => {
        const { r } = await card({ network: { ...ON, here: false }, calls: [] }, PHONE);
        expect(r.container.querySelector('.connect-card')).toBeNull();
    });
});

describe('a device connecting', () => {
    it('FIRSTRUN-08: says “A device connected.” when another screen opens, and stays with a Done button, naming no one', async () => {
        const { r, screens } = await card({ network: ON, calls: [] }, PC, 1);
        expect(said(r)).not.toContain(CONNECT_JOINED);
        expect(r.button('Done')).toBeUndefined();
        screens(2);
        expect(r.container.querySelector('[role="status"]')?.textContent).toBe(CONNECT_JOINED);
        expect(r.container.querySelector('.share-qr')).not.toBeNull();
        r.click(r.button('Done'));
        expect(r.container.querySelector('.connect-card')).toBeNull();
    });

    it('FIRSTRUN-08: a screen that was open before the code came up is not a device that connected', async () => {
        const { r } = await card({ network: ON, calls: [] }, PC, 3);
        expect(said(r)).not.toContain(CONNECT_JOINED);
    });
});

describe('where the page shows it', () => {
    it('FIRSTRUN-01: the empty page the install opens holds the card, beside its steps', async () => {
        stubPc({ network: OFF, calls: [] });
        const r = render(<NoGameSteps lastPlayed={null} pairing={PC} screens={1} />);
        await settle();
        expect(r.container.querySelector('.no-game-steps .connect-card')).not.toBeNull();
    });

    const shell = (streaming: boolean, pairing: PairingView | undefined = PC) => {
        const m = {
            prefs: { spoilers: { startLevel: 'found', games: {} } },
            live: {
                consent: null,
                unsupportedGame: null,
                isGameRunning: streaming,
                connStatus: 'live',
                pageIsStale: false,
                readingStopped: null,
                gameId: null,
                connectedClients: 1,
            },
            shell: { openPlugin: vi.fn(), openProblem: vi.fn() },
            pairingLink: { refused: null, dismiss: vi.fn() },
            packLoad: { error: null, pack: null, loading: false },
            assetProblems: [],
        } as unknown as AppModel;
        return render(
            <ShellBanners
                m={m}
                stream={streaming ? 'streaming' : 'not-streaming'}
                lastPlayed={null}
                mayChange
                pairing={pairing}
            />,
        );
    };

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

import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NetworkAccessResponse } from '@mabelguide/sdk';
import { NoGameQuestions } from '../banners/NoGameQuestions.js';
import { GAMES_LIST_URL } from '../settings/appConfig.js';
import { render } from '../testing/render.js';
import { AUTHORITY, NETWORK_OFF, NETWORK_ON } from '../testing/shareNetwork.js';
import {
    ANDROID_QUESTION,
    CONNECT_QUESTION,
    HelpPage,
    MAPS_QUESTION,
    NO_SHOW_QUESTION,
    PRIMARY_QUESTION,
    SENDS_QUESTION,
    SETUP_QUESTION,
    STUCK_QUESTION,
    UNSAFE_QUESTION,
    WIFI_QUESTION,
} from './HelpPage.js';
import { NetworkProvider } from './NetworkSwitch.js';

/* Settings → Help (docs/specs/settings.md, SETTINGS-846) */

const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)));
const GROUPS = {
    'Your games': [SETUP_QUESTION, NO_SHOW_QUESTION, MAPS_QUESTION],
    'Sharing with other devices': [
        CONNECT_QUESTION,
        UNSAFE_QUESTION,
        ANDROID_QUESTION,
        WIFI_QUESTION,
        PRIMARY_QUESTION,
    ],
    'Anything else': [SENDS_QUESTION, STUCK_QUESTION],
};

/** Help as the PC's answer to `GET /api/network` leaves it; null for a PC that never answers. */
async function help(network: NetworkAccessResponse | null, open: string | null = null) {
    vi.stubGlobal(
        'fetch',
        vi.fn(() =>
            network === null
                ? new Promise<Response>(() => undefined)
                : Promise.resolve(Response.json(network)),
        ),
    );
    const r = render(
        <NetworkProvider told={null}>
            <HelpPage open={open === null ? null : WIFI_QUESTION} />
        </NetworkProvider>,
    );
    document.body.append(r.container);
    await settle();
    const answer = (question: string) => {
        const button = r.button(question);
        if (button?.getAttribute('aria-expanded') === 'false') r.click(button);
        return (r.container.querySelector('.unpaired-answer')?.textContent ?? '').replace(
            /\s+/g,
            ' ',
        );
    };
    const opened = () =>
        [...r.container.querySelectorAll('[aria-expanded="true"]')].map(b => b.textContent);
    return { ...r, answer, opened };
}

afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    window.location.hash = '';
});

describe('Help (SETTINGS-846)', () => {
    it('SETTINGS-846: has its questions under their three titles, closed, and answers one at a time on the whole page', async () => {
        const r = await help(NETWORK_ON);
        const groups = [...r.container.querySelectorAll('.settings-group')].map(g => [
            g.querySelector('h3')?.textContent,
            [...g.querySelectorAll('.unpaired-question')].map(b => b.textContent),
        ]);
        expect(groups).toEqual(Object.entries(GROUPS));
        expect(r.opened()).toEqual([]);
        r.click(r.button(CONNECT_QUESTION));
        expect(r.opened()).toEqual([CONNECT_QUESTION]);
        /* one in another group closes it too */
        r.click(r.button(SENDS_QUESTION));
        expect(r.opened()).toEqual([SENDS_QUESTION]);
        r.click(r.button(PRIMARY_QUESTION));
        expect(r.opened()).toEqual([PRIMARY_QUESTION]);
        expect(r.container.querySelectorAll('.unpaired-answer')).toHaveLength(1);
        r.click(r.button(PRIMARY_QUESTION));
        expect(r.opened()).toEqual([]);
    });

    it('SETTINGS-901: how to set up a game, and where to ask, are the no-game page’s own answers', async () => {
        /* as drawn, but for the name that keeps each switch's radio buttons together on its page */
        const drawnIn = (root: HTMLElement, answer: string) =>
            root.querySelector(answer)?.innerHTML.replace(/ name="[^"]+-choice"/g, '');
        for (const pcOs of ['windows', 'other'] as const) {
            const network = { ...NETWORK_ON, pcOs, windowsGames: true };
            const r = await help(network);
            const page = render(<NoGameQuestions pc={network} />);
            for (const question of [SETUP_QUESTION, STUCK_QUESTION]) {
                page.click(page.button(question));
                const theirs = drawnIn(page.container, '.no-game-q-body');
                r.answer(question);
                expect(theirs).toBeTruthy();
                expect(drawnIn(r.container, '.unpaired-answer .no-game-q-body')).toBe(theirs);
            }
        }
    });

    it('SETTINGS-902: a game that doesn’t show up: the list, the disc, a Never, and only off Windows a restart', async () => {
        const r = await help({ ...NETWORK_ON, pcOs: 'other' });
        const said = r.answer(NO_SHOW_QUESTION);
        for (const part of [
            'games list',
            '.chd and .rvz',
            'Pressed Not now? Start the game again to be asked',
            'Remove permissions',
            'start it again',
        ])
            expect(said).toContain(part);
        expect(r.container.querySelectorAll('.unpaired-answer li')).toHaveLength(5);
        const link = r.container.querySelector('.unpaired-answer a');
        expect(link?.getAttribute('href')).toBe(GAMES_LIST_URL);
        expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
        r.click(r.button('Open Permissions'));
        expect(window.location.hash).toBe('#settings/permissions');
        for (const network of [NETWORK_ON, null]) {
            const other = (await help(network)).answer(NO_SHOW_QUESTION);
            expect(other).toContain('.chd');
            expect(other).not.toContain('start it again');
        }
    });

    it('SETTINGS-903: maps: built once from the player’s copy, where after a Not now, and where Mabel looked', async () => {
        const r = await help(NETWORK_ON);
        const said = r.answer(MAPS_QUESTION);
        for (const part of [
            'your own copy',
            'Build maps',
            'keep playing',
            'Not now',
            'Mabel looked',
        ])
            expect(said).toContain(part);
        r.click(r.button('Open Supported games'));
        expect(window.location.hash).toBe('#settings/games');
    });

    it('SETTINGS-904: what Mabel reads and sends, in four lines', async () => {
        const r = await help(NETWORK_ON);
        const said = r.answer(SENDS_QUESTION);
        for (const part of [
            'never changes the game or your saves',
            'No account and no tracking',
            'to the AI you chose',
            'only when you send it',
            'It goes online for plugins, updates, files plugins need and guide sites you add',
        ])
            expect(said).toContain(part);
        expect(r.container.querySelectorAll('.unpaired-answer li')).toHaveLength(4);
    });

    it('SETTINGS-846: from the i, the Wi-Fi question is open and in view', async () => {
        const seen = vi.fn();
        Element.prototype.scrollIntoView = seen;
        const r = await help(NETWORK_ON, WIFI_QUESTION);
        expect(r.opened()).toEqual([WIFI_QUESTION]);
        expect(seen).toHaveBeenCalled();
    });

    it('SETTINGS-846: answers before the PC does, and leaves out only what needs its word', async () => {
        const r = await help(null);
        const wifi = r.answer(WIFI_QUESTION);
        expect(wifi).toContain('Turn the switch off there');
        expect(wifi).toContain('Only devices you pair can see your game');
        expect(wifi).not.toContain('disconnects');
        expect(r.answer(UNSAFE_QUESTION)).not.toContain('compare');
    });

    it('PAIRING-146: a warning is passed only on Mabel’s own page at the PC’s own address, and why, on every page, in five lines', async () => {
        for (const network of [null, NETWORK_ON, { ...NETWORK_ON, here: false, fixed: true }]) {
            const r = await help(network);
            const said = r.answer(UNSAFE_QUESTION);
            for (const part of [
                'Expected on Mabel’s own page only: your PC makes its own certificate',
                'Go on only if you scanned the code on your own PC, on your own Wi-Fi, and the address is the one under that code. Anywhere else, don’t',
                'Proceed. The device then can’t check it’s really your PC',
                'iPhone and iPad install the certificate instead',
            ])
                expect(said).toContain(part);
            /* the limits come before the way past */
            expect(said.indexOf('Anywhere else, don’t')).toBeLessThan(said.indexOf('Proceed'));
            expect(r.container.querySelectorAll('.unpaired-answer li')).toHaveLength(5);
        }
    });

    it('PAIRING-21, PAIRING-146: stops only a device that installed the certificate at a later warning', async () => {
        const r = await help(NETWORK_ON);
        expect(r.answer(UNSAFE_QUESTION)).toContain(
            'Installed it, and warned about it again later? Don’t go on',
        );
        expect(r.answer(WIFI_QUESTION)).not.toContain('certificate');
    });

    it('PAIRING-21, PAIRING-147: Android’s refusal is expected, then the way that works, and what the certificate gives away', async () => {
        const said = (await help(NETWORK_ON)).answer(ANDROID_QUESTION);
        expect(said).toMatch(
            /^That’s expected: it is installed from the phone’s own Settings.*search for “CA certificate”, tap Install anyway and choose the file you downloaded from Mabel’s page, on your own Wi-Fi/,
        );
        expect(said).toContain(
            'Install it only on your own devices: a device that has it trusts any site this PC signs for',
        );
    });

    it('SETTINGS-846: a code that fails is answered truly on a device that has no Add a device', async () => {
        const phone = await help({ ...NETWORK_ON, here: false });
        expect(phone.answer(CONNECT_QUESTION)).toContain(
            'Press Add a device again, on the PC or the primary device, for a new one',
        );
    });

    it("PAIRING-20, SETTINGS-846: the certificate to compare is on the PC's own page only, while devices may connect", async () => {
        const pc = await help({ ...NETWORK_ON, authority: AUTHORITY });
        expect(pc.answer(UNSAFE_QUESTION)).toContain(AUTHORITY.fingerprint);
        expect(pc.answer(UNSAFE_QUESTION)).toContain('2046-12-13');
        /* a line of its own under the five */
        const under = pc.container.querySelector('.unpaired-answer ul + p');
        expect(under?.textContent).toContain(AUTHORITY.fingerprint);
        /* Android's answer points to it there, and nowhere else */
        const pointer = `compare the line under “${UNSAFE_QUESTION}”`;
        expect(pc.answer(ANDROID_QUESTION)).toContain(pointer);
        for (const view of [NETWORK_ON, NETWORK_OFF]) {
            const r = await help(view);
            expect(r.answer(UNSAFE_QUESTION)).not.toContain('compare');
            expect(r.answer(ANDROID_QUESTION)).not.toContain('compare');
        }
    });

    it('NETWORK-04, NETWORK-14, SETTINGS-846: says turning it off disconnects the device in hand, and nothing false of a switch the PC keeps', async () => {
        const phone = await help({ ...NETWORK_ON, here: false });
        expect(phone.answer(WIFI_QUESTION)).toContain(
            'Turning it off disconnects this device too: only the PC can turn it back on',
        );
        const pc = await help(NETWORK_ON);
        expect(pc.answer(WIFI_QUESTION)).not.toContain('disconnects');
        const kept = await help({ ...NETWORK_ON, here: false, fixed: true });
        expect(kept.answer(WIFI_QUESTION)).toContain('This PC keeps sharing on');
        expect(kept.answer(WIFI_QUESTION)).not.toMatch(/Turn the switch off|disconnects/);
    });

    it('NETWORK-13, SETTINGS-846: It won’t connect names what to check, and Windows’ question only on Windows', async () => {
        const windows = await help(NETWORK_ON);
        const said = windows.answer(CONNECT_QUESTION);
        for (const part of ['same Wi-Fi', 'VPN', 'choose Allow', 'certificate', 'Add a device'])
            expect(said).toContain(part);
        const other = await help({ ...NETWORK_ON, pcOs: 'other' });
        expect(other.answer(CONNECT_QUESTION)).not.toContain('Windows');
    });
});

import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@mabelguide/sdk';
import { OFFER_AGAIN_MS, RESTART_WAIT_MS } from '../hooks/useRestart.js';
import type { ConnStatus } from '../session/liveMessages.js';
import { heldPc } from '../testing/heldPc.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { DangerZone, RESET_ELSEWHERE } from './DangerZone.js';
import { NOT_BACK, NOT_RESTARTED, RESTART_GOES, RESTART_STAYS, RESTARTING } from './RestartRow.js';

/* Settings → Danger zone → Restart Mabel (STEAMENTRY-10, 32), with the PC's answers held. */

const PC: PairingView = { asker: 'pc', devices: [], pending: [], main: 'pc' };
const PRIMARY: PairingView = { asker: 'primary', name: 'iPad', devices: [], pending: [] };
const PAIRED: PairingView = { asker: 'paired', name: 'iPad · Safari', hasMain: true };
const ROW = 'Restart Mabel';

let pc: ReturnType<typeof heldPc>;
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    pc = heldPc();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

async function zone(view: PairingView = PRIMARY, offered = true) {
    const page = (connStatus: ConnStatus) => (
        <DangerZone connStatus={connStatus} pairing={pairingApi({ view })} />
    );
    const s = render(page('live'), { attached: true });
    await pc.last('GET /api/restart').answer({ offered });
    const rows = () => [...s.container.querySelectorAll<HTMLButtonElement>('button.settings-row')];
    const button = (name: string) => {
        const found = [...document.querySelectorAll('button')].find(b => b.textContent === name);
        if (!found) throw new Error(`no button "${name}"`);
        return found;
    };
    return {
        rows,
        row: () => rows().find(r => r.textContent === ROW),
        link: (status: ConnStatus) => s.rerender(page(status)),
        press: (name: string) => act(() => button(name).click()),
        button,
        popup: () => document.querySelector('[role="dialog"]')?.textContent ?? null,
        text: () => s.text(),
    };
}
const pass = (ms: number) =>
    act(() => {
        vi.advanceTimersByTime(ms);
    });
const posts = () => pc.count('POST /api/restart');

describe('STEAMENTRY-10: the row', () => {
    it.each([
        ['the PC', PC],
        ['the primary device', PRIMARY],
    ])('STEAMENTRY-10: comes first and opens its popup on %s', async (_who, view) => {
        const s = await zone(view);
        expect(s.rows()[0]?.textContent).toBe(ROW);
        act(() => s.row()?.click());
        expect(s.popup()).toContain(RESTART_GOES);
        expect(s.popup()).toContain(RESTART_STAYS);
        expect(document.activeElement).toBe(s.button('Cancel'));
        expect(posts()).toBe(0);
        s.press('Cancel');
        expect(s.popup()).toBeNull();
        expect(posts()).toBe(0);
    });

    it('STEAMENTRY-10: is greyed on another paired device, where a press says who may', async () => {
        const s = await zone(PAIRED);
        expect(s.row()?.getAttribute('aria-disabled')).toBe('true');
        act(() => s.row()?.click());
        expect(s.popup()).toBeNull();
        expect(s.text()).toContain(RESET_ELSEWHERE);
        expect(posts()).toBe(0);
    });

    it('SETTINGS-421: is there though the first answer was lost, and is asked for once more only', async () => {
        const page = <DangerZone connStatus="live" pairing={pairingApi({ view: PC })} />;
        const s = render(page, { attached: true });
        await pc.last('GET /api/restart').drop();
        expect(s.button(ROW)).toBeUndefined();
        pass(OFFER_AGAIN_MS);
        expect(pc.count('GET /api/restart')).toBe(2);
        await pc.last('GET /api/restart').answer({ offered: true });
        expect(s.button(ROW)).toBeDefined();

        const t = render(page, { attached: true });
        await pc.last('GET /api/restart').drop();
        pass(OFFER_AGAIN_MS);
        await pc.last('GET /api/restart').drop();
        pass(RESTART_WAIT_MS);
        expect(pc.count('GET /api/restart')).toBe(4);
        expect(t.button(ROW)).toBeUndefined();
    });

    it('SETTINGS-421: isn’t there where nothing starts Mabel again', async () => {
        const s = await zone(PC, false);
        expect(s.row()).toBeUndefined();
        expect(s.rows().length).toBeGreaterThan(0);
    });
});

describe('STEAMENTRY-32: after the press', () => {
    async function pressed() {
        const s = await zone();
        act(() => s.row()?.click());
        s.press('Restart');
        return s;
    }

    it('STEAMENTRY-32: waits for the connection to close and open again, and only then is done', async () => {
        const s = await pressed();
        expect(s.button('Restarting…').disabled).toBe(true);
        expect(pc.last('POST /api/restart').body).toBe('{}');
        await pc.last('POST /api/restart').answer({ restarting: true });
        expect(s.popup()).toContain(RESTARTING);
        /* still the old connection */
        s.link('live');
        expect(s.popup()).toContain(RESTARTING);
        s.link('offline');
        s.link('connecting');
        expect(s.popup()).toContain(RESTARTING);
        s.link('live');
        expect(s.popup()).toBeNull();
        pass(RESTART_WAIT_MS);
        expect(s.popup()).toBeNull();
        expect(posts()).toBe(1);
    });

    it('STEAMENTRY-32: says so after a minute, and goes away when Mabel comes back after all', async () => {
        const s = await pressed();
        await pc.last('POST /api/restart').answer({ restarting: true });
        s.link('offline');
        pass(RESTART_WAIT_MS - 1);
        expect(s.popup()).toContain(RESTARTING);
        pass(1);
        expect(s.popup()).toContain(NOT_BACK);
        s.link('live');
        expect(s.popup()).toBeNull();
    });

    it('STEAMENTRY-32: says it never stopped when the connection stayed', async () => {
        const s = await pressed();
        await pc.last('POST /api/restart').answer({ restarting: true });
        pass(RESTART_WAIT_MS);
        expect(s.popup()).toContain(NOT_RESTARTED);
    });

    it('STEAMENTRY-32: a connection that closed before the answer came counts, and so does a lost answer', async () => {
        const s = await pressed();
        s.link('offline');
        await pc.last('POST /api/restart').drop();
        expect(s.popup()).toContain(RESTARTING);
        s.link('live');
        expect(s.popup()).toBeNull();
    });

    it('STEAMENTRY-32: a connection lost and back before the press is not Mabel’s restart', async () => {
        const s = await zone();
        s.link('offline');
        s.link('live');
        act(() => s.row()?.click());
        s.press('Restart');
        await pc.last('POST /api/restart').answer({ restarting: true });
        expect(s.popup()).toContain(RESTARTING);
    });

    it('STEAMENTRY-32: pressed while the connection is down, its return is Mabel’s', async () => {
        const s = await zone();
        s.link('offline');
        act(() => s.row()?.click());
        s.press('Restart');
        await pc.last('POST /api/restart').answer({ restarting: true });
        expect(s.popup()).toContain(RESTARTING);
        s.link('live');
        expect(s.popup()).toBeNull();
    });

    it('STEAMENTRY-31: a refusal is said in the PC’s words, and the next press may ask again', async () => {
        const s = await pressed();
        await pc.last('POST /api/restart').answer({ error: 'Mabel has only just started.' }, 409);
        expect(s.popup()).toContain('Mabel has only just started.');
        s.press('Restart');
        expect(posts()).toBe(2);
    });

    it('STEAMENTRY-32: closed while it restarts, nothing opens by itself, and the row shows it again', async () => {
        const s = await pressed();
        await pc.last('POST /api/restart').answer({ restarting: true });
        s.press('Close');
        s.link('offline');
        pass(RESTART_WAIT_MS);
        expect(s.popup()).toBeNull();
        act(() => s.row()?.click());
        expect(s.popup()).toContain(NOT_BACK);
    });

    it('STEAMENTRY-32: a refusal that comes after Cancel is not shown, then or later', async () => {
        const s = await pressed();
        s.press('Cancel');
        await pc.last('POST /api/restart').answer({ error: 'too soon' }, 409);
        expect(s.popup()).toBeNull();
        act(() => s.row()?.click());
        expect(s.popup()).toContain(RESTART_GOES);
        expect(s.popup()).not.toContain('too soon');
    });
});

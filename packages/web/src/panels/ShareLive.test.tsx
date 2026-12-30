import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@mabelguide/sdk';
import { usePairing } from '../hooks/usePairing.js';
import { useShareStep } from '../hooks/useShareStep.js';
import { heldPc } from '../testing/heldPc.js';
import { render } from '../testing/render.js';
import { NETWORK_ON } from '../testing/shareNetwork.js';
import { SharePage } from './SharePage.js';

/* Share on the page's own pairing, with a PC that answers when the test says: what is on the
 * screen through a lost answer, a demotion and a code's end (docs/specs/pairing.md, PAIRING-40, 141) */

const READ = 'GET /api/pairing';
const ADD = 'POST /api/pairing/add';
const POLL_MS = 5000;
const CODE = {
    id: 'c1',
    link: 'https://chimeraos.local:4310/#pair=AAAAAAAAAAAAAAAAAAAAAA',
    shortCode: '1234 5678',
    landingLink: 'http://chimeraos.local:4310/',
    expiresInS: 900,
};
const primary = (leftS: number | null = null): PairingView => ({
    asker: 'primary',
    name: 'iPhone · Safari',
    devices: [{ id: 'd1', name: 'iPhone · Safari', lastSeen: 0, connected: true, main: true }],
    pending: leftS === null ? [] : [{ id: 'c1', expiresInS: leftS }],
});

function Page() {
    const { step, go } = useShareStep();
    const pairing = usePairing('live', 0);
    return (
        <SharePage
            disc={null}
            network={{ view: NETWORK_ON, error: null }}
            setNetwork={() => undefined}
            step={step}
            goStep={go}
            pairing={pairing}
        />
    );
}

async function open() {
    const held = heldPc();
    const r = render(<Page />);
    document.body.append(r.container);
    await held.last(READ).answer(primary());
    const poll = async (view: PairingView) => {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(POLL_MS);
        });
        await held.last(READ).answer(view);
    };
    return { ...r, ...held, poll };
}
const addPage = async () => {
    const r = await open();
    r.click(r.button('Add a device'));
    await r.last(ADD).answer(CODE);
    await r.last(READ).answer(primary(900));
    expect(r.container.querySelector('.add-view')).not.toBeNull();
    return r;
};
/* the browser goes a step back after the call that asked for it */
const steppedBack = () =>
    act(async () => {
        await vi.waitFor(() => expect(window.location.hash).toBe('#settings/share'));
        await new Promise(done => setImmediate(done));
    });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance', 'Date'] });
    window.location.hash = '#settings/share';
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    window.location.hash = '';
});

describe('a button that waits for the PC (PAIRING-141)', () => {
    it('PAIRING-141: Add a device says so, takes no press meanwhile, and keeps the focus', async () => {
        const r = await open();
        const button = r.button('Add a device');
        act(() => button?.focus());
        r.click(button);
        expect(button?.textContent).toBe('Making a code…');
        expect(button?.getAttribute('aria-busy')).toBe('true');
        expect(document.activeElement).toBe(button);
        r.click(button);
        expect(r.count(ADD)).toBe(1);
        await r.last(ADD).answer({ error: 'Too many codes are waiting.' }, 409);
        expect(button?.textContent).toBe('Add a device');
        expect(button?.hasAttribute('aria-busy')).toBe(false);
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe(
            'Too many codes are waiting.',
        );
        r.unmount();
    });

    it('PAIRING-142: so does Make a new code', async () => {
        const r = await addPage();
        await r.poll({
            asker: 'primary',
            name: 'iPhone · Safari',
            devices: [],
            pending: [{ id: 'c1', expiresInS: 600, typedUsedUp: true }],
        });
        const button = r.button('Make a new code');
        r.click(button);
        expect(button?.textContent).toBe('Making a code…');
        expect(button?.getAttribute('aria-busy')).toBe('true');
        r.unmount();
    });
});

describe('Cancel on a waiting code (PAIRING-143)', () => {
    const CANCEL = 'POST /api/pairing/cancel';
    const twoWaiting = (ids: string[]): PairingView => ({
        asker: 'primary',
        name: 'iPhone · Safari',
        devices: [{ id: 'd1', name: 'iPhone · Safari', lastSeen: 0, connected: true, main: true }],
        pending: ids.map(id => ({ id, expiresInS: 600 })),
    });
    const cancelNth = async (r: Awaited<ReturnType<typeof open>>, n: number) => {
        const button = r.container.querySelectorAll<HTMLElement>('.share-waiting button')[n];
        act(() => button?.focus());
        r.click(button);
        await act(() => Promise.resolve());
    };
    const byKey = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));

    it('PAIRING-143: by a key, the focus goes to the control above the row that went, never back to the top', async () => {
        const r = await open();
        await r.poll(twoWaiting(['c1', 'c2']));
        act(() => void byKey());
        await cancelNth(r, 1);
        await r.last(CANCEL).answer(twoWaiting(['c1']));
        expect(document.activeElement?.textContent).toBe('Cancel');
        await cancelNth(r, 0);
        await r.last(CANCEL).answer(twoWaiting([]));
        expect(document.activeElement).toBe(r.container.querySelector('button.device-row'));
    });

    it.each([
        ['the first pressed is answered first', false],
        ['both rows go at once', true],
    ])('PAIRING-143: two cancelled quickly leave the focus on the page: %s', async (_, atOnce) => {
        const r = await open();
        await r.poll(twoWaiting(['c1', 'c2']));
        act(() => void byKey());
        await cancelNth(r, atOnce ? 0 : 1);
        const first = r.last(CANCEL);
        await cancelNth(r, atOnce ? 1 : 0);
        if (!atOnce) await first.answer(twoWaiting(['c1']));
        await r.last(CANCEL).answer(twoWaiting([]));
        /* the second began before the first was answered, so the page asks who is paired again */
        if (!atOnce) await r.last(READ).answer(twoWaiting([]));
        expect(document.activeElement).toBe(r.container.querySelector('button.device-row'));
        r.unmount();
    });

    it('PAIRING-143: with no device yet, it goes to Add a device', async () => {
        const r = await open();
        const none = (ids: string[]): PairingView => ({
            asker: 'pc',
            main: 'device',
            devices: [],
            pending: ids.map(id => ({ id, expiresInS: 600 })),
        });
        await r.poll(none(['c1']));
        act(() => void byKey());
        await cancelNth(r, 0);
        await r.last(CANCEL).answer(none([]));
        expect(document.activeElement).toBe(r.button('Add a device'));
    });

    it('PAIRING-143: a finger’s press moves no focus', async () => {
        const r = await open();
        await r.poll(twoWaiting(['c1']));
        act(() => void byKey());
        act(() => void window.dispatchEvent(new Event('pointerdown')));
        await cancelNth(r, 0);
        await r.last(CANCEL).answer(twoWaiting([]));
        expect(document.activeElement).toBe(document.body);
    });
});

describe('Share while the PC answers late or not at all', () => {
    it('PAIRING-40, SETTINGS-845: a name half typed is still there after a poll that got no answer', async () => {
        const r = await open();
        r.click(r.container.querySelector<HTMLButtonElement>('.device-row') ?? undefined);
        r.click(r.button('Rename'));
        const field = r.container.querySelector('input');
        if (field === null) throw new Error('no name field');
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
                field,
                'Joshua’s iPh',
            );
            field.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(POLL_MS);
        });
        await r.last(READ).drop();
        expect(r.container.querySelector('input')).toBe(field);
        expect(field.value).toBe('Joshua’s iPh');
        await r.poll(primary());
        expect(r.container.querySelector('input')).toBe(field);
        r.unmount();
    });

    it('PAIRING-141: a device made an ordinary one while its code is up loses the page', async () => {
        const r = await addPage();
        await r.poll({ asker: 'paired', name: 'iPhone · Safari', hasMain: true });
        expect(r.container.querySelector('.add-view')).toBeNull();
        expect(r.text()).not.toContain('5678');
        await steppedBack();
        expect(r.text()).toContain('To add a device, use the primary device or the PC.');
        r.unmount();
    });

    it('PAIRING-141: the page counts the minutes left as the PC does, and Share says once that the code ran out', async () => {
        const r = await addPage();
        expect(r.text()).toContain('Works once, for 15 minutes');
        await r.poll(primary(835));
        expect(r.text()).toContain('Works once, for 14 minutes');
        await r.poll(primary(60));
        expect(r.text()).toContain('Works once, for 1 minute');
        expect(r.text()).not.toContain('1 minutes');
        vi.setSystemTime(Date.now() + 900_000);
        await r.poll(primary());
        await steppedBack();
        expect(r.text()).toContain('That code ran out.');
        r.click(r.button('Add a device'));
        expect(r.text()).not.toContain('That code ran out.');
        r.unmount();
    });

    it('PAIRING-141, SETTINGS-158: Done is the step back to Share, so the next one leaves Share', async () => {
        window.location.hash = '#settings';
        window.location.hash = '#settings/share';
        const steps = window.history.length;
        const r = await addPage();
        expect(window.history.length).toBe(steps + 1);
        r.click(r.button('Done'));
        await steppedBack();
        expect(r.button('Add a device')).toBeDefined();
        await act(async () => {
            window.history.back();
            await vi.waitFor(() => expect(window.location.hash).toBe('#settings'));
        });
        r.unmount();
    });

    it('PAIRING-141: a code that comes once Help was opened, or Share left, opens nothing and is cancelled', async () => {
        for (const go of ['help', 'leave'] as const) {
            window.location.hash = '#settings/share';
            const r = await open();
            r.click(r.button('Add a device'));
            if (go === 'help')
                r.click(r.container.querySelector<HTMLElement>('.share-i') ?? undefined);
            else act(() => r.unmount());
            const hash = window.location.hash;
            await r.last(ADD).answer(CODE);
            expect(window.location.hash).toBe(hash);
            expect(r.last('POST /api/pairing/cancel').body).toBe('{"id":"c1"}');
            if (go === 'help') r.unmount();
        }
    });
});

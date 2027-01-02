import { act, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull } from '@mabelguide/sdk';
import { render } from '../testing/render.js';
import { heldPc } from '../testing/heldPc.js';
import type { Guide } from './guides.js';

/* GUIDES-20: the add box goes with the slot that shows it, and with the game it was opened for. The
 * PC is held, so each test decides when the answer to an add comes. */

const reload = vi.hoisted(() => ({ count: 0 }));
vi.mock('../connection/reload-document.js', () => ({
    reloadDocument: () => {
        reload.count++;
    },
}));
const { GuideAddSlot, GuideInFront } = await import('./GuideSlots.js');
const { useGuideTabs } = await import('./useGuideTabs.js');
type Tabs = ReturnType<typeof useGuideTabs>;

const SITE = 'https://new.example.org';
const SAVED: Guide = { id: 'g1', name: 'g1', url: `${SITE}/g1`, frame: 'allowed', icon: false };

const typeInto = (input: HTMLInputElement, value: string) =>
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
            input,
            value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });

/** The shell's guide parts for one game; `slot` false is the slot off the screen (the stream dropped). */
function Screen(props: { game: string | null; slot: boolean; tabs: { now?: Tabs } }): ReactNode {
    const tabs = useGuideTabs(props.game, 0, '');
    props.tabs.now = tabs;
    return (
        <>
            <button type="button" onClick={() => tabs.setAdding(true)}>
                plus
            </button>
            <GuideInFront guides={tabs} />
            {props.slot && <GuideAddSlot guides={tabs} gameTitle="The Game" />}
        </>
    );
}

async function shown() {
    const pc = heldPc();
    const tabs: { now?: Tabs } = {};
    const screen = (game: string | null, slot: boolean) => (
        <Screen game={game} slot={slot} tabs={tabs} />
    );
    const view = render(screen('oot', true), { attached: true });
    await pc.last('GET /api/guides').answer({ guides: { oot: [], ice: [] }, frameOrigins: [] });
    const address = () => view.container.querySelector<HTMLInputElement>('input[type="url"]');
    const open = () => view.click(view.button('plus'));
    const typeAddress = (value: string) => {
        const input = address();
        guardNotNull(input, 'no add box');
        typeInto(input, value);
    };
    const submit = () =>
        act(() => {
            view.container
                .querySelector('form.guide-add')
                ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });
    const answerAdd = () =>
        pc
            .last('POST /api/guides')
            .answer({ guide: SAVED, guides: { oot: [SAVED], ice: [] }, frameOrigins: [SITE] });
    const guard = () => {
        guardNotNull(tabs.now, 'no shell');
        return tabs.now;
    };
    return { view, screen, address, open, typeAddress, submit, answerAdd, pc, guard };
}

beforeEach(() => {
    reload.count = 0;
    sessionStorage.clear();
});

describe('the add box goes with its slot and its game', () => {
    it('GUIDES-20: an add in flight when the slot leaves the screen only lists the guide', async () => {
        const page = await shown();
        page.open();
        const sent = page.guard().add(`${SITE}/g1`, '');
        page.view.rerender(page.screen('oot', false));
        await page.answerAdd();
        expect(await sent).toBe(false);
        expect(reload.count).toBe(0);
        expect(page.guard().openId).toBeNull();
        expect(sessionStorage).toHaveLength(0);
    });

    it('GUIDES-20: a box open when the slot leaves is closed when the slot returns, an add saved meanwhile only listed', async () => {
        const page = await shown();
        page.open();
        page.typeAddress(`${SITE}/g1`);
        page.submit();
        page.view.rerender(page.screen('oot', false));
        await page.answerAdd();
        page.view.rerender(page.screen('oot', true));
        expect(page.address()).toBeNull();
        expect(page.guard().adding).toBe(false);
        expect(page.guard().openId).toBeNull();
        expect(reload.count).toBe(0);
    });

    it('GUIDES-20: a box open when the game changes is closed, and its add only lists the guide', async () => {
        const page = await shown();
        page.open();
        page.typeAddress(`${SITE}/g1`);
        page.submit();
        page.view.rerender(page.screen('ice', true));
        expect(page.address()).toBeNull();
        await page.answerAdd();
        expect(page.address()).toBeNull();
        expect(page.guard().openId).toBeNull();
        expect(reload.count).toBe(0);
        page.open();
        expect(page.address()?.value).toBe('');
    });

    it('GUIDES-20: a game that comes back after a stop finds no box, and none of the address half typed', async () => {
        const page = await shown();
        page.open();
        page.typeAddress('https://half.exa');
        page.view.rerender(page.screen(null, true));
        page.view.rerender(page.screen('oot', true));
        expect(page.address()).toBeNull();
        page.open();
        expect(page.address()?.value).toBe('');
    });
});

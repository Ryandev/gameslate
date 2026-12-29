import { act, useRef, type ReactElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { padKeys } from '../gamepad/arrowFocus.js';
import { prompt } from '../testing/consent.js';
import { questionData, questionPlugin } from '../testing/buildQuestion.js';
import { pairingApi } from '../testing/pairing.js';
import { ChoiceRows } from './ChoiceRows.js';
import { AiHelpSheet } from './AiHelp.js';
import { BuildQuestion } from './BuildQuestion.js';
import { ReportSheet } from './ProblemReport.js';
import { PairingSection } from './PairingSection.js';
import { ReadQuestion } from './ReadQuestion.js';
import { ShareSheet } from './ShareSheet.js';
import { SettingsPopup } from './SettingsPopup.js';
import { useSettingsInput } from './useSettingsInput.js';
import { questionFor } from './buildQuestionRules.js';

/* STEAMENTRY-03: every question and sheet that can sit over Settings answers Escape and a pad's B
 * itself, and Settings neither goes back nor is left with one pending; the arrows keep to it */

const goes: unknown[] = [];
const shell = vi.fn();
const seeing = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && !ev.defaultPrevented) shell();
};

/** Settings' page as far as input goes: the hook, on a page of one outside button and `children`. */
function Page(props: { children?: ReactNode; place?: 'about' | null }) {
    const ref = useRef<HTMLDivElement>(null);
    useSettingsInput(ref, { place: props.place ?? 'about', later: [], go: p => goes.push(p) });
    return (
        <div ref={ref} className="settings-own settings-page">
            <button type="button">Outside</button>
            {props.children}
        </div>
    );
}

const roots: Array<() => void> = [];
function mount(ui: ReactElement) {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(ui));
    roots.push(() => act(() => root.unmount()));
    return host;
}
const key = (name: string, over: KeyboardEventInit = {}, pad = false) => {
    const ev = new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...over,
    });
    if (pad) padKeys.add(ev);
    (document.activeElement ?? document.body).dispatchEvent(ev);
    return ev;
};
const later = () =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, 5));
    });

beforeEach(() => {
    goes.length = 0;
    shell.mockClear();
    window.addEventListener('keydown', seeing);
});
afterEach(() => {
    window.removeEventListener('keydown', seeing);
    while (roots.length > 0) roots.pop()?.();
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

const notGoingBack = async () => {
    await later();
    expect(goes).toEqual([]);
    expect(shell).not.toHaveBeenCalled();
};

describe('a question over Settings answers its own Escape (STEAMENTRY-03)', () => {
    it('STEAMENTRY-03: Factory reset’s question (an alert dialog) is a modal, opens on No, keeps the arrows inside it and closes on Escape or B, going back nowhere', async () => {
        const host = mount(
            <Page>
                <PairingSection
                    api={pairingApi({
                        view: { asker: 'pc', devices: [], pending: [], main: 'pc' },
                    })}
                />
            </Page>,
        );
        const open = [...host.querySelectorAll('button')].find(
            b => b.textContent === 'Factory reset…',
        );
        act(() => open?.click());
        const dialog = host.querySelector('[role="alertdialog"]');
        expect(dialog?.getAttribute('aria-modal')).toBe('true');
        expect(document.activeElement?.textContent).toBe('No');
        act(() => void key('ArrowDown', {}, true));
        act(() => void key('ArrowUp', {}, true));
        expect(dialog?.contains(document.activeElement)).toBe(true);
        act(() => void key('Escape', {}, true));
        await notGoingBack();
        expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    });

    it.each([
        [
            'the read question',
            () => <ReadQuestion prompt={prompt()} onAnswer={() => Promise.resolve()} />,
        ],
        [
            'the build question',
            () => {
                const found = questionFor({
                    data: questionData(questionPlugin({})),
                    gameId: 'oot',
                    reading: true,
                    consent: null,
                });
                if (found?.kind !== 'ask') throw new Error('not asked');
                const api = {
                    acceptFiles: vi.fn(async () => {}),
                    enableMaps: vi.fn(async () => {}),
                    startJob: vi.fn(async () => {}),
                    buildAnswer: vi.fn(async () => {}),
                    answerFolder: vi.fn(async () => {}),
                    listPlugins: vi.fn(() => Promise.resolve(questionData())),
                };
                return <BuildQuestion facts={found} api={api} />;
            },
        ],
        ['the AI set-up sheet', () => <AiHelpSheet topic="anthropic" onClose={() => {}} />],
        [
            'the share sheet',
            () => <ShareSheet url="https://pc.local/" addressLink={null} onClose={() => {}} />,
        ],
        [
            'the report sheet',
            () => <ReportSheet data={null} onClose={() => {}} onSent={() => {}} />,
        ],
        ['a popup', () => <SettingsPopup kind="notice" title="T" says="S" onCancel={() => {}} />],
    ] as const)(
        'STEAMENTRY-03: %s is never left pending by Escape: the shell does not leave Settings and Settings goes back nowhere',
        async (_n, make) => {
            mount(<Page>{make()}</Page>);
            expect(document.querySelector('[role="dialog"]')).not.toBeNull();
            act(() => void key('Escape', {}, true));
            await notGoingBack();
            act(() => void key('Escape'));
            await notGoingBack();
        },
    );

    it('STEAMENTRY-03: a question that nobody closes on Escape has its own Cancel, Close, No or Done pressed after the others have had the key, and never a Not now', async () => {
        const cancel = vi.fn();
        const notNow = vi.fn();
        mount(
            <Page>
                <div role="dialog" aria-modal="true" aria-label="Q1">
                    <button type="button" onClick={cancel}>
                        Cancel
                    </button>
                </div>
            </Page>,
        );
        act(() => void key('Escape'));
        await later();
        expect(cancel).toHaveBeenCalledOnce();
        document.body.replaceChildren();
        mount(
            <Page>
                <div role="dialog" aria-modal="true" aria-label="Q2">
                    <button type="button" onClick={notNow}>
                        Not now
                    </button>
                </div>
            </Page>,
        );
        act(() => void key('Escape'));
        await later();
        expect(notNow).not.toHaveBeenCalled();
        expect(shell).not.toHaveBeenCalled();
    });
});

describe('the share sheet (STEAMENTRY-03)', () => {
    it('STEAMENTRY-03: opens on Close, keeps the arrows and Tab inside it, and gives the focus back to what opened it', () => {
        const opener = document.createElement('button');
        document.body.append(opener);
        opener.focus();
        const host = mount(
            <Page>
                <ShareSheet url="https://pc.local/" addressLink={null} onClose={() => {}} />
            </Page>,
        );
        const inside = [
            ...host.querySelectorAll<HTMLElement>(
                '[role="dialog"] button, [role="dialog"] a[href]',
            ),
        ];
        expect(document.activeElement?.getAttribute('aria-label')).toBe('Close');
        for (let i = 0; i < inside.length + 2; i++) {
            act(() => void key('ArrowDown', {}, true));
            expect(host.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(
                true,
            );
        }
        const last = inside.at(-1);
        last?.focus();
        const tab = key('Tab');
        expect(tab.defaultPrevented).toBe(true);
        expect(host.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(true);
        roots.pop()?.();
        expect(document.activeElement).toBe(opener);
    });
});

describe('hidden controls and text fields (STEAMENTRY-03)', () => {
    it('STEAMENTRY-03: the focus skips a hidden, inert, aria-hidden or closed-details control and a key nothing could take is left to the browser', () => {
        const host = mount(
            <Page>
                <button type="button">One</button>
                <button type="button" hidden>
                    Hidden
                </button>
                <div aria-hidden="true">
                    <button type="button">Veiled</button>
                </div>
                <details>
                    <summary>More</summary>
                    <button type="button">Folded</button>
                </details>
                <button type="button">Two</button>
            </Page>,
        );
        const one = [...host.querySelectorAll('button')].find(b => b.textContent === 'One');
        one?.focus();
        act(() => void key('ArrowDown', {}, true));
        expect(document.activeElement?.textContent).toBe('More');
        act(() => void key('ArrowDown', {}, true));
        expect(document.activeElement?.textContent).toBe('Two');
        const end = key('ArrowDown', {}, true);
        expect(document.activeElement?.textContent).toBe('Two');
        expect(end.defaultPrevented).toBe(false);
    });

    it('STEAMENTRY-03: a key whose move took no focus is left to the browser, not stopped', () => {
        const host = mount(
            <Page>
                <button type="button">One</button>
                <button type="button">Stuck</button>
            </Page>,
        );
        const [one, stuck] = host.querySelectorAll('button');
        if (!one || !stuck) throw new Error('no buttons');
        stuck.focus = () => undefined;
        one.focus();
        const ev = key('ArrowDown', {}, true);
        expect(document.activeElement).toBe(one);
        expect(ev.defaultPrevented).toBe(false);
    });

    it('STEAMENTRY-03: a keyboard’s Left and Right keep a line of text, its Up and Down and a pad’s every arrow leave it', () => {
        const host = mount(
            <Page>
                <input type="text" aria-label="Key" />
                <button type="button">After</button>
            </Page>,
        );
        const input = host.querySelector('input');
        input?.focus();
        act(() => void key('ArrowRight'));
        expect(document.activeElement).toBe(input);
        act(() => void key('ArrowDown'));
        expect(document.activeElement?.textContent).toBe('After');
        input?.focus();
        act(() => void key('ArrowRight', {}, true));
        expect(document.activeElement?.textContent).toBe('After');
    });

    it('STEAMENTRY-03: the first Escape or B in a text field leaves it and keeps what was typed, the second goes back; one in the middle of a composition does nothing', () => {
        const host = mount(
            <Page>
                <input type="text" aria-label="Key" defaultValue="sk-typed" />
            </Page>,
        );
        const input = host.querySelector('input');
        input?.focus();
        act(() => void key('Escape', { isComposing: true }));
        expect(document.activeElement).toBe(input);
        expect(goes).toEqual([]);
        act(() => void key('Escape'));
        expect(document.activeElement).not.toBe(input);
        expect(input?.value).toBe('sk-typed');
        expect(goes).toEqual([]);
        act(() => void key('Escape', {}, true));
        expect(goes).toEqual([null]);
    });
});

describe('a choice among rows (STEAMENTRY-03)', () => {
    const rows = (picked: (v: string) => void) => (
        <Page>
            <ChoiceRows
                legend="Spoilers"
                look="settings"
                options={[
                    { value: 'a', label: 'One' },
                    { value: 'b', label: 'Two' },
                    { value: 'c', label: 'Three' },
                ]}
                value="a"
                onChange={picked}
            />
            <button type="button">After</button>
        </Page>
    );

    it('STEAMENTRY-03: a pad’s arrows on a choice move the focus out and pick nothing, A on a row picks it, a keyboard’s arrow still picks', () => {
        const picked = vi.fn();
        const host = mount(rows(picked));
        const radios = host.querySelectorAll('input');
        radios[0]?.focus();
        act(() => void key('ArrowDown', {}, true));
        expect(picked).not.toHaveBeenCalled();
        expect(document.activeElement).not.toBe(radios[0]);
        expect(host.contains(document.activeElement)).toBe(true);
        radios[0]?.focus();
        act(() => void key('ArrowDown'));
        expect(picked).toHaveBeenCalledWith('b', 'passed');
        radios[1]?.focus();
        act(() => radios[1]?.click());
        expect(picked).toHaveBeenLastCalledWith('b', 'picked');
    });
});

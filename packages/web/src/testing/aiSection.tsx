import { guardNotNull } from '@mabelguide/sdk';
import { act, useState } from 'react';
import { vi } from 'vitest';
import type { LlmSettings } from '../ai/ai-settings.js';
import type { FetchFn } from '../ai/llm-stream.js';
import type { OnReplyUsage } from '../ai/reply-count.js';
import { emptyUsage, type UsageRecord } from '../ai/llm-usage.js';
import { AiSection } from '../panels/AiSection.js';
import type { ChatOptions } from '../settings/appConfig.js';
import { render } from './render.js';

/* Settings → Chat AI in a test: the section over settings it can change, and what a player does. */

/** the URL a fake fetch was called with */
export const urlOf = (u: unknown): string =>
    typeof u === 'string' ? u : u instanceof URL ? u.href : u instanceof Request ? u.url : '';

export const HOST = 'gamingpc.local';
export const TEST = 'Ask it a test question';

interface HarnessProps {
    initial: LlmSettings;
    fetchFn: FetchFn;
    usage?: UsageRecord;
    chatOptions?: ChatOptions;
    onChange?: (s: LlmSettings) => void;
    onStartChat?: () => void;
    chatTabHidden?: boolean;
    onReplyUsage?: OnReplyUsage;
    isGameRunning?: boolean;
}

function Harness(props: HarnessProps) {
    const [s, setS] = useState(props.initial);
    return (
        <AiSection
            llmSettings={s}
            onChangeLlmSettings={next => {
                setS(next);
                props.onChange?.(next);
            }}
            chatOptions={props.chatOptions ?? { hintTier: 2, drawMapTrails: true }}
            onChangeChatOptions={() => undefined}
            aiUsage={props.usage ?? emptyUsage(new Date())}
            onReplyUsage={props.onReplyUsage ?? (() => undefined)}
            fetchFn={props.fetchFn}
            isGameRunning={props.isGameRunning ?? true}
            onStartChat={props.onStartChat ?? (() => undefined)}
            chatTabHidden={props.chatTabHidden ?? false}
            pageHost={HOST}
        />
    );
}

export const noFetch = () =>
    vi.fn<FetchFn>(() => Promise.reject(new Error('no network in this test')));

/** a provider that lists these models, and answers a test question with `reply` */
export const listing = (ids: string[], reply?: () => Response) =>
    vi.fn<FetchFn>(url =>
        Promise.resolve(
            urlOf(url).endsWith('/chat/completions') && reply !== undefined
                ? reply()
                : Response.json({ data: ids.map(id => ({ id })) }),
        ),
    );

export function setup(
    initial: LlmSettings,
    fetchFn: FetchFn = noFetch(),
    extra: Partial<HarnessProps> = {},
) {
    const onChange = vi.fn<(s: LlmSettings) => void>();
    const r = render(
        <Harness initial={initial} fetchFn={fetchFn} onChange={onChange} {...extra} />,
    );
    const all = <E extends Element>(selector: string) => [
        ...r.container.querySelectorAll<E>(selector),
    ];
    const field = (label: string) =>
        all('label.ai-field')
            .find(l => l.querySelector('span')?.textContent === label)
            ?.querySelector('input') ?? null;
    const labels = () => all('label.ai-field > span').map(s => s.textContent);
    /** the rows under an open step's question */
    const group = (heading: string) => {
        const h = all('h3').find(e => e.textContent === heading);
        return all('fieldset').find(
            f => h !== undefined && f.getAttribute('aria-labelledby') === h.id,
        );
    };
    const rows = (heading: string) =>
        [...(group(heading)?.querySelectorAll('.choice-row-name') ?? [])].map(n => n.textContent);
    /** the line under each row's name; '' where it has none */
    const rowLines = (heading: string) =>
        [...(group(heading)?.querySelectorAll('.choice-row') ?? [])].map(
            n => n.querySelector('.choice-row-desc')?.textContent ?? '',
        );
    const marked = (heading: string) =>
        group(heading)?.querySelector<HTMLInputElement>('input:checked')?.value ?? null;
    /** the finished steps, each as its line says it */
    const finished = () =>
        all('.ai-step.is-done').map(
            s =>
                `${s.querySelector('.ai-step-label')?.textContent}: ${s.querySelector('.ai-step-value')?.textContent}`,
        );
    const open = () => all('.ai-step.is-open h3').map(h => h.textContent);
    const change = (step: string) =>
        r.click(
            r.container.querySelector<HTMLButtonElement>(`[aria-label="Change ${step}"]`) ??
                undefined,
        );
    return {
        ...r,
        onChange,
        field,
        labels,
        group,
        rows,
        rowLines,
        marked,
        finished,
        open,
        change,
    };
}

export type Section = ReturnType<typeof setup>;

/* whether anything cancelled the event is not what these tests ask */
const send = (el: Element, event: Event) => void el.dispatchEvent(event);

/** the field losing focus (React's onBlur listens for focusout) */
export function blur(el: HTMLInputElement | null) {
    guardNotNull(el, 'no such field');
    act(() => {
        send(el, new FocusEvent('focusout', { bubbles: true }));
    });
}

/** types into a field: React reads its value through the prototype setter, then an input event */
export function type(el: HTMLInputElement | null, value: string) {
    guardNotNull(el, 'no such field');
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
        send(el, new Event('input', { bubbles: true }));
    });
}

/** a tap on the row of a value (the label wraps its radio button, so the click reaches it) */
export function pick(root: HTMLElement, value: string) {
    const input = root.querySelector<HTMLInputElement>(`fieldset input[value="${value}"]`);
    guardNotNull(input, () => `no row for ${value}`);
    act(() => input.closest('label')?.click());
}

export function press(el: Element | null | undefined, key: string) {
    guardNotNull(el, 'nothing to press a key on');
    act(() => {
        send(el, new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
}

/** the key settled and the answers in; needs fake timers */
export const flush = () =>
    act(async () => {
        /* gives back vitest itself, nothing to check */
        void (await vi.advanceTimersByTimeAsync(1000));
    });

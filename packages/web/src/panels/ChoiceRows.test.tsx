import { act, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, spokenDescription } from '../testing/render.js';
import { ChoiceRows, type ChoiceOption } from './ChoiceRows.js';

const OPTIONS: readonly ChoiceOption<'a' | 'b' | 'c'>[] = [
    { value: 'a', label: 'Alpha', help: 'The first.' },
    { value: 'b', label: 'Beta', help: 'The second.' },
    { value: 'c', label: 'Gamma' },
];

function Group(props: { start?: 'a' | 'b' | 'c' }) {
    const [value, setValue] = useState(props.start ?? 'a');
    return (
        <ChoiceRows
            legend="Pick one"
            look="settings"
            options={OPTIONS}
            value={value}
            onChange={setValue}
        />
    );
}

const checked = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input:checked')?.value;
const press = (root: HTMLElement, key: string, mods: KeyboardEventInit = {}) => {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods });
    act(() => {
        void root.querySelector('input:checked')?.dispatchEvent(ev);
    });
    return ev;
};

describe('ChoiceRows', () => {
    it('SETTINGS-356: a named group of real radio buttons, each described by its line', () => {
        const r = render(<Group />);
        const group = r.container.querySelector('fieldset');
        expect(group?.querySelector('legend')?.textContent).toBe('Pick one');
        const inputs = [...r.container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
        expect(inputs).toHaveLength(3);
        expect(new Set(inputs.map(i => i.name)).size).toBe(1);
        expect(spokenDescription(inputs[0] ?? r.container, r.container)).toBe('The first.');
        expect(inputs[2]?.hasAttribute('aria-describedby')).toBe(false);
    });

    it('SETTINGS-356: the chosen row is marked by a tick and a class, not colour alone', () => {
        const r = render(<Group start="b" />);
        const marked = [...r.container.querySelectorAll('.choice-row')].map(row => [
            row.classList.contains('is-chosen'),
            row.querySelector('.choice-row-tick')?.textContent,
        ]);
        expect(marked).toEqual([
            [false, ''],
            [true, '✓'],
            [false, ''],
        ]);
    });

    it('SETTINGS-355: a tap anywhere on a row, its line included, picks it at once', () => {
        const r = render(<Group />);
        r.click(r.container.querySelectorAll<HTMLElement>('.choice-row-desc')[1]);
        expect(checked(r.container)).toBe('b');
    });

    it("SETTINGS-356: an arrow with Alt, Cmd, Ctrl or Shift held (the browser's Back and the like) is left alone", () => {
        const r = render(<Group />);
        for (const mods of [
            { altKey: true },
            { metaKey: true },
            { ctrlKey: true },
            { shiftKey: true },
        ]) {
            press(r.container, 'ArrowDown', mods);
            expect(checked(r.container)).toBe('a');
        }
    });

    it('SETTINGS-356: the arrow keys move the choice and the focus follows; Left and Right wrap, Up and Down stop at the ends and leave it to the page', () => {
        const r = render(<Group />);
        press(r.container, 'ArrowDown');
        expect(checked(r.container)).toBe('b');
        press(r.container, 'ArrowRight');
        expect(checked(r.container)).toBe('c');
        const past = press(r.container, 'ArrowDown');
        expect(checked(r.container)).toBe('c');
        expect(past.defaultPrevented).toBe(false);
        press(r.container, 'ArrowRight');
        expect(checked(r.container)).toBe('a');
        const before = press(r.container, 'ArrowUp');
        expect(checked(r.container)).toBe('a');
        expect(before.defaultPrevented).toBe(false);
        press(r.container, 'ArrowLeft');
        expect(checked(r.container)).toBe('c');
        press(r.container, 'ArrowUp');
        expect(checked(r.container)).toBe('b');
        press(r.container, 'Enter');
        expect(checked(r.container)).toBe('b');
    });

    it('STEAMENTRY-03: Enter chooses the row in focus, which a focus from outside leaves unchosen', () => {
        const r = render(<Group />);
        r.click(r.container.querySelectorAll<HTMLElement>('.choice-row-desc')[1]);
        const first = r.container.querySelector('input');
        document.body.append(r.container);
        first?.focus();
        expect(document.activeElement).toBe(first);
        expect(checked(r.container)).toBe('b');
        press(r.container, 'Enter', { repeat: true });
        press(r.container, 'Enter', { ctrlKey: true });
        expect(checked(r.container)).toBe('b');
        press(r.container, 'Enter');
        expect(checked(r.container)).toBe('a');
        r.container.remove();
    });

    it('SETTINGS-837: tells a row picked from one an arrow key passed, and a tap on the row already marked', () => {
        const made: string[] = [];
        const r = render(
            <ChoiceRows
                legend="Pick one"
                look="settings"
                options={OPTIONS}
                value="a"
                onChange={(value, how) => made.push(`${value} ${how}`)}
                onKeep={() => made.push('kept')}
            />,
        );
        document.body.append(r.container);
        const rows = r.container.querySelectorAll('label');
        r.click(rows[1]);
        r.container.querySelector('input')?.focus();
        press(r.container, 'ArrowDown');
        press(r.container, 'Enter');
        r.click(rows[0]);
        r.container.remove();
        expect(made).toEqual(['b picked', 'b passed', 'b picked', 'kept']);
    });

    it.each([
        ['ArrowUp', 'a', 'a'],
        ['ArrowDown', 'a', 'a'],
        ['ArrowUp', 'b', 'b'],
        ['ArrowDown', 'b', 'b'],
        ['ArrowLeft', 'b', 'a'],
        ['ArrowRight', 'a', 'b'],
    ] as const)('SHELL-76: %s on side %s of a switch leaves %s chosen', (key, from, to) => {
        const made: string[] = [];
        const drawn = render(
            <ChoiceRows
                legend="Pick one"
                look="switch"
                options={OPTIONS.slice(0, 2)}
                value={from}
                onChange={value => made.push(value)}
            />,
            { attached: true },
        );
        drawn.container.querySelector<HTMLElement>('input:checked')?.focus();
        /* the page's own listener has the key before the browser's answer to it is stopped */
        const atPage: boolean[] = [];
        const page = (ev: Event) => atPage.push(ev.defaultPrevented);
        window.addEventListener('keydown', page);
        const ev = press(drawn.container, key);
        window.removeEventListener('keydown', page);
        expect(made).toEqual(from === to ? [] : [to]);
        expect(atPage).toEqual([from !== to]);
        expect(ev.defaultPrevented).toBe(true);
    });

    it('SETTINGS-356: the browser’s own answer to Up and Down at the ends, which would go round, is stopped, and only to that press', () => {
        const drawn = render(<Group start="c" />, { attached: true });
        expect(press(drawn.container, 'ArrowDown').defaultPrevented).toBe(true);
        expect(checked(drawn.container)).toBe('c');
        const next = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true });
        document.body.dispatchEvent(next);
        expect(next.defaultPrevented).toBe(false);
    });

    it('SETTINGS-836: marks no row while none is chosen', () => {
        const r = render(
            <ChoiceRows
                legend="Pick one"
                look="settings"
                options={OPTIONS}
                value={null}
                onChange={() => undefined}
            />,
        );
        expect(checked(r.container)).toBeUndefined();
        expect(r.container.querySelector('.is-chosen')).toBeNull();
    });
});

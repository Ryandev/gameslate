import { afterEach, describe, expect, it } from 'vitest';
import { inertAllBut } from './SpoilerFirstOpen.js';

const add = () => document.body.appendChild(document.createElement('div'));

describe('FIRSTRUN-17: two pop-ups hold the app inert', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('FIRSTRUN-17: the app is free only when the last pop-up lets go, and what was inert before stays so', () => {
        const app = add();
        const first = add();
        const second = add();
        const other = add();
        other.setAttribute('inert', '');
        const undoFirst = inertAllBut(first);
        expect([app, second].map(el => el.hasAttribute('inert'))).toEqual([true, true]);
        /* a later pop-up over the earlier */
        const undoSecond = inertAllBut(second);
        expect(first.hasAttribute('inert')).toBe(true);
        undoFirst();
        /* the earlier is gone: the app is still held by the later one */
        expect(app.hasAttribute('inert')).toBe(true);
        expect(first.hasAttribute('inert')).toBe(true);
        undoSecond();
        expect([app, first, second].map(el => el.hasAttribute('inert'))).toEqual([
            false,
            false,
            false,
        ]);
        expect(other.hasAttribute('inert')).toBe(true);
    });
});

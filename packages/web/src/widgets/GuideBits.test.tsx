import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { StatusMark, UnknownMark } from './GuideBits.js';

describe('ITEMS-30: the one unknown mark', () => {
    it('is a picture with its name for screen readers and a long press, and no words', () => {
        const r = render(<UnknownMark />);
        const mark = r.container.querySelector('.unknown-mark');
        expect(mark?.getAttribute('role')).toBe('img');
        expect(mark?.getAttribute('aria-label')).toBe('Not tracked');
        expect(mark?.getAttribute('title')).toBe('Not tracked');
        expect(mark?.querySelector('svg')).not.toBeNull();
        expect(r.text()).toBe('');
    });

    it("takes the tick's 22 px column as a row's mark, and not inside a count", () => {
        const row = render(<UnknownMark />).container.querySelector('.unknown-mark');
        expect(row?.classList.contains('is-mark')).toBe(true);
        expect(row?.querySelector('svg')?.getAttribute('width')).toBe('18');
        const count = render(<UnknownMark size={14} />).container.querySelector('.unknown-mark');
        expect(count?.classList.contains('is-mark')).toBe(false);
        expect(count?.querySelector('svg')?.getAttribute('width')).toBe('14');
    });

    it('stands in for not tracked, apart from not done: never the empty ring', () => {
        const unread = render(<StatusMark status="untracked" kind="secret" />);
        expect(unread.container.querySelector('.unknown-mark')).not.toBeNull();
        expect(unread.container.querySelector('.guide-mark')).toBeNull();
        const missing = render(<StatusMark status="not_done" kind="secret" />);
        expect(missing.container.querySelector('.unknown-mark')).toBeNull();
        expect(missing.container.querySelector('.guide-mark.is-not_done')).not.toBeNull();
    });

    it('is drawn in the quiet ink, never dimmed as missing is', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rules = [...css.matchAll(/([^{}]*\.unknown-mark[^{}]*)\{([^}]*)\}/g)];
        const base = rules.find(([, sel]) => sel?.trim() === '.unknown-mark');
        expect(base?.[2]).toMatch(/color:\s*var\(--muted\)/);
        /* missing's dimming is an opacity or a filter: the unknown mark takes neither */
        expect(rules.filter(([, , body]) => /opacity|filter/.test(body ?? ''))).toEqual([]);
    });
});

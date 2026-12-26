import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { MANUAL_KINDS, type ManualSection, type PackData } from '@gameslate/sdk';
import { contrast } from '../../../../tools/css-colour.mjs';
import { ReferencePanel } from '../panels/ReferencePanel.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ManualBar } from './ManualBar.js';
import { drawPage, DRAWN_KINDS, hasPage } from './pages.js';

/* a fixture manual of three sections: the story, which the core draws, and two kinds it does not yet */
const manual = (logo?: string) => ({
    ...(logo ? { logo } : {}),
    sections: [
        { id: 'story', title: 'Story', kind: 'story' as const, ref: 'lore', soFar: 'sofar' },
        { id: 'cast', title: 'Characters', kind: 'people' as const, ref: 'cast' },
        {
            id: 'pad',
            title: 'Controls',
            kind: 'controls' as const,
            ref: 'pad',
            pad: 'ps' as const,
        },
    ],
});
const catalogue = (withManual: boolean, logo?: string): PackData =>
    packData({
        items: [{ id: 'key', label: 'Key' }],
        reference: [
            {
                id: 'lore',
                title: 'The backstory',
                entries: [{ id: 'l1', title: 'Long ago', summary: 'A castle fell.' }],
            },
            {
                id: 'sofar',
                title: 'The story so far',
                entries: [
                    { id: 's1', title: 'You woke', summary: 'In the hall.' },
                    {
                        id: 's2',
                        title: 'You found the key',
                        summary: 'It was rusty.',
                        when: { has: 'key' },
                    },
                ],
            },
            { id: 'cast', title: 'Cast', entries: [{ id: 'c1', title: 'Alucard' }] },
            { id: 'pad', title: 'Pad', entries: [{ id: 'p1', title: 'Cross' }] },
        ],
        ...(withManual ? { manual: manual(logo) } : {}),
    });

function panel(pack: PackData, inventory: string[] = []) {
    return render(
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={pack}
                packLoading={false}
                gameState={state({ inventory })}
                refOpen={{}}
                onToggleSection={() => undefined}
                guide={stubGuide({ iconSrc: id => `/icons/${id}.png` })}
                actorNotes={null}
                actorPictureSrc={() => null}
            />,
            scopeAt('all'),
        ),
    );
}

const sections: ManualSection[] = manual().sections;

describe('the manual bar (REFMAN-20)', () => {
    const bar = (current: string, picked: string[] = []) =>
        render(
            <ManualBar
                sections={sections}
                current={current}
                onPick={id => picked.push(id)}
                logoSrc={null}
                onLogo={null}
            />,
        );

    it('REFMAN-20: one entry per section, labelled by its title, in the pack order', () => {
        const entries = [...bar('story').container.querySelectorAll('.ref-bar-entry')];
        expect(entries.map(e => e.textContent)).toEqual(['Story', 'Characters', 'Controls']);
    });

    it('REFMAN-20: marks the current entry, and a tap picks another', () => {
        const picked: string[] = [];
        const r = bar('cast', picked);
        expect(r.container.querySelector('[aria-current="page"]')?.textContent).toBe('Characters');
        r.click(r.button('Controls'));
        expect(picked).toEqual(['pad']);
    });

    it('REFMAN-21: the logo button opens the story; there are no previous or next links', () => {
        let opened = 0;
        const r = render(
            <ManualBar
                sections={sections}
                current="cast"
                onPick={() => undefined}
                logoSrc="/icons/logo.png"
                onLogo={() => opened++}
            />,
        );
        r.click(
            r.container.querySelector<HTMLElement>('[aria-label="Open the story"]') ?? undefined,
        );
        expect(opened).toBe(1);
        expect(r.container.querySelector('.ref-logo .ref-moon')).not.toBeNull();
        expect(r.container.querySelector('.ref-logo img')?.getAttribute('src')).toBe(
            '/icons/logo.png',
        );
        expect(r.text()).not.toMatch(/previous|next|contents/i);
    });
});

describe('Ref with a manual (REFMAN-20 to 26)', () => {
    it('REFMAN-20: draws the bar and one page, not the stacked fold-outs', () => {
        const r = panel(catalogue(true));
        expect(r.container.querySelector('.ref-bar')).not.toBeNull();
        expect(r.container.querySelectorAll('.ref-page')).toHaveLength(1);
        expect(r.container.querySelector('.ref-acc')).toBeNull();
    });

    it('REFMAN-26: a kind the core does not draw yet is not offered in the bar', () => {
        const entries = [...panel(catalogue(true)).container.querySelectorAll('.ref-bar-entry')];
        expect(entries.map(e => e.textContent)).toEqual(['Story', 'Characters', 'Controls']);
        /* every kind the sdk knows is drawn now; one it does not know is neither offered nor drawn */
        expect(MANUAL_KINDS.every(k => DRAWN_KINDS.includes(k))).toBe(true);
        const s = { id: 'x', title: 'X', kind: 'mystery', ref: 'lore' } as unknown as ManualSection;
        const props = { reference: [], state: null, ctx: {}, guide: stubGuide(), actors: null };
        expect([hasPage(s), drawPage(s, props)]).toEqual([false, null]);
    });

    it('REFMAN-21: the game logo is over the moon in the bar', () => {
        const r = panel(catalogue(true, 'castle'));
        expect(r.container.querySelector('.ref-logo img')?.getAttribute('src')).toBe(
            '/icons/castle.png',
        );
    });

    it.each([
        [64, 64, true],
        [100, 60, true],
        [400, 100, false],
    ])(
        'REFMAN-37: a %i x %i logo is %s on the moon (wider than 2:1 leaves it alone)',
        (w, h, shown) => {
            const r = render(
                <ManualBar
                    sections={sections}
                    current="cast"
                    onPick={() => undefined}
                    logoSrc="/icons/logo.png"
                    onLogo={() => undefined}
                />,
            );
            const img = r.container.querySelector('.ref-logo-img');
            Object.defineProperty(img, 'naturalWidth', { value: w });
            Object.defineProperty(img, 'naturalHeight', { value: h });
            act(() => {
                img?.dispatchEvent(new Event('load'));
            });
            expect(r.container.querySelector('.ref-logo-img') !== null).toBe(shown);
            expect(r.container.querySelector('.ref-moon')).not.toBeNull();
        },
    );

    it('REFMAN-42: a bar that scrolls fades at the end that has more, and not at one that has none', () => {
        const sizes = { scrollWidth: 900, clientWidth: 400 };
        for (const [k, v] of Object.entries(sizes))
            Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
        try {
            const r = render(
                <ManualBar
                    sections={sections}
                    current="story"
                    onPick={() => undefined}
                    logoSrc={null}
                    onLogo={null}
                />,
            );
            const strip = r.container.querySelector<HTMLElement>('.ref-bar-strip');
            expect(strip?.classList.contains('has-after')).toBe(true);
            expect(strip?.classList.contains('has-before')).toBe(false);
            act(() => {
                if (strip) strip.scrollLeft = 500;
                strip?.dispatchEvent(new Event('scroll'));
            });
            expect(strip?.classList.contains('has-after')).toBe(false);
            expect(strip?.classList.contains('has-before')).toBe(true);
        } finally {
            for (const k of Object.keys(sizes)) delete (HTMLElement.prototype as never)[k];
        }
    });

    it('REFMAN-23: the story is the backstory, then the story so far', () => {
        const text = panel(catalogue(true)).text();
        expect(text).toContain('A castle fell.');
        expect(text.indexOf('The backstory')).toBeLessThan(text.indexOf('The story so far'));
        expect(text.indexOf('A castle fell.')).toBeLessThan(text.indexOf('In the hall.'));
    });

    it('REFMAN-23: the story so far grows with the save', () => {
        expect(panel(catalogue(true)).text()).not.toContain('It was rusty.');
        expect(panel(catalogue(true), ['key']).text()).toContain('It was rusty.');
    });

    it('REFMAN-25: a pack without a manual draws Ref as before', () => {
        const r = panel(catalogue(false));
        expect(r.container.querySelector('.ref-bar')).toBeNull();
        expect(r.container.querySelectorAll('.ref-acc').length).toBeGreaterThan(1);
    });

    it('REFMAN-25: a manual with no page the core draws falls back to the stacked Ref', () => {
        const pack = catalogue(true);
        const mystery = { id: 'x', title: 'X', kind: 'mystery', ref: 'lore' };
        const only = { sections: [mystery] } as unknown as typeof pack.catalogue.manual;
        const r = panel({ ...pack, catalogue: { ...pack.catalogue, manual: only } });
        expect(r.container.querySelector('.ref-bar')).toBeNull();
        expect(r.container.querySelector('.ref-acc')).not.toBeNull();
    });
});

describe('the pale pages (REFMAN-22)', () => {
    const css = fs.readFileSync(path.resolve(__dirname, 'manual.css'), 'utf8');
    const colour = (name: string) =>
        new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(css)?.[1] ?? '';

    it('REFMAN-22: the page text meets 4.5:1 on the paper', () => {
        const paper = colour('--paper');
        expect(paper).not.toBe('');
        for (const ink of ['--paper-ink', '--paper-muted'])
            expect(contrast(colour(ink), paper), ink).toBeGreaterThanOrEqual(4.5);
    });

    it('REFMAN-22: only the Ref tab is pale: the paper is set under .ref-manual alone', () => {
        const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)];
        const palePaper = rules
            .filter(([, , body]) => /background:\s*var\(--paper\)|--paper:/.test(body ?? ''))
            .map(([, sel]) => sel?.trim());
        expect(palePaper.length).toBeGreaterThan(0);
        expect(palePaper.filter(sel => !/^\.ref-(manual|page)$/.test(sel ?? ''))).toEqual([]);
    });
});

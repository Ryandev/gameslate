import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from './testing/render.js';
import { themeStyle, themeVariables, useApplyTheme, useBarColour } from './theme.js';
import { slotMutedInk, STOCK_COLOURS, TAB_PLATE_TINT, type PackTheme } from '@mabelguide/sdk';

describe('themeVariables', () => {
    it.each<[string, PackTheme['colors'], Array<[string, string]>]>([
        ['no theme: nothing changes', undefined, []],
        ['one role', { accent: '#2f6b3a' }, [['--accent', '#2f6b3a']]],
        [
            'a role that sets two variables',
            { surface: '#fffaf0' },
            [
                ['--surface', '#fffaf0'],
                ['--input-bg', '#fffaf0'],
            ],
        ],
        [
            "THEME-08: a game's own slots, and a missing name greyed by the sdk's share",
            { slotBg: '#b5aca7', slotInk: '#120605' },
            [
                ['--slot-bg', '#b5aca7'],
                ['--slot-bg-subtle', '#b5aca7'],
                ['--slot-ink', '#120605'],
                ['--slot-ink-strong', '#120605'],
                ['--slot-muted', slotMutedInk('#120605', '#b5aca7')],
            ],
        ],
    ])('%s', (_, colors, want) => {
        expect(themeVariables(colors)).toEqual(want);
    });
});

describe('THEME-10, THEME-11: the rim round the item in use', () => {
    const rimOf = (theme: PackTheme) =>
        themeStyle(theme).find(([name]) => name === '--equipped-rim')?.[1];
    const darkCard = { surface: '#1a2244', accent: '#ffd23f', ink: '#f2f2f2' };

    it('sets nothing from the field itself: the one variable is chosen by the sdk', () => {
        expect(themeVariables({ equippedRim: '#ff5a5a' })).toEqual([]);
    });

    it('THEME-10: draws the theme’s rim, else its accent, as the variable the slot reads', () => {
        const plain = { frame: 'plain' } as const;
        expect(rimOf({ ...plain, colors: { ...darkCard, equippedRim: '#ff5a5a' } })).toBe(
            '#ff5a5a',
        );
        expect(rimOf({ ...plain, colors: darkCard })).toBe('#ffd23f');
    });

    it('THEME-11: a rim that is lost on the slot falls to the slot’s ink, whatever the page is', () => {
        const goldSlot = {
            frame: 'page',
            colors: { ...darkCard, slotBg: '#ffd23f', slotInk: '#2a2416' },
        } as const;
        expect(rimOf(goldSlot)).toBe('#2a2416');
        /* a gold page round a dark slot: the rim is inside the slot, so the accent is drawn */
        const goldPage = {
            frame: 'page',
            colors: { ...darkCard, pageTop: '#ffd23f', pageBottom: '#c99a12' },
        } as const;
        expect(rimOf(goldPage)).toBe('#ffd23f');
    });

    it('THEME-11: the stock colours the sdk measures a rim with are the stylesheet’s own', () => {
        const css = fs.readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8');
        const root = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
        for (const [name, want] of Object.entries(STOCK_COLOURS))
            expect(root).toMatch(
                new RegExp(
                    `--${name.replace(/[A-Z]/g, ch => `-${ch.toLowerCase()}`)}:\\s*${want}\\s*;`,
                ),
            );
    });

    it('THEME-10: a theme with nothing to measure leaves the stock accent, in the stylesheet', () => {
        expect(rimOf({})).toBe('#c8a24a');
        const css = fs.readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8');
        expect(css).toMatch(/--equipped-rim:\s*var\(--accent\)/);
    });

    it('ITEMS-115: the rim is drawn inside the slot, nothing outside it, in that variable, with no tag', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rule =
            /\.mm-mask-grid\.mm-mask-grid \.mm-mask-slot\.is-in-use\.is-in-use\s*\{([^}]*)\}/.exec(
                css,
            )?.[1] ?? '';
        expect(rule).toMatch(/box-shadow:\s*inset 0 0 0 3px var\(--equipped-rim\)\s*;/);
        expect(rule).not.toMatch(/[^t] 0 0 0 \d+px var\(--equipped-rim\)/);
    });

    /* what a selector weighs: ids, then classes, attributes and pseudo-classes (no :is/:not here) */
    const weight = (selector: string) =>
        (selector.match(/\.[\w-]+|\[[^\]]+\]|(?<!:):[\w-]+/g) ?? []).length;
    const slotShadowRules = (css: string) =>
        [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap(([, selectors, body]) =>
            /box-shadow\s*:/.test(body ?? '')
                ? (selectors ?? '')
                      .split(',')
                      .map(selector => selector.trim())
                      .filter(selector => /\.mm-mask-slot(\.[\w-]+)*$/.test(selector))
                : [],
        );

    it('ITEMS-115: the rim outweighs every other shadow a slot is given (a page frame, missing, picked)', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const selectors = slotShadowRules(css);
        const inUse = selectors.filter(selector => /is-in-use/.test(selector));
        const others = selectors.filter(selector => !/is-in-use/.test(selector));
        expect(inUse.length).toBeGreaterThan(0);
        expect(others.length).toBeGreaterThan(5);
        const plain = Math.min(...inUse.filter(s => !/is-selected/.test(s)).map(weight));
        for (const other of others) expect(plain, other).toBeGreaterThan(weight(other));
        /* tied to what the page and own-colour rules weigh at most: the chosen one on an own-slot page */
        expect(Math.max(...others.map(weight))).toBeGreaterThanOrEqual(4);
    });

    it('ITEMS-115: a name or count in a slot in use keeps clear of the 3 px rim', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const bodyOf = (selector: string) =>
            new RegExp(`${selector.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
        expect(bodyOf('.mm-mask-slot.is-in-use .mm-mask-fallback')).toMatch(/padding:\s*4px\s*;/);
        const count = bodyOf('.mm-mask-slot.is-in-use .slot-count');
        expect(count).toMatch(/right:\s*4px\s*;/);
        expect(count).toMatch(/bottom:\s*4px\s*;/);
    });

    it('ITEMS-115: an item in use that is also selected draws both shadows, the rim and the selection', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rule =
            /\.mm-mask-slot\.is-in-use[^{}]*\.is-selected\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(rule).toMatch(/inset 0 0 0 3px var\(--equipped-rim\)/);
        expect(rule).toMatch(/0 0 0 2px rgba\(34, 32, 29, 0\.18\)/);
    });
});

describe("THEME-08: an item's slot", () => {
    /* without comments: one leading a declaration hid it from the filter below */
    const css = fs
        .readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '');
    /* every rule that draws a slot or the lettering on it */
    const slotRules = [
        ...css.matchAll(
            /([^{}]*(?:\.mm-mask-(?:slot|fallback)|\.slot-count|\.fm-tab-icon)[^{}]*)\{([^}]*)\}/g,
        ),
    ];
    const ownSlotRule = (selector: string) =>
        slotRules.find(([, sel]) => sel?.trim() === `[data-slots='own'] ${selector}`)?.[2] ?? '';

    it('fills a slot and writes on it in the slot colours, never the surface or the ink', () => {
        const declarations = slotRules.flatMap(([, , body]) =>
            (body ?? '').split(';').filter(d => /^\s*(background|color)\s*:/.test(d)),
        );
        expect(declarations.length).toBeGreaterThan(5);
        expect(
            declarations.filter(d =>
                /var\(--(surface|surface-subtle|ink|ink-strong|muted)\)/.test(d),
            ),
        ).toEqual([]);
    });

    it("draws a missing name on a game's own slots in full, as the sdk's slotMutedInk it checks", () => {
        expect(ownSlotRule('.mm-mask-slot.is-missing .mm-mask-fallback')).toMatch(
            /opacity:\s*1\s*;/,
        );
    });

    it("keeps some colour in a missing picture on a game's own slots, and its count on a plate", () => {
        expect(ownSlotRule('.mm-mask-slot.is-missing .mm-mask-img')).toMatch(
            /filter:\s*grayscale\(0\.7\) brightness\(0\.45\) opacity\(0\.3\)/,
        );
        expect(ownSlotRule('.slot-count')).toMatch(/background:\s*var\(--slot-bg\)/);
        expect(ownSlotRule('.mm-mask-slot.is-picked')).toMatch(/inset 0 0 0 3px var\(--slot-ink\)/);
    });

    it("puts the game's own tab icons on a chip of the slot colour, keeping their 28 px", () => {
        const chip = ownSlotRule('.fm-tab-icon');
        expect(chip).toMatch(/background:\s*var\(--slot-bg\)/);
        expect(chip).toMatch(/box-shadow:\s*0 0 0 3px var\(--slot-bg\)/);
        expect(chip).not.toMatch(/padding|width|height/);
    });

    it('defaults the slot colours to the surface and the ink', () => {
        const root = /:root \{([^}]*)\}/.exec(css)?.[1] ?? '';
        for (const [slot, shell] of [
            ['--slot-bg', '--surface'],
            ['--slot-bg-subtle', '--surface-subtle'],
            ['--slot-ink', '--ink'],
            ['--slot-ink-strong', '--ink-strong'],
            ['--slot-muted', '--muted'],
        ])
            expect(root).toContain(`${slot}: var(${shell});`);
    });
});

function Themed({ theme, root }: { theme: PackTheme | undefined; root: HTMLElement }) {
    useApplyTheme(theme, root);
    return null;
}

describe('useApplyTheme', () => {
    it("sets the game's theme, and takes it off when the game changes", () => {
        const root = document.createElement('div');
        const r = render(
            <Themed
                theme={{ colors: { accent: '#2f6b3a' }, headingFont: 'cinzel', frame: 'trimmed' }}
                root={root}
            />,
        );
        expect(root.style.getPropertyValue('--accent')).toBe('#2f6b3a');
        expect(root.style.getPropertyValue('--font-heading')).toContain('Cinzel');
        expect(root.dataset['frame']).toBe('trimmed');
        r.rerender(<Themed theme={{ colors: { appBg: '#000000' } }} root={root} />);
        expect(root.style.getPropertyValue('--accent')).toBe('');
        expect(root.style.getPropertyValue('--font-heading')).toBe('');
        /* a theme that names no frame gets the default one's pages */
        expect(root.dataset['frame']).toBe('page');
        expect(root.style.getPropertyValue('--app-bg')).toBe('#000000');
        r.rerender(<Themed theme={undefined} root={root} />);
        expect(root.style.getPropertyValue('--app-bg')).toBe('');
        expect(root.dataset['frame']).toBe('page');
    });

    it("THEME-08: marks the page while the game's slots have their own colours", () => {
        const root = document.createElement('div');
        const r = render(
            <Themed theme={{ colors: { slotBg: '#a69c95', slotInk: '#120605' } }} root={root} />,
        );
        expect(root.dataset['slots']).toBe('own');
        r.rerender(<Themed theme={{ colors: { appBg: '#000000' } }} root={root} />);
        expect(root.dataset['slots']).toBeUndefined();
    });

    it("takes no frame for a theme that asks for 'plain'", () => {
        const root = document.createElement('div');
        render(<Themed theme={{ frame: 'plain' }} root={root} />);
        expect(root.dataset['frame']).toBeUndefined();
    });
});

describe("the current tab's plate", () => {
    /* the sdk's themeProblems measures the plate plugins' themes will get (SHELL-16): it has to be
     * the mix the stylesheet draws */
    it("mixes the sdk's share of the trim, or of a page frame's top, into the base", () => {
        const css = fs.readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8');
        const plates = [
            ...css.matchAll(
                /\.fm-tab\.active \{[^}]*?background: color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\(--app-bg\)\)/g,
            ),
        ].map(m => [m[1], Number(m[2]) / 100]);
        expect(plates).toEqual([
            ['--trim', TAB_PLATE_TINT],
            ['--page-top', TAB_PLATE_TINT],
        ]);
    });
});

function BarColoured({ theme, doc }: { theme: PackTheme | undefined; doc: Document }) {
    useBarColour(theme, doc);
    return null;
}

describe('useBarColour', () => {
    const page = () => {
        const doc = document.implementation.createHTMLDocument();
        doc.head.innerHTML = '<meta name="theme-color" content="#121311">';
        const meta = doc.querySelector('meta');
        if (meta === null) throw new Error('no meta');
        return { doc, meta };
    };

    it("THEME-09: the browser's bar takes a game's background, and the stock one back after", () => {
        const { doc, meta } = page();
        const r = render(<BarColoured theme={{ colors: { appBg: '#0b1a2c' } }} doc={doc} />);
        expect(meta.content).toBe('#0b1a2c');
        r.rerender(<BarColoured theme={{ colors: { accent: '#2f6b3a' } }} doc={doc} />);
        expect(meta.content).toBe('#121311');
        r.rerender(<BarColoured theme={{ colors: { appBg: '#201010' } }} doc={doc} />);
        expect(meta.content).toBe('#201010');
        /* straight from one game's background to another's */
        r.rerender(<BarColoured theme={{ colors: { appBg: '#102010' } }} doc={doc} />);
        expect(meta.content).toBe('#102010');
        r.rerender(<BarColoured theme={undefined} doc={doc} />);
        expect(meta.content).toBe('#121311');
    });

    it("THEME-09: a theme that sets no background leaves index.html's", () => {
        const { doc, meta } = page();
        render(<BarColoured theme={{ colors: { accent: '#2f6b3a' } }} doc={doc} />);
        expect(meta.content).toBe('#121311');
    });

    it('fails loud when the page has no theme-color to set', () => {
        const doc = document.implementation.createHTMLDocument();
        expect(() =>
            render(<BarColoured theme={{ colors: { appBg: '#0b1a2c' } }} doc={doc} />),
        ).toThrow(/no <meta name="theme-color">/);
    });
});

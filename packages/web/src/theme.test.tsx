import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from './testing/render.js';
import { themeVariables, useApplyTheme } from './theme.js';
import { slotMutedInk, TAB_PLATE_TINT, type PackTheme } from '@gameslate/sdk';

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

describe("THEME-08: an item's slot", () => {
    const css = fs.readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8');
    /* every rule that draws a slot or the lettering on it */
    const slotRules = [
        ...css.matchAll(/([^{}]*(?:\.mm-mask-(?:slot|fallback)|\.slot-count)[^{}]*)\{([^}]*)\}/g),
    ];

    it('fills a slot and writes on it in the slot colours, never the surface or the ink', () => {
        const declarations = slotRules.flatMap(([, , body]) =>
            (body ?? '').split(';').filter(d => /^\s*(background|color|border-color)\s*:/.test(d)),
        );
        expect(declarations.length).toBeGreaterThan(5);
        expect(
            declarations.filter(d =>
                /var\(--(surface|surface-subtle|ink|ink-strong|muted)\)/.test(d),
            ),
        ).toEqual([]);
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

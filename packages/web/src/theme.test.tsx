import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from './testing/render.js';
import { themeVariables, useApplyTheme } from './theme.js';
import { TAB_PLATE_TINT, type PackTheme } from '@gameslate/sdk';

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
    ])('%s', (_, colors, want) => {
        expect(themeVariables(colors)).toEqual(want);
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

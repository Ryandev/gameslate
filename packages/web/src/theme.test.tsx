import { describe, expect, it } from 'vitest';
import { render } from './testing/render.js';
import { themeVariables, useApplyTheme } from './theme.js';
import type { PackTheme } from '@gameslate/sdk';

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

function Themed({ colors, root }: { colors: PackTheme['colors']; root: HTMLElement }) {
    useApplyTheme(colors, root);
    return null;
}

describe('useApplyTheme', () => {
    it("sets the game's colours, and takes them off when the game changes", () => {
        const root = document.createElement('div');
        const r = render(<Themed colors={{ accent: '#2f6b3a' }} root={root} />);
        expect(root.style.getPropertyValue('--accent')).toBe('#2f6b3a');
        r.rerender(<Themed colors={{ appBg: '#000000' }} root={root} />);
        expect(root.style.getPropertyValue('--accent')).toBe('');
        expect(root.style.getPropertyValue('--app-bg')).toBe('#000000');
        r.rerender(<Themed colors={undefined} root={root} />);
        expect(root.style.getPropertyValue('--app-bg')).toBe('');
    });
});

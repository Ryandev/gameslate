import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { NoGameSteps } from './NoGameSteps.js';

describe('NoGameSteps', () => {
    it('SHELL-57: says how to start a game and what happens then, in short steps', () => {
        const r = render(<NoGameSteps lastPlayed={null} pairing={undefined} screens={1} />);
        const steps = [...r.container.querySelectorAll('ol li')].map(li => li.textContent);
        expect(steps).toEqual([
            'On your PC, start a game through GameSlate.',
            'Keep this page open: it switches to the game by itself.',
            'The Map then shows where you are, with the other pages beside it.',
        ]);
        expect(r.container.querySelector('main.fm-main')).not.toBeNull();
    });

    it('SHELL-57: names the last game played as a place to start, as text only', () => {
        const r = render(<NoGameSteps lastPlayed="Test Game" pairing={undefined} screens={1} />);
        expect(r.container.querySelector('ol li')?.textContent).toBe(
            'On your PC, start a game through GameSlate, such as Test Game.',
        );
        /* a title is the plugin's text: shown as written, never read as markup */
        const odd = render(
            <NoGameSteps lastPlayed="<b>Odd</b> Game" pairing={undefined} screens={1} />,
        );
        expect(odd.container.querySelector('ol b')).toBeNull();
        expect(odd.container.querySelector('ol li')?.textContent).toContain('<b>Odd</b> Game');
    });

    it('SHELL-57: gives no steps of its own beyond these, and no link or button', () => {
        const r = render(<NoGameSteps lastPlayed="Test Game" pairing={undefined} screens={1} />);
        expect(r.container.querySelectorAll('ol li')).toHaveLength(3);
        expect(r.container.querySelector('a, button')).toBeNull();
    });
});

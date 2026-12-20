import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { UnreadGameBanner } from './UnreadGameBanner.js';

const notice =
    'Launch Perfect Dark through GameSlate to read it: in Steam, set its launch options to ~/.local/bin/gameslate run -- %command%';

describe('UnreadGameBanner', () => {
    it('tells the player how to launch a game GameSlate may not read, with the launch option', () => {
        const r = render(<UnreadGameBanner detail={notice} gameRunning={false} />);
        expect(r.container.querySelector('[role="status"]')?.textContent).toBe(notice);
    });

    it.each([
        ['once a game streams', notice, true],
        ['when nothing is running', null, false],
    ])('shows nothing %s', (_, detail, gameRunning) => {
        expect(render(<UnreadGameBanner detail={detail} gameRunning={gameRunning} />).text()).toBe(
            '',
        );
    });
});

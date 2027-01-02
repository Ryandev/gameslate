import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashOfHelpQuestion } from '../settings/settings-route.js';
import { HelpFromAddress } from '../panels/HelpPage.js';
import { NetworkProvider } from '../panels/NetworkSwitch.js';
import { render } from '../testing/render.js';
import { NETWORK_ON } from '../testing/shareNetwork.js';
import { NoGameSteps } from './NoGameSteps.js';
import { SetupAskProvider } from './SetupAsk.js';
import { UnreadGameBanner } from './UnreadGameBanner.js';

const STEAM =
    'Launch Perfect Dark through Mabel to read it: in Steam, set its launch options to ~/.local/bin/mabel run -- %command%';
const N64 = `${STEAM} (for ChimeraOS's N64 launcher, use ~/.local/bin/n64-mabel)`;
const LINE =
    "Perfect Dark is running, but Mabel can't read it. Close it, then start it through Mabel.";

/* the line over the page it belongs to, as the shell has them */
const overPage = (notice: string) =>
    render(
        <SetupAskProvider notice={notice}>
            <UnreadGameBanner detail={notice} gameRunning={false} />
            <NoGameSteps />
        </SetupAskProvider>,
        { attached: true },
    );

describe('UnreadGameBanner', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        window.location.hash = '';
    });

    it.each([
        ['a PC game', STEAM],
        ['a game in an emulator', N64],
    ])(
        'SHELL-85: %s started without Mabel has a short line with its name and a button, and no command',
        (_what, notice) => {
            const drawn = render(<UnreadGameBanner detail={notice} gameRunning={false} />);
            const line = drawn.container.querySelector('[role="status"]');
            expect(line?.querySelector('p')?.textContent).toBe(LINE);
            expect(line?.querySelector('button')?.textContent).toBe('Show me how');
            expect(drawn.text()).not.toContain('.local/bin');
        },
    );

    it('SHELL-85: Show me how opens the steps on the page under it, in view and in focus, and a second press leaves them open', () => {
        vi.stubGlobal('fetch', () => new Promise(() => {}));
        const seen: Element[] = [];
        Element.prototype.scrollIntoView = function (this: Element) {
            seen.push(this);
        };
        const drawn = overPage(STEAM);
        expect(drawn.container.querySelector('.no-game-q-body')).toBeNull();
        for (const presses of [1, 2]) {
            drawn.click(drawn.button('Show me how'));
            expect(seen).toHaveLength(presses);
            expect(drawn.container.querySelector('.no-game-q.is-open')).toBe(seen[0]);
            expect(drawn.container.querySelectorAll('[data-launch-line]')).toHaveLength(2);
            expect(document.activeElement?.textContent).toBe('How do I set up Mabel with my game?');
        }
        expect(window.location.hash).toBe('');
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('SHELL-85: Show me how lights the PC’s own side again, whichever was read before, on the page and in Settings → Help', async () => {
        for (const [pcOs, own, other] of [
            ['other', 'Linux', 'Windows'],
            ['windows', 'Windows', 'Linux'],
        ] as const)
            for (const inHelp of [false, true]) {
                const pc = { ...NETWORK_ON, pcOs, windowsGames: true };
                vi.stubGlobal('fetch', () => Promise.resolve(Response.json(pc)));
                window.location.hash = inHelp ? hashOfHelpQuestion('set-up') : '';
                const drawn = render(
                    <NetworkProvider told={null}>
                        <SetupAskProvider notice={STEAM}>
                            <UnreadGameBanner detail={STEAM} gameRunning={false} />
                            {inHelp ? <HelpFromAddress /> : <NoGameSteps />}
                        </SetupAskProvider>
                    </NetworkProvider>,
                    { attached: true },
                );
                await act(async () => new Promise(resolve => setTimeout(resolve, 5)));
                const sides = () => [...drawn.container.querySelectorAll('.choice-row')];
                const lit = () => drawn.container.querySelector('.is-chosen')?.textContent;
                const showMeHow = () => drawn.click(drawn.button('Show me how'));
                showMeHow();
                expect(lit()).toBe(own);
                const side = sides().find(each => each.textContent === other);
                drawn.click(side?.querySelector('input') ?? undefined);
                expect(lit()).toBe(other);
                showMeHow();
                expect(lit()).toBe(own);
                /* and with the question closed by hand at its own address */
                drawn.click(drawn.button('How do I set up Mabel with my game?'));
                expect(lit()).toBeUndefined();
                showMeHow();
                expect(lit()).toBe(own);
                drawn.unmount();
                drawn.container.remove();
            }
    });

    it('SHELL-85: with another page in front it opens the steps of Settings → Help', () => {
        const drawn = render(
            <SetupAskProvider notice={STEAM}>
                <UnreadGameBanner detail={STEAM} gameRunning={false} />
            </SetupAskProvider>,
        );
        drawn.click(drawn.button('Show me how'));
        expect(window.location.hash).toBe(hashOfHelpQuestion('set-up'));
    });

    it('SHELL-85: the steps say how a game in an emulator is started, by the launcher the PC named', () => {
        vi.stubGlobal('fetch', () => new Promise(() => {}));
        const steps = (notice: string) => {
            const drawn = overPage(notice);
            drawn.click(drawn.button('Show me how'));
            return drawn.container.querySelector('.no-game-q-body')?.textContent;
        };
        expect(steps(N64)).toContain(
            "In an emulatorFor ChimeraOS's N64 launcher, use ~/.local/bin/n64-mabel. Start the game itself, not the emulator's menu.From Steam",
        );
        expect(steps(N64)).not.toContain('Using an emulator?');
        expect(steps(STEAM)).not.toContain('In an emulator');
        expect(steps(STEAM)).toContain('Using an emulator?');
    });

    it('says anything else as the PC words it, with no button', () => {
        const blocked = 'Not read: Perfect Dark is blocked in Settings.';
        const drawn = render(<UnreadGameBanner detail={blocked} gameRunning={false} />);
        expect(drawn.container.querySelector('[role="status"]')?.textContent).toBe(blocked);
        expect(drawn.container.querySelector('button')).toBeNull();
    });

    it.each([
        ['once a game streams', STEAM, true],
        ['when nothing is running', null, false],
    ])('shows nothing %s', (_, detail, gameRunning) => {
        expect(render(<UnreadGameBanner detail={detail} gameRunning={gameRunning} />).text()).toBe(
            '',
        );
    });
});

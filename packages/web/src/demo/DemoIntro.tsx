import { HERO_VIDEO_PATH } from './heroVideo.js';

/** The site's front page, which says what GameSlate is (docs/specs/site.md): the demo is in its
 * `demo/` folder. */
export const ABOUT_URL = '../';
/** Where to get GameSlate: the README's install section, and the releases. */
export const INSTALL_URL = 'https://github.com/Ryandev/gameslate#install';
export const RELEASES_URL = 'https://github.com/Ryandev/gameslate/releases/latest';

/**
 * The top of the demo page (DEMO-26): one line on what the page shows and the install link, kept
 * short so the game and the app beside it start right under it. The film shows when the build
 * has one (the page's data says so, so no request is made to find out).
 */
export function DemoIntro(props: { film: boolean }) {
    return (
        <header className="demo-hero-block" aria-label="About this demo">
            <div className="demo-hero-text">
                <p className="demo-kicker">
                    <a href={ABOUT_URL}>GameSlate</a> · live demo
                </p>
                <h1 className="demo-title">Play the game, watch the app follow it</h1>
                <p className="demo-lede">
                    Freedoom runs in your browser, and the GameSlate app beside it reads the game as
                    it plays. Nothing to install, and nothing leaves this page.
                </p>
            </div>
            <p className="demo-cta">
                <a className="demo-btn demo-btn-ghost demo-about" href={ABOUT_URL}>
                    About GameSlate
                </a>
                <a className="demo-btn" href={INSTALL_URL} rel="noopener noreferrer">
                    Install GameSlate
                </a>
            </p>
            {props.film && (
                <video
                    className="demo-hero"
                    src={HERO_VIDEO_PATH}
                    controls
                    muted
                    playsInline
                    preload="none"
                    data-testid="hero-video"
                />
            )}
        </header>
    );
}

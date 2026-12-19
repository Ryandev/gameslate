import { HERO_VIDEO_PATH } from './heroVideo.js';

/** Where to get GameSlate: the README's install section, and the releases. */
export const INSTALL_URL = 'https://github.com/Ryandev/gameslate#install';
export const RELEASES_URL = 'https://github.com/Ryandev/gameslate/releases/latest';

const STEPS = [
    ['1', 'Play', 'Click the game, then use the arrow keys or the buttons under it.'],
    ['2', 'Watch', 'The map and your position in the app follow you as you move.'],
    ['3', 'Install', 'Run it on your own PC, beside your own games.'],
] as const;

/**
 * The top of the demo page, for a visitor who has never heard of GameSlate: what it is, what to
 * do, and the film when the build has one (the page's data says so, so no request is made to
 * find out).
 */
export function DemoIntro(props: { film: boolean }) {
    return (
        <header className="demo-hero-block" aria-label="About this demo">
            <p className="demo-kicker">Live demo · nothing to install</p>
            <h1 className="demo-title">A second screen for the game you are playing</h1>
            <p className="demo-lede">
                GameSlate reads your game while you play and draws the map, your items and your
                progress beside it. Play Freedoom below and watch the companion follow.
            </p>
            <p className="demo-cta">
                <a className="demo-btn" href="#game">
                    Play the game
                </a>
                <a className="demo-btn demo-btn-ghost" href={INSTALL_URL} rel="noopener noreferrer">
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
            <ol className="demo-steps">
                {STEPS.map(([n, title, text]) => (
                    <li key={n}>
                        <span className="demo-step-n">{n}</span>
                        <strong>{title}</strong>
                        {text}
                    </li>
                ))}
            </ol>
        </header>
    );
}

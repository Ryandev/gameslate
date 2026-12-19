import { useEffect, useState } from 'react';
import { hasHeroVideo, HERO_VIDEO_PATH } from './heroVideo.js';

/** Where to get GameSlate: the README's install section, and the releases. */
export const INSTALL_URL = 'https://github.com/Ryandev/gameslate#install';
export const RELEASES_URL = 'https://github.com/Ryandev/gameslate/releases/latest';

/** The top of the demo page: what this is, the film when the build has one, and how to install. */
export function DemoIntro() {
    const [film, setFilm] = useState(false);
    useEffect(() => {
        let cancelled = false;
        void hasHeroVideo(window.fetch.bind(window)).then(has => {
            if (!cancelled) setFilm(has);
        });
        return () => {
            cancelled = true;
        };
    }, []);
    return (
        <section className="demo-intro" aria-label="About this demo">
            <h1 className="demo-intro-title">GameSlate, in your browser</h1>
            <p>
                A second screen for the game you are playing. Here it follows Freedoom, running
                beside it. Nothing to install, and nothing leaves this page.
            </p>
            {film && (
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
            <p className="demo-install">
                <a href={INSTALL_URL} rel="noopener noreferrer">
                    Install GameSlate
                </a>{' '}
                ·{' '}
                <a href={RELEASES_URL} rel="noopener noreferrer">
                    Latest release
                </a>
            </p>
        </section>
    );
}

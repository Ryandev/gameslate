import { RELEASES_URL } from './DemoIntro.js';

/** The quiet end of the page: the latest release and every notice the page owes (DEMO-10). */
export function DemoFooter() {
    return (
        <footer className="demo-footer">
            <p>
                <a href={RELEASES_URL} rel="noopener noreferrer">
                    Latest release
                </a>{' '}
                ·{' '}
                <a href="https://github.com/Ryandev/gameslate" rel="noopener noreferrer">
                    GameSlate source
                </a>
            </p>
            <p className="demo-notices">
                Freedoom is free software under the BSD licence:{' '}
                <a href="licences/COPYING-freedoom.txt">notice</a>,{' '}
                <a href="licences/freedoom-CREDITS.txt">credits</a>. The engine, Chocolate Doom for
                WebAssembly, is GPL-2: <a href="licences/GPL-2.0.txt">licence</a>,{' '}
                <a href="licences/SOURCE-OFFER.txt">source offer</a>. GameSlate is under the GNU
                GPL, version 3 or later: <a href="LICENSE.txt">licence</a>. The plugin that reads
                the game carries code from other projects:{' '}
                <a href="licences/idtech1-plugin-THIRD_PARTY_LICENSES.txt">licences</a>,{' '}
                <a href="licences/idtech1-plugin-THIRD_PARTY_NOTICES.md">notices</a>. The sandbox
                that runs the plugin is QuickJS, MIT:{' '}
                <a href="licences/quickjs-emscripten-LICENSE.txt">licence</a>. This page sends
                nothing anywhere.
            </p>
        </footer>
    );
}

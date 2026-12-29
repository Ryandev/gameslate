import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { ShareSheet } from './ShareSheet.js';

/* STEAMENTRY-21 (#1088): the QR pop-up on a TV. jsdom has no layout, so the rules are held as the
 * stylesheet writes them and the sizes by tools/ui-check-steam-qr.mjs in the browsers. */

const css = readFileSync(path.join(import.meta.dirname, 'settings-shell.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
);
const styles = readFileSync(path.join(import.meta.dirname, '..', 'styles.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
);
const body = (selector: string): string => {
    const at = css.indexOf(`${selector} {`);
    if (at < 0) throw new Error(`no rule for ${selector}`);
    return css.slice(at, css.indexOf('}', at));
};

describe('STEAMENTRY-21: the QR pop-up is the whole screen’s, not the page column’s', () => {
    it('is a direct child of Settings’ column, whose rule `.settings-own > *` would make it 560 px wide', () => {
        const r = render(
            <div className="settings-own">
                <ShareSheet
                    url="https://pc.local:1/"
                    addressLink={null}
                    onClose={() => undefined}
                />
            </div>,
        );
        expect(r.container.querySelector('.settings-own > .settings-backdrop')).not.toBeNull();
        expect(body('.settings-own > *')).toMatch(/max-width:\s*560px/);
    });

    it('the backdrop takes the screen back from that rule: no maximum, and a width that follows its insets', () => {
        const rule = body('.settings-own > .settings-backdrop');
        expect(rule).toMatch(/width:\s*auto/);
        expect(rule).toMatch(/max-width:\s*none/);
    });

    it('on a screen of 900 px or more the sheet is wider and the code is sized by the height as well as the width', () => {
        const at = css.indexOf('@media (min-width: 900px)');
        expect(at).toBeGreaterThan(0);
        const media = css.slice(at, css.indexOf('\n}\n', css.indexOf('.share-qr', at)) + 3);
        expect(media).toMatch(
            /\.settings-own \.share-sheet \.share-qr\s*\{\s*width: clamp\(240px, min\(60vw, 42vh, calc\(90dvh - 430px\)\), 560px\)/,
        );
        /* the sheet's own limit, which the height term above is taken from (SETTINGS modal) */
        expect(styles).toMatch(/\.settings-modal \{[^}]*max-height: 90dvh/);
        expect(media).toMatch(/\.settings-own \.share-sheet\s*\{[^}]*max-width: 680px/);
    });
});

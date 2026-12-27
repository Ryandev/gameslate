/*
 * SETTINGS-82 in the browser: the camera button beside Look up is a fingertip tall and wide, and
 * sits on the same row as the field and Look up at phone width. Runs on Settings → Plugins' list, where
 * Add plugin is, with its sections open (the demo's page is the PC's own, which may change plugins).
 */

import { openPluginsList } from './ui-check-nav.mjs';

const TOUCH_PX = 44;

/** What the page draws for the camera button, the field and Look up in the Add plugin row. */
function measureRow() {
    const box = el => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
            top: r.top,
            bottom: r.bottom,
            left: r.left,
            right: r.right,
            w: r.width,
            h: r.height,
        };
    };
    const row = document.querySelector('.plugin-add form');
    return {
        camera: box(row?.querySelector('.plugin-qr-btn')),
        field: box(row?.querySelector('input[type="url"]')),
        lookUp: box(
            [...(row?.querySelectorAll('button') ?? [])].find(b => b.textContent === 'Look up'),
        ),
        viewport: window.innerWidth,
    };
}

export async function checkQrButton(page, game, expect) {
    /* Add plugin is at the foot of the Plugins list (SETTINGS-319), not on a plugin's page */
    await openPluginsList(page);
    const m = await page.evaluate(measureRow);
    expect(game, m.camera !== null, 'Settings: Add plugin has no camera button (SETTINGS-80)');
    if (!m.camera || !m.field || !m.lookUp) return;
    /* the button's own box is the touch area: the ::after overlay of other buttons isn't relied on */
    expect(
        game,
        m.camera.w >= TOUCH_PX && m.camera.h >= TOUCH_PX,
        `Settings: the camera button is ${Math.round(m.camera.w)}x${Math.round(m.camera.h)}, under ${TOUCH_PX}px (SETTINGS-82)`,
    );
    const sameRow = (a, b) => a.top < b.bottom && b.top < a.bottom;
    expect(
        game,
        sameRow(m.camera, m.field) && sameRow(m.camera, m.lookUp),
        'Settings: the camera button is not on the same row as the field and Look up (SETTINGS-82)',
    );
    expect(
        game,
        m.lookUp.right <= m.viewport && m.camera.right <= m.lookUp.left + 1,
        'Settings: the camera button and Look up do not fit the phone width (SETTINGS-82)',
    );
}

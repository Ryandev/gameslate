import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { DemoFooter } from './DemoFooter.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

describe('the demo page footer', () => {
    it("DEMO-10: the page links the Freedoom notice, the GPL-2, GameSlate's GPL, the source offer, the plugin and sandbox licences", () => {
        const host = document.createElement('div');
        const root = createRoot(host);
        act(() => root.render(<DemoFooter />));
        const hrefs = [...host.querySelectorAll('a')].map(a => a.getAttribute('href'));
        expect(hrefs).toEqual(
            expect.arrayContaining([
                'licences/COPYING-freedoom.txt',
                'licences/freedoom-CREDITS.txt',
                'licences/GPL-2.0.txt',
                'LICENSE.txt',
                'licences/SOURCE-OFFER.txt',
                'licences/quickjs-emscripten-LICENSE.txt',
                'licences/idtech1-plugin-THIRD_PARTY_LICENSES.txt',
                'licences/idtech1-plugin-THIRD_PARTY_NOTICES.md',
            ]),
        );
        act(() => root.unmount());
    });
});

import type { PluginView } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { CORE_VERSION } from '../version.js';
import { AboutSection } from './AboutSection.js';

const plugin = (id: string, notices: boolean): PluginView => ({
    id,
    name: `Plugin ${id}`,
    version: '1.0.0',
    untested: false,
    updateNotices: [],
    installed: null,
    notices,
    features: { live: { available: true, on: true }, assets: { available: false, on: false } },
    games: [],
});

describe('Settings → About', () => {
    it('SETTINGS-20: says in one block of text what GameSlate is, its version, that it is free, where its source is, and who owns the games', () => {
        const r = render(<AboutSection plugins={[]} />);
        expect(r.container.querySelectorAll('.settings-plate')).toHaveLength(1);
        const lines = [...r.container.querySelectorAll('.about-text > p')].map(c => c.textContent);
        expect(lines).toEqual([
            "GameSlate is a second screen for PC games: maps, items, missions and help, live from the game you're playing.",
            `Version ${CORE_VERSION}`,
            'Free and open source (MIT licence). If you paid for GameSlate, you were charged by someone else: ask them for a refund.',
            'Source, issues and plugins on GitHub',
            "Not made or endorsed by any game's publisher. Game names belong to their owners. Pictures are built on your PC from your own game files.",
        ]);
        expect(
            r.container.querySelector('a[href="https://github.com/Ryandev/gameslate"]'),
        ).not.toBeNull();
    });

    it("SETTINGS-20: credits the fonts' licence and each plugin that ships notices", () => {
        const r = render(<AboutSection plugins={[plugin('n64', true), plugin('doom', false)]} />);
        const links = [...r.container.querySelectorAll('.about-credits a')].map(a => [
            a.textContent,
            a.getAttribute('href'),
        ]);
        expect(links).toEqual([
            ['Fonts: SIL Open Font License', '/fonts/OFL.txt'],
            ['Packages in the app: their licences', '/THIRD_PARTY_LICENSES.txt'],
            ['Plugin n64: third-party notices', '/api/plugin-notices/n64'],
        ]);
    });
});

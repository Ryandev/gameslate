import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { stockTheme } from './stock-theme.js';

/*
 * The browser's bar and the installed app's splash take their colour from index.html and the
 * manifest before any CSS loads: they are copies of the stock theme's background (THEME-09).
 */

const WEB = path.resolve(import.meta.dirname, '../packages/web');
const read = (file: string) => fs.readFileSync(path.join(WEB, file), 'utf8');

function appBg(): string {
    const bg = stockTheme().get('--app-bg');
    if (bg === undefined) throw new Error('the stock theme sets no --app-bg');
    return bg;
}

describe("the app's colour before its CSS loads", () => {
    it("THEME-09: index.html's theme-color is the stock theme's --app-bg", () => {
        const metas = [
            ...read('index.html').matchAll(/<meta name="theme-color" content="([^"]+)"/g),
        ];
        expect(metas.map(([, colour]) => colour?.toLowerCase())).toEqual([appBg()]);
    });

    it("THEME-09: an iPhone's home-screen app asks for a dark status bar, not the light default", () => {
        expect(read('index.html')).toContain(
            '<meta name="apple-mobile-web-app-status-bar-style" content="black" />',
        );
    });

    it("THEME-09: the manifest's theme and splash colours are the stock theme's --app-bg", () => {
        const manifest = JSON.parse(read('public/manifest.webmanifest')) as Record<string, string>;
        const colours = [manifest['theme_color'], manifest['background_color']];
        expect(colours.map(c => c?.toLowerCase())).toEqual([appBg(), appBg()]);
    });
});

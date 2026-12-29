import { describe, expect, it } from 'vitest';
import { steamSettingsProblems } from '../tools/ui-check-steam-settings.mjs';

/* STEAMENTRY-18 to 20: the judge of tools/ui-check-steam-settings.mjs fails, on made-up measurements,
 * a toast with the first focus, a page with nothing in focus or an unreached control, and a switch
 * that lost the focus; and a run that never met its subject. */

const page = (id: string, over = {}) => ({
    id,
    focus: 'control' as const,
    controls: 3,
    reached: 3,
    ...over,
});
const good = {
    first: { inBanner: false, onFirstItem: true },
    pages: ['connection', 'plugins', 'share', 'storage', 'about'].map(id => page(id)),
    inner: { found: true, focus: 'control' as const },
    sw: { found: true, changed: true, kept: true },
};

describe('ui-check-steam-settings: Settings by keys alone', () => {
    it('passes a Settings where every page has its first control in focus and the switch keeps it', () => {
        expect(steamSettingsProblems('x', good)).toEqual([]);
    });
    it('passes a page with no control, the way back in focus', () => {
        const m = {
            ...good,
            pages: [
                ...good.pages.slice(1),
                page('storage', { focus: 'way-back', controls: 0, reached: 0 }),
            ],
        };
        expect(steamSettingsProblems('x', m)).toEqual([]);
    });
    it('fails a toast with the first focus, and a first focus that is not the first item', () => {
        expect(
            steamSettingsProblems('x', { ...good, first: { inBanner: true, onFirstItem: false } }),
        ).toEqual(['x: a toast or banner has the focus when Settings opens']);
        expect(
            steamSettingsProblems('x', { ...good, first: { inBanner: false, onFirstItem: false } }),
        ).toEqual(['x: the first item of the list is not in focus when Settings opens']);
    });
    it('fails a page with nothing in focus, another control in focus, and one the arrows do not all reach', () => {
        const m = {
            ...good,
            pages: [
                ...good.pages.slice(2),
                page('storage', { focus: 'none' }),
                page('about', { focus: 'other' }),
                page('ai', { reached: 1 }),
            ],
        };
        expect(steamSettingsProblems('x', m)).toEqual([
            'x: storage: nothing is in focus once it has loaded',
            "x: about: the focus is not on the page's first control",
            'x: ai: the arrows reach 1 of its 3 controls',
        ]);
    });
    it("fails a game's own Permissions page with nothing in focus, or one never reached", () => {
        expect(
            steamSettingsProblems('x', { ...good, inner: { found: true, focus: 'none' } }),
        ).toEqual(["x: a game's own Permissions page: nothing is in focus"]);
        expect(
            steamSettingsProblems('x', { ...good, inner: { found: false, focus: 'none' } })[0],
        ).toContain('never met its subject');
    });
    it('names the controls the arrows do not reach', () => {
        const m = {
            ...good,
            pages: [...good.pages.slice(1), page('plugins', { reached: 2, missing: ['Details'] })],
        };
        expect(steamSettingsProblems('x', m)).toEqual([
            'x: plugins: the arrows reach 2 of its 3 controls (not: Details)',
        ]);
    });
    it('fails a switch that lost the focus to the redraw', () => {
        expect(
            steamSettingsProblems('x', {
                ...good,
                sw: { found: true, changed: true, kept: false },
            }),
        ).toEqual(['x: the focus left the switch after the PC answered']);
    });
    it('fails a run that never met its subject: few pages, no switch, or one that did not change', () => {
        expect(steamSettingsProblems('x', { ...good, pages: good.pages.slice(0, 2) })[0]).toContain(
            'never met its subject',
        );
        expect(
            steamSettingsProblems('x', {
                ...good,
                sw: { found: false, changed: false, kept: false },
            })[0],
        ).toContain('was not found');
        expect(
            steamSettingsProblems('x', {
                ...good,
                sw: { found: true, changed: false, kept: true },
            })[0],
        ).toContain('did not change');
    });
});

import { describe, expect, it } from 'vitest';
import type { PluginsResponse, UpdatesResponse } from '@mabelguide/sdk';
import { consentState, prompt } from '../testing/consent.js';
import { needsYouOf } from './needs-you.js';

/* what the PC says, cut to the fields the list reads */
function game(id: string, over: object = {}) {
    return { id, title: `Game ${id}`, blocked: false, maps: { state: 'none' }, ...over };
}
function plugins(games: object[], job: object | null = null, extra: object = {}): PluginsResponse {
    return {
        plugins: [{ id: 'soh', name: 'Ship', version: '1.0.0', games, installed: null, ...extra }],
        job,
    } as never;
}
const updater = (status: object): UpdatesResponse =>
    ({ updater: true, installed: '1.0.0', on: true, lastCheckAt: null, status }) as never;
const NO_PLUGINS = { on: true, lastCheckAt: null, lastSuccessAt: null, failure: null };
const none = { plugins: null, consent: null, updates: null };

describe('what waits on the player', () => {
    it('SETTINGS-342: with nothing known there is no row', () => {
        expect(needsYouOf(none)).toEqual([]);
        expect(needsYouOf({ ...none, updates: { updater: false, plugins: NO_PLUGINS } })).toEqual(
            [],
        );
    });

    it('SETTINGS-342: a first-time read question this screen may answer is a row that says Answer', () => {
        const rows = needsYouOf({
            ...none,
            consent: consentState({ prompts: [prompt({ promptId: 'q9' })] }),
        });
        expect(rows).toEqual([
            expect.objectContaining({
                key: 'read:q9',
                title: "Allow Ship of Harkinian to read Majora's Mask?",
                action: 'Answer',
                page: 'plugins',
            }),
        ]);
    });

    it('SETTINGS-344: a read question that asks to review says Review, as its title does', () => {
        const rows = needsYouOf({
            ...none,
            consent: consentState({ prompts: [prompt({ promptId: 'q9', kind: 'update' })] }),
        });
        expect(rows).toEqual([
            expect.objectContaining({
                key: 'read:q9',
                title: "Review what Ship of Harkinian now reads for Majora's Mask",
                action: 'Review',
            }),
        ]);
    });

    it('SETTINGS-342: a question another screen answers is not ours to list', () => {
        const consent = consentState({ prompts: [prompt({ canAnswer: false })] });
        expect(needsYouOf({ ...none, consent })).toEqual([]);
    });

    it.each([
        ['ready', 'Install', 'Mabel 2.0.0 is ready'],
        ['needs-yes', 'Review', 'Review Mabel 2.0.0'],
        ['install-failed', 'Try again', 'Mabel 2.0.0 didn’t install'],
    ])('SETTINGS-342: the app update %s is a row on the Updates page', (kind, action, title) => {
        const rows = needsYouOf({ ...none, updates: updater({ kind, version: '2.0.0' }) });
        expect(rows).toEqual([expect.objectContaining({ action, title, page: 'updates' })]);
    });

    it('SETTINGS-343: Mabel’s own update still being fetched or turned away is never listed', () => {
        for (const status of [
            { kind: 'available', version: '2.0.0' },
            { kind: 'checking' },
            { kind: 'up-to-date' },
            { kind: 'discarded', version: '2.0.0' },
            { kind: 'refused', reason: 'zip-mismatch' },
            { kind: 'no-key' },
        ])
            expect(needsYouOf({ ...none, updates: updater(status) })).toEqual([]);
    });

    it('SETTINGS-342: a game whose last build failed is a row, keyed by the plugin version and the game', () => {
        const failed = game('mm', { maps: { state: 'none', lastBuildFailed: true } });
        const rows = needsYouOf({ ...none, plugins: plugins([failed, game('oot')]) });
        expect(rows).toEqual([
            expect.objectContaining({
                key: 'build:soh@1.0.0:mm',
                action: 'Try again',
                page: 'games',
            }),
        ]);
        const next = needsYouOf({
            ...none,
            plugins: plugins([failed], null, { version: '1.1.0' }),
        });
        expect(next[0]?.key).toBe('build:soh@1.1.0:mm');
    });

    it('NOTICE-09: a build that failed is a row in Needs you, "The maps for <game> didn\'t build" with Try again, and a build that was cancelled or finished says nothing', () => {
        const failed = game('mm', { maps: { state: 'none', lastBuildFailed: true } });
        const rows = needsYouOf({ ...none, plugins: plugins([failed]) });
        expect(rows[0]).toMatchObject({
            title: 'The maps for Game mm didn’t build',
            action: 'Try again',
            /* the game's own page has the build button, not the plugin's */
            page: 'games',
            game: 'mm',
        });
        for (const state of ['cancelled', 'done']) {
            const ok = game('mm', { maps: { state: 'none' } });
            expect(
                needsYouOf({ ...none, plugins: plugins([ok], { state, gameId: 'mm' }) }),
            ).toEqual([]);
        }
    });

    it('SETTINGS-343: a failed build of a game blocked on purpose, or being built again, is never listed', () => {
        const maps = { state: 'none', lastBuildFailed: true };
        const blocked = plugins([game('mm', { maps, blocked: true })]);
        expect(needsYouOf({ ...none, plugins: blocked })).toEqual([]);
        const running = plugins([game('mm', { maps })], { gameId: 'mm', state: 'running' });
        expect(needsYouOf({ ...none, plugins: running })).toEqual([]);
        const other = plugins([game('mm', { maps })], { gameId: 'oot', state: 'running' });
        expect(needsYouOf({ ...none, plugins: other })).toHaveLength(1);
    });

    it('SETTINGS-343: a reading that is blocked, paused or waiting adds no row', () => {
        const consent = consentState({
            blockedAllowed: [{ game: { id: 'mm', name: 'MM' }, plugin: { id: 's', name: 'S' } }],
            waiting: [{ game: { id: 'mm', name: 'MM' }, plugin: { id: 's', name: 'S' } }],
        });
        expect(needsYouOf({ ...none, consent })).toEqual([]);
    });

    it('SETTINGS-342: the most urgent comes first: the question, the app update, then the plugins', () => {
        const rows = needsYouOf({
            plugins: plugins([game('mm', { maps: { state: 'none', lastBuildFailed: true } })]),
            consent: consentState({ prompts: [prompt()] }),
            updates: updater({ kind: 'ready', version: '2.0.0' }),
        });
        expect(rows.map(r => r.key.split(':')[0])).toEqual(['read', 'app', 'build']);
    });
});

import { describe, expect, it } from 'vitest';
import { consentState, pausedEntry, prompt } from '../testing/consent.js';
import type { TryAgain } from '../banners/stopped-words.js';
import { nowCard, type NowFacts } from './now-card.js';

const facts = (over: Partial<NowFacts> = {}): NowFacts => ({
    stream: 'not-streaming',
    live: true,
    pageStale: false,
    gameTitle: 'Doom',
    unreadNotice: null,
    readingStopped: null,
    gameSilent: false,
    consent: null,
    devices: 1,
    noPlugins: null,
    ...over,
});
const LAUNCH = 'Launch Doom through Mabel to read it: in Steam, set its launch options to x';
const UNREAD = 'A game is running, but Mabel isn’t reading it';
const doom = { ...pausedEntry(), game: { id: 'doom', name: 'Doom' } };

describe('what the card at the top of Settings says', () => {
    it('SETTINGS-896: with no game, that none runs, what to do and how to set one up; the last game is not named', () => {
        expect(nowCard(facts())).toEqual({
            playing: false,
            title: 'No game running',
            hint: 'Start a game and it’ll appear here.',
            action: 'set-up',
        });
    });

    it('SETTINGS-914: on Linux it says the game is started through Mabel; on Windows and before the PC says, it doesn’t', () => {
        const hint = (pcOs?: 'windows' | 'other') => nowCard(facts({ pcOs })).hint;
        expect(hint('other')).toBe(
            'On Linux, start your game through Mabel and it’ll appear here.',
        );
        expect(hint('windows')).toBe('Start a game and it’ll appear here.');
        expect(hint()).toBe('Start a game and it’ll appear here.');
    });

    it('SETTINGS-167: a game that streams is named, with nothing else to do about it', () => {
        expect(nowCard(facts({ stream: 'streaming' }))).toEqual({
            playing: true,
            title: 'Playing Doom',
            hint: null,
            action: null,
        });
    });

    it('REPORTS-60, SETTINGS-897: a game whose plugin stopped is named, in the words of the page it has no first state for', () => {
        const stopped = (next: TryAgain) =>
            nowCard(
                facts({
                    readingStopped: {
                        gameId: 'doom',
                        plugin: 'P',
                        game: 'Doom',
                        problemId: 1,
                        next,
                    },
                }),
            );
        expect(stopped({ kind: 'minutes', minutes: 2 })).toEqual({
            playing: false,
            title: 'Doom is running',
            hint: "Mabel can't read it yet, and tries again in 2 minutes. It'll appear here by itself.",
            action: 'no-show',
        });
        expect(stopped({ kind: 'over' })).toMatchObject({
            title: "Mabel can't read Doom",
            hint: "Your game isn't affected. To try again, save and restart Doom.",
        });
    });

    it.each<[string, Partial<NowFacts>, string, string | null]>([
        ['still connecting', { stream: 'unknown', live: false }, 'Connecting…', null],
        ['the PC out of reach', { live: false }, 'Can’t reach your PC', null],
        [
            'a page that can’t read the PC',
            { live: false, pageStale: true },
            'Can’t read your PC',
            null,
        ],
        [
            'a game allowed and on its way',
            { consent: consentState({ reading: [doom] }) },
            'Waiting for Doom…',
            null,
        ],
        ['a game started without Mabel', { unreadNotice: LAUNCH }, UNREAD, 'set-up'],
        [
            'the same, paused for an update, which its own strip says',
            { unreadNotice: LAUNCH, consent: consentState({ paused: [doom] }) },
            UNREAD,
            'no-show',
        ],
        [
            'a game in an unsupported version',
            { unreadNotice: 'Doom 9.9 is not supported' },
            UNREAD,
            'no-show',
        ],
        ['a game allowed that never sent anything', { gameSilent: true }, UNREAD, 'no-show'],
        ['a first question', { consent: consentState({ prompts: [prompt()] }) }, UNREAD, 'no-show'],
        [
            'a game put off with Not now',
            { consent: consentState({ waiting: [doom] }) },
            UNREAD,
            'no-show',
        ],
        [
            'a blocked game',
            { consent: consentState({ blockedAllowed: [doom] }) },
            UNREAD,
            'no-show',
        ],
    ])('SETTINGS-897: %s is never "No game running"', (_what, over, title, action) => {
        const said = nowCard(facts({ ...over, noPlugins: 'add' }));
        expect(said.title).toBe(title);
        expect(said.action).toBe(action);
        expect(said.playing).toBe(false);
    });

    it('SETTINGS-897: a pause or an update’s question with no game running is still "No game running"', () => {
        const consent = consentState({ paused: [doom], prompts: [prompt({ kind: 'update' })] });
        expect(nowCard(facts({ consent })).title).toBe('No game running');
    });

    it.each([
        ['asking', 'Checking for a game…', null],
        [
            'unread',
            'Can’t tell if a game is running',
            'Your PC didn’t say which plugins it has. Trying again…',
        ],
    ] as const)(
        'SETTINGS-900: with the plugins not known (%s) it claims nothing of games or plugins',
        (noPlugins, title, hint) => {
            expect(nowCard(facts({ noPlugins }))).toEqual({
                playing: false,
                title,
                hint,
                action: null,
            });
            /* what is known of a game is said all the same */
            expect(nowCard(facts({ noPlugins, stream: 'streaming' })).title).toBe('Playing Doom');
            expect(nowCard(facts({ noPlugins, gameSilent: true })).title).toBe(UNREAD);
        },
    );

    it.each([
        ['add', 'No game plugins', 'Mabel needs one to read a game.', 'plugins'],
        ['failed', 'No game plugins', 'They couldn’t be installed.', 'plugins'],
        ['coming', 'No game plugins yet', 'They’re on their way.', null],
    ] as const)(
        'SETTINGS-900: with no plugin (%s) it says so',
        (noPlugins, title, hint, action) => {
            expect(nowCard(facts({ noPlugins }))).toEqual({ playing: false, title, hint, action });
        },
    );
});

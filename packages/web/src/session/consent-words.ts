import { KnownWarningSchema, type ConsentPrompt } from './consent-messages.js';

/*
 * Every sentence of the first-time read prompt, the toast and the banners, in one place, in full
 * with slots for the names (docs/specs/settings.md, SETTINGS-116). The daemon sends ids and the
 * kind of each warning, never a sentence; the plugin's, the game's and the program's names are
 * the manifest's and the game's own text, put in the slots as text. The web app has no translation
 * system (not decided); when it has one, these are what it translates.
 */

type Warning = ConsentPrompt['warnings'][number];
type Matched = NonNullable<ConsentPrompt['build']>['matchedBy'];

export const WORDS = {
    title: (game: string) => `Read ${game}?`,
    titleAgain: (game: string) => `Read ${game} again?`,
    wants: (plugin: string, version: string) =>
        `${plugin} (${version}) wants to read this program's memory. It reads only this program, and doesn't change it.`,
    wantsMore: (plugin: string, version: string) => `${plugin} (${version}) now wants to read:`,
    labelProgram: 'Program:',
    labelFile: 'File:',
    labelBuild: 'Build:',
    labelStarted: 'Started:',
    unknownProgram: 'unknown',
    program: (name: string, pid: number | null) =>
        pid === null ? name : `${name} · process ${pid}`,
    matched: (how: Matched) =>
        how === 'build-id'
            ? 'matched by its build id'
            : how === 'image'
              ? 'matched by its game image'
              : how === 'header'
                ? 'matched by its header'
                : null,
    started: {
        'through-gameslate': 'through GameSlate',
        'found-running': 'found running',
    },
    listed: (build: string, asksAtStart = false) =>
        asksAtStart ? `build ${build}, asks when you start it` : `build ${build}`,
    allow: 'Allow',
    notNow: 'Not now',
    never: 'Never',
    readOnly: 'Answer on the PC or a paired screen.',
    answerFailed: (why: string) => `The answer wasn't taken: ${why}`,
    warning: (warning: Warning, plugin: string, game: string): string => {
        const known = KnownWarningSchema.safeParse(warning);
        if (!known.success)
            return 'There is a warning here this page is too old to show. Reload it.';
        const w = known.data;
        switch (w.kind) {
            case 'build-not-listed':
                return `This build isn't one ${plugin} lists for ${game}.`;
            case 'outside-game-folders':
                return 'This file is outside your game folders.';
            case 'hidden-in-home':
                return 'This file is in a hidden folder in your home folder.';
            case 'path-unseen':
                return "GameSlate can't see which file this is, so it can't tell whether it is in your game folders.";
            case 'folder-unchecked':
                return "GameSlate couldn't check whether this file is in your game folders.";
            case 'also-wanted':
                return `${w.plugin} also wants to read this program.`;
            case 'found-running':
                return "This program was already running; GameSlate didn't start it.";
        }
    },
    toast: (plugin: string, game: string) =>
        `Reading paused: ${plugin} wants to read more of ${game}.`,
    settingsLink: (plugin: string) => `Settings → ${plugin}`,
    bannerAsk: (game: string, plugin: string) =>
        `Not read: ${game} waits for your answer on what ${plugin} may read.`,
    bannerPaused: (game: string, plugin: string) =>
        `Not read: ${game} is paused until you decide what ${plugin} may read.`,
    /* SETTINGS-175: after Not now */
    bannerWaiting: (game: string) =>
        `${game} is running, but not read. Start it again to be asked.`,
    bannerBlocked: (game: string, plugin: string) =>
        `Not read: ${game} is blocked, although ${plugin} is allowed to read it.`,
};

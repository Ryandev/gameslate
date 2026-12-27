import type { JobStatus, PluginView } from '@gameslate/sdk';

/* A game's Maps card on its Settings page, decided from what the PC sends (SETTINGS-227 to 230):
 * the headline and the buttons of the ticket's table, and the words under them. */

export interface MapsCardInput {
    game: PluginView['games'][number];
    /** the PC's one build job, for any game */
    job: JobStatus | null;
    /** the plugin's files are all accepted (FILES-09) */
    filesAccepted: boolean;
}

export interface MapsButton {
    kind: 'build' | 'stop';
    /** Build, Rebuild or Stop */
    label: string;
    /** what pressing it does and costs */
    help: string;
    /** the folder a build starts from (`build` only) */
    folder?: string;
    /** why it can't be pressed now, said beside it */
    off?: string;
}

export interface MapsCard {
    headline: string;
    /** what is happening now, in words */
    now: string;
    buttons: MapsButton[];
    showDelete: boolean;
    deleteNote: string;
}

const AS_YOU_PLAY = 'Each area is built the first time you reach it, with a short wait.';
const BUILD_HELP =
    'Makes every area now, so there’s no waiting later. It takes a while and uses more disk space.';
const REBUILD_HELP = 'Makes every map again from the game’s files. It takes a while.';
const STOP_HELP =
    'Stops building every map. What’s built stays, and maps go back to being built as you play.';
const DELETE_NOTE = 'Deleting maps from this page isn’t available yet.';

const OFF = {
    folder: 'No folder with the game’s files was found.',
    files: 'Accept the plugin’s files first, in Settings → Plugins.',
    elsewhere: 'Another game’s maps are being built.',
} as const;

function whyOff(input: MapsCardInput, folder: string | undefined): string | undefined {
    if (input.job?.state === 'running') return OFF.elsewhere;
    if (!input.filesAccepted) return OFF.files;
    return folder === undefined ? OFF.folder : undefined;
}

function buildButton(input: MapsCardInput, label: string, help: string): MapsButton {
    const folder = input.game.sources.find(s => !s.blocked)?.folder;
    const off = whyOff(input, folder);
    return {
        kind: 'build',
        label,
        help,
        ...(folder === undefined ? {} : { folder }),
        ...(off === undefined ? {} : { off }),
    };
}

/** The card for a game: the state it is in, its buttons, and whether Delete is shown. */
export function mapsCardOf(input: MapsCardInput): MapsCard {
    const { game, job } = input;
    const card = (headline: string, now: string, buttons: MapsButton[], showDelete = false) => ({
        headline,
        now,
        buttons,
        showDelete,
        deleteNote: DELETE_NOTE,
    });
    if (game.build === undefined) {
        return card(
            'This game’s plugin builds no maps',
            'There is nothing to build for this game.',
            [],
        );
    }
    if (job?.state === 'running' && job.gameId === game.id) {
        const stop: MapsButton = { kind: 'stop', label: 'Stop', help: STOP_HELP };
        return card('Building every map…', `${job.done} of ${job.total} parts are done.`, [stop]);
    }
    const built = game.maps.state === 'built';
    if (game.blocked) {
        return card(
            'Maps are paused (the game’s files are off)',
            'No map is built while the game’s files are off.',
            [],
            built,
        );
    }
    switch (game.maps.state) {
        case 'built':
            return card(
                'Every map is built',
                'Every map is built, so nothing waits.',
                [buildButton(input, 'Rebuild', REBUILD_HELP)],
                true,
            );
        case 'none':
            return card('Maps are built as you play', AS_YOU_PLAY, [
                buildButton(input, 'Build', BUILD_HELP),
            ]);
        case 'unknown':
            return card(
                'The PC couldn’t say whether maps are built',
                'Nothing is known about the maps yet.',
                [buildButton(input, 'Build', BUILD_HELP)],
            );
    }
}

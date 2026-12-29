import type { PluginsResponse, PluginView, UpdatesResponse } from '@gameslate/sdk';
import type { ConsentState } from '../session/consent-messages.js';
import { needsOf, type NeedItem } from './settings-needs.js';

/* What waits on the player, from what the app already knows (SETTINGS-342, 343). Each source is
 * read as the PC sent it; nothing is made up, so a source that hasn't answered adds no row. */

export interface NeedsInputs {
    plugins: PluginsResponse | null | undefined;
    consent: ConsentState | null | undefined;
    updates: UpdatesResponse | null | undefined;
}

/** The first-time read questions this screen may answer; another screen's are not ours to list. */
function readQuestions(consent: ConsentState | null | undefined): NeedItem[] {
    return (consent?.prompts ?? [])
        .filter(p => p.canAnswer)
        .map(p => ({
            key: `read:${p.promptId}`,
            title:
                p.kind === 'first'
                    ? `Allow ${p.plugin.name} to read ${p.game.name}?`
                    : `Review what ${p.plugin.name} now reads for ${p.game.name}`,
            why: 'GameSlate asks before it reads a game',
            page: 'plugins',
            /* the word of the title's action, as the plugins page says it */
            action: p.kind === 'first' ? 'Answer' : 'Review',
        }));
}

/* the statuses of GameSlate's own update that wait on the player; the rest (still being fetched,
 * off, refused, discarded, put back) wait on nothing */
const APP_WAITS = {
    ready: {
        title: (v: string) => `GameSlate ${v} is ready`,
        why: 'It installs when no game is being read, or now',
        action: 'Install',
    },
    'needs-yes': {
        title: (v: string) => `Review GameSlate ${v}`,
        why: 'Its plugins ask to read more',
        action: 'Review',
    },
    'install-failed': {
        title: (v: string) => `GameSlate ${v} didn’t install`,
        why: 'This PC still runs the version before it',
        action: 'Try again',
    },
} as const;

/** GameSlate's own update when it waits on the player. */
function appUpdate(updates: UpdatesResponse | null | undefined): NeedItem[] {
    if (!updates?.updater) return [];
    const s = updates.status;
    if (s.kind !== 'ready' && s.kind !== 'needs-yes' && s.kind !== 'install-failed') return [];
    const w = APP_WAITS[s.kind];
    return [
        {
            key: `app:${s.kind}:${s.version}`,
            title: w.title(s.version),
            why: w.why,
            page: 'updates',
            action: w.action,
        },
    ];
}

/* only a built or never-built game carries the build record's word; an unknown one says nothing */
const lastBuildFailed = (maps: PluginView['games'][number]['maps']): boolean =>
    maps.state !== 'unknown' && maps.lastBuildFailed === true;

/** The games whose last map build failed and that the player hasn't blocked; one being built
 * again now waits on nothing. */
function failedBuilds(plugins: PluginsResponse | null | undefined): NeedItem[] {
    if (!plugins) return [];
    const running = plugins.job?.state === 'running' ? plugins.job.gameId : null;
    return plugins.plugins.flatMap(p =>
        p.games
            .filter(g => lastBuildFailed(g.maps) && !g.blocked && g.id !== running)
            .map((g): NeedItem => ({
                key: `build:${p.id}@${p.version}:${g.id}`,
                title: `The maps for ${g.title} didn’t build`,
                why: 'The last build failed',
                page: 'games',
                game: g.id,
                action: 'Try again',
            })),
    );
}

/** Every item waiting on the player now, most urgent first, before any dismissal. */
export function needsYouOf(inputs: NeedsInputs): NeedItem[] {
    return [
        ...readQuestions(inputs.consent),
        ...appUpdate(inputs.updates),
        ...needsOf(inputs.plugins?.plugins),
        ...failedBuilds(inputs.plugins),
    ];
}

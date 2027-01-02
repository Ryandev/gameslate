/* The plugins' part of Settings → Updates (docs/specs/updates.md, UPDATES-45): a line or two from what the PC
 * sends of the plugins and of their last check, and a row only for a plugin that wants the player. */
import {
    PLUGIN_CHECK_FAILURE_WORDS,
    type PluginUpdatesPart,
    type PluginView,
} from '@mabelguide/sdk';
import { installablePin, wantsMore } from '../settings/plugin-state.js';
import type { Sentence } from './updates-mabel.js';

export interface PluginRow {
    plugin: PluginView;
    /** drawn as the list does: "Needs your yes", "Not checked" */
    word: string;
}

export interface PluginsPart {
    /** false: nothing was checked, so no heading (UPDATES-45) */
    shown: boolean;
    sentences: Sentence[];
    rows: PluginRow[];
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** A waiting update the player does not have to answer: it installs by itself, or waits for a tap. */
type Waiting = 'tomorrow' | 'after-game' | 'available';

function waitingOf(plugin: PluginView, on: boolean): Waiting | null {
    const update = plugin.installed?.update ?? null;
    if (update !== null && update.wants.length === 0) {
        if (!update.automatic || !on) return 'available';
        return update.waitingForGame ? 'after-game' : 'tomorrow';
    }
    const pin = installablePin(plugin);
    return pin !== null && pin.wants.length === 0 ? 'available' : null;
}

function waitingLines(plugins: readonly PluginView[], on: boolean): Sentence[] {
    const all = plugins.map(p => waitingOf(p, on));
    const of = (kind: Waiting) => all.filter(w => w === kind).length;
    const lines: [number, string, string, string][] = [
        [of('tomorrow'), 'update installs', 'updates install', 'tomorrow.'],
        [of('after-game'), 'update installs', 'updates install', 'once you stop playing.'],
        [of('available'), 'update is', 'updates are', 'available.'],
    ];
    return lines
        .filter(([n]) => n > 0)
        .map(([n, one, many, rest]) => ({
            text: `${count(n, one, many)} ${rest}`,
            warn: false,
        }));
}

/** The plugins' part for the answer's `plugins` and the plugin list (undefined until it answers). */
export function pluginsPart(
    part: PluginUpdatesPart,
    on: boolean,
    list: readonly PluginView[] | undefined,
): PluginsPart {
    const plugins = list ?? [];
    const needYou = plugins.filter(wantsMore);
    const notChecked = plugins.filter(p => !wantsMore(p) && Boolean(p.installed?.checkError));
    const sentences: Sentence[] = [];
    if (needYou.length > 0)
        sentences.push({
            text: `${count(needYou.length, 'update needs', 'updates need')} your yes.`,
            warn: false,
        });
    sentences.push(...waitingLines(plugins, on));
    if (notChecked.length > 0)
        sentences.push({
            text: `${count(notChecked.length, 'plugin', 'plugins')} couldn't be checked.`,
            warn: true,
        });
    else if (part.failure !== null)
        sentences.push({ text: PLUGIN_CHECK_FAILURE_WORDS[part.failure], warn: true });
    /* a list not there yet, or never readable, says nothing: an empty one is "all up to date" only once it is known */
    const listKnown = list !== undefined;
    const shown = (part.lastSuccessAt !== null && listKnown) || sentences.length > 0;
    if (shown && sentences.length === 0) sentences.push({ text: 'All up to date.', warn: false });
    return {
        shown,
        sentences,
        rows: [
            ...needYou.map(plugin => ({ plugin, word: 'Needs your yes' })),
            ...notChecked.map(plugin => ({ plugin, word: 'Not checked' })),
        ],
    };
}

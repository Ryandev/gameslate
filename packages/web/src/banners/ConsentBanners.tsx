import { useEffect, useRef, useState } from 'react';
import type { ConsentState } from '../session/consent-messages.js';
import { WORDS } from '../session/consent-words.js';

/*
 * The pause as every screen shows it (docs/specs/settings.md): a toast when a pause begins
 * (SETTINGS-114) and a permanent banner under the bar until the dialog is answered (SETTINGS-115),
 * which says so when the game is blocked though the plugin's Allow is remembered (SETTINGS-117).
 * The words are the core's (consent-words.ts, SETTINGS-116); the names are text in their slots.
 */

type Entry = { game: { id: string; name: string }; plugin: { id: string; name: string } };

function SettingsLink({
    plugin,
    onOpen,
}: {
    plugin: Entry['plugin'];
    onOpen: (id: string) => void;
}) {
    return (
        <button type="button" className="text-link-btn" onClick={() => onOpen(plugin.id)}>
            {WORDS.settingsLink(plugin.name)}
        </button>
    );
}

/* A COPY of the opening of the daemon's `launchThroughGameSlate` (attach/direct-attach.ts), which
 * has no game id yet: the whole title between these words is what is compared.
 * tests/consent-launch-line.test.ts fails when either side's words change. */
const launchLine = (title: string) => `Launch ${title} through GameSlate to read it`;

/* A COPY of the daemon's `notReadNotice` (attach/reading-blocks.ts) for a game blocked in Settings
 * with no problem to tell: tests/consent-launch-line.test.ts fails when either side's words change. */
const blockedLine = (title: string) => `Not read: ${title} is blocked in Settings.`;

/** Whether a banner here is about the game a notice names, and so stands in its place: a paused
 * game's "Launch it through GameSlate" (SETTINGS-115), and a blocked game that still has an Allow's
 * "blocked in Settings" (SETTINGS-826), which its own banner says better. The notice carries no
 * game id, only the game's title; a paused game sends no state, so the page's own game says
 * nothing about it. */
export const consentSpeaksOf = (consent: ConsentState | null, notice: string | null): boolean =>
    consent !== null &&
    notice !== null &&
    ([...consent.paused, ...consent.blockedAllowed, ...consent.prompts].some(p =>
        notice.startsWith(launchLine(p.game.name)),
    ) ||
        consent.blockedAllowed.some(p => notice === blockedLine(p.game.name)));

/** Whether a game is running that the question or the waiting line is about: the no-game words
 * would contradict it (SHELL-60). */
export const consentHoldsGame = (consent: ConsentState | null | undefined): boolean =>
    consent != null &&
    consent.prompts.filter(q => q.kind === 'first').length + consent.waiting.length > 0;

/** The game the PC has allowed and is reading, whose first data is on its way: the page says it
 * waits for it (FIRSTRUN-22), not that no game streams. Its name is text in its slot; two games are
 * "A and B", more "A, B and 2 more". */
export const consentReadingGame = (consent: ConsentState | null | undefined): string | null => {
    const names = consent?.reading.map(r => r.game.name) ?? [];
    if (names.length === 0) return null;
    if (names.length <= 2) return names.join(' and ');
    return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
};

/** SETTINGS-115, 117: one permanent line a paused game and one a blocked-but-allowed game; no
 * close button. `skipGameId` is a game whose own "Launch it through GameSlate" line it replaces. */
export function ConsentBanners({
    consent,
    onOpenPlugin,
    inPopUp = null,
}: {
    consent: ConsentState | null;
    onOpenPlugin: (pluginId: string) => void;
    /** the question drawn as a pop-up instead (FIRSTRUN-16, 18): no line for it here */
    inPopUp?: string | null;
}) {
    if (!consent) return null;
    const asking = consent.prompts.filter(q => q.kind === 'first' && q.promptId !== inPopUp);
    const lines: Array<{
        key: string;
        entry: Entry;
        text: string;
        link?: boolean;
    }> = [
        ...asking.map(q => ({
            key: `ask:${q.promptId}`,
            entry: q,
            text: WORDS.bannerAsk(q.game.name, q.plugin.name),
        })),
        ...consent.waiting.map(p => ({
            key: `waiting:${p.plugin.id}:${p.game.id}`,
            entry: p,
            text: WORDS.bannerWaiting(p.game.name),
            link: false,
        })),
        ...consent.paused.map(p => ({
            key: `paused:${p.plugin.id}:${p.game.id}`,
            entry: p,
            text: WORDS.bannerPaused(p.game.name, p.plugin.name),
        })),
        ...consent.blockedAllowed.map(p => ({
            key: `blocked:${p.plugin.id}:${p.game.id}`,
            entry: p,
            text: WORDS.bannerBlocked(p.game.name, p.plugin.name),
        })),
    ];
    return (
        <>
            {lines.map(l => (
                <div key={l.key} className="unsupported-game consent-banner" role="status">
                    {l.text}
                    {l.link !== false && (
                        <>
                            {' '}
                            <SettingsLink plugin={l.entry.plugin} onOpen={onOpenPlugin} />
                        </>
                    )}
                </div>
            ))}
        </>
    );
}

const without = (set: ReadonlySet<string>, ids: readonly string[]) =>
    new Set([...set].filter(id => !ids.includes(id)));

/** How long a pause's toast stays: long enough to tap its link. */
export const CONSENT_TOAST_MS = 6000;

/** SETTINGS-114: the toast of each pause, once on this screen, gone by itself after the toast's
 * usual time (or when the pause is answered). */
export function ConsentToast({
    paused,
    onOpenPlugin,
    ms = CONSENT_TOAST_MS,
}: {
    paused: ConsentState['paused'];
    onOpenPlugin: (pluginId: string) => void;
    ms?: number;
}) {
    const seen = useRef(new Set<string>());
    const timers = useRef<number[]>([]);
    const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
    useEffect(() => {
        const fresh = paused.filter(p => !seen.current.has(p.pauseId));
        if (fresh.length === 0) return;
        for (const p of fresh) seen.current.add(p.pauseId);
        setShown(prev => new Set([...prev, ...fresh.map(p => p.pauseId)]));
        const ids = fresh.map(p => p.pauseId);
        /* not cleared when the next snapshot arrives: that would keep this toast up for good */
        timers.current.push(window.setTimeout(() => setShown(prev => without(prev, ids)), ms));
    }, [paused, ms]);
    /* the screen going away (or a dev double-run) drops the timers, and forgets what was seen so
     * the run that follows shows its toasts again */
    useEffect(
        () => () => {
            for (const t of timers.current) window.clearTimeout(t);
            timers.current = [];
            seen.current.clear();
        },
        [],
    );
    const now = paused.filter(p => shown.has(p.pauseId));
    if (now.length === 0) return null;
    return (
        <>
            {now.map(p => (
                <div key={p.pauseId} className="maps-build-toast consent-toast" role="status">
                    <p>
                        {WORDS.toast(p.plugin.name, p.game.name)}{' '}
                        <SettingsLink plugin={p.plugin} onOpen={onOpenPlugin} />
                    </p>
                </div>
            ))}
        </>
    );
}

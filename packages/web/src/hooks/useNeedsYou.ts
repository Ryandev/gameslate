import { useEffect, useMemo, useRef, useState } from 'react';
import { needsYouOf, type NeedsInputs } from '../settings/needs-you.js';
import { readDismissed, writeDismissed, type NeedItem } from '../settings/settings-needs.js';

/* A dismissal in one reader reaches the others on this device: the cog's number and the page both
 * call the hook (SETTINGS-347). The same page in another tab hears the storage event. */
const DISMISSED_EVENT = 'gameslate:needs-dismissed';

/** What waits on the player, minus what this device dismissed: the rows, their count, and the way
 * to dismiss one. The one list the home list, the page and the cog's number read (SETTINGS-347). */
export function useNeedsYou(inputs: NeedsInputs): {
    rows: readonly NeedItem[];
    count: number;
    dismiss: (key: string) => void;
} {
    const [gone, setGone] = useState(readDismissed);
    /* the latest set, so two dismissals in one tick build on each other */
    const latest = useRef(gone);
    latest.current = gone;
    /* what this reader dismissed, whether or not storage took it: a later storage event brings
     * back what others wrote, and never what was dismissed here (SETTINGS-345) */
    const mine = useRef<ReadonlySet<string>>(new Set());
    useEffect(() => {
        const onOther = (ev: Event) => {
            const sent: unknown = ev instanceof CustomEvent ? ev.detail : null;
            const heard = Array.isArray(sent)
                ? sent.filter((k): k is string => typeof k === 'string')
                : readDismissed();
            latest.current = new Set([...heard, ...mine.current]);
            setGone(latest.current);
        };
        window.addEventListener(DISMISSED_EVENT, onOther);
        window.addEventListener('storage', onOther);
        return () => {
            window.removeEventListener(DISMISSED_EVENT, onOther);
            window.removeEventListener('storage', onOther);
        };
    }, []);
    const { plugins, consent, updates } = inputs;
    const all = useMemo(
        () => needsYouOf({ plugins, consent, updates }),
        [plugins, consent, updates],
    );
    const rows = all.filter(n => !gone.has(n.key));
    const dismiss = (key: string) => {
        const next = writeDismissed(new Set(latest.current).add(key));
        mine.current = new Set([...mine.current, key]);
        latest.current = next;
        setGone(next);
        /* the answer says only whether a listener cancelled it, which nothing here does */
        void window.dispatchEvent(new CustomEvent(DISMISSED_EVENT, { detail: [...next] }));
    };
    return { rows, count: rows.length, dismiss };
}

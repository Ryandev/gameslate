import { useEffect, useState } from 'react';
import {
    DISMISSED_EVENT,
    readDismissed,
    writeDismissed,
    type NeedItem,
} from '../settings/settings-needs.js';

/** The "Needs you" items this device has not dismissed, and the way to dismiss one. Every reader
 * on the screen (the list, the cog's number) hears a dismissal at once (SETTINGS-202). */
export function useNeeds(all: readonly NeedItem[]) {
    const [gone, setGone] = useState(readDismissed);
    useEffect(() => {
        const again = () => setGone(readDismissed());
        window.addEventListener(DISMISSED_EVENT, again);
        return () => window.removeEventListener(DISMISSED_EVENT, again);
    }, []);
    const items = all.filter(n => !gone.has(n.key));
    const dismiss = (key: string) => writeDismissed(new Set(gone).add(key));
    return { items, dismiss };
}

import { useSyncExternalStore } from 'react';

/*
 * The reasons the PC gave for answers it refused, kept for the page and not for the screen that
 * showed them (SETTINGS-680): a Block pressed and refused after the page was left is still said
 * when the page returns, and only a success of the same control takes its reason away, never
 * another control's.
 */
export interface Refusals {
    /** the control `key` names was refused for `reason` */
    refuse: (key: string, reason: string) => void;
    /** the control `key` names succeeded */
    succeed: (key: string) => void;
    /** every reason, forgotten (a test's, between pages) */
    forgetAll: () => void;
    /** the latest reason still standing, or null */
    latest: () => string | null;
    subscribe: (listener: () => void) => () => void;
}

export function refusals(): Refusals {
    let held: ReadonlyMap<string, string> = new Map();
    const listeners = new Set<() => void>();
    const set = (next: ReadonlyMap<string, string>): void => {
        held = next;
        for (const l of [...listeners]) l();
    };
    return {
        refuse: (key, reason) => {
            const next = new Map(held);
            next.delete(key);
            set(next.set(key, reason));
        },
        succeed: key => {
            if (!held.has(key)) return;
            const next = new Map(held);
            next.delete(key);
            set(next);
        },
        forgetAll: () => set(new Map()),
        latest: () => [...held.values()].at(-1) ?? null,
        subscribe: listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}

/** The latest reason standing in `store`, redrawn when it changes. */
export function useLatestRefusal(store: Refusals): string | null {
    return useSyncExternalStore(store.subscribe, store.latest);
}

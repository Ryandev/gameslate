import type { ReactNode } from 'react';
import type { SettingsPageId } from '../settings/settings-route.js';

/* The line icons of Settings' list (SETTINGS-169): one per page, drawn in the text's colour. */
const PATHS: Record<
    SettingsPageId | 'awake' | 'uninstall' | 'restart' | 'phone' | 'chevron' | 'close',
    ReactNode
> = {
    needs: <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" />,
    connection: (
        <path d="M2 9a14 14 0 0 1 20 0M5 13a9 9 0 0 1 14 0M8.5 16.5a4 4 0 0 1 7 0M12 20h.01" />
    ),
    games: (
        <path d="M7 8h10a4 4 0 0 1 4 4v2a3 3 0 0 1-5 2l-1-1H9l-1 1a3 3 0 0 1-5-2v-2a4 4 0 0 1 4-4zM8 10v3M6.5 11.5h3M16 11h.01M18 13h.01" />
    ),
    plugins: <path d="M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10" />,
    permissions: <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6zM9 12l2 2 4-4" />,
    share: <path d="M12 3v12M7 8l5-5 5 5M5 13v6h14v-6" />,
    /* the sun of the approved mock-up: a disc with eight rays */
    awake: (
        <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </>
    ),
    spoilers: (
        <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6" />
    ),
    ai: <path d="M4 5h16v11H9l-5 4z" />,
    /* three tabs along a bar */
    tabs: <path d="M3 8h18v11H3zM3 8V5h6v3M9 8V5h6v3" />,
    /* the life ring of the approved picture */
    help: (
        <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5.6 5.6l3.9 3.9M14.5 14.5l3.9 3.9M18.4 5.6l-3.9 3.9M9.5 14.5l-3.9 3.9" />
    ),
    reading: (
        <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01" />
    ),
    storage: (
        <path d="M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
    ),
    updates: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
    report: <path d="M5 21V4M5 4h12l-2 4 2 4H5" />,
    about: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5h.01" />,
    uninstall: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
    restart: <path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v5h-5" />,
    phone: <path d="M3 7h11v12H3zM17 10h4v9h-4z" />,
    chevron: <path d="m9 6 6 6-6 6" />,
    close: <path d="M6 6l12 12M18 6 6 18" />,
};

export function SettingsIcon({ name, size = 22 }: { name: keyof typeof PATHS; size?: number }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
        >
            {PATHS[name]}
        </svg>
    );
}

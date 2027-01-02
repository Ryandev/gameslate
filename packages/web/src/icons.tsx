// Crisp 1.75px stroke SVG icons — zero Unicode dingbats or emojis anywhere in Mabel.
import type { ReactNode } from 'react';

/** The 24×24 round-cap stroke frame every icon here draws in (decorative: aria-hidden). */
function StrokeIcon(props: { size: number; strokeWidth?: string; children: ReactNode }) {
    return (
        <svg
            width={props.size}
            height={props.size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={props.strokeWidth ?? '1.75'}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {props.children}
        </svg>
    );
}

export function IconLock({ size = 12 }: { size?: number }) {
    return (
        <StrokeIcon size={size}>
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </StrokeIcon>
    );
}

export function IconSliders({ size = 15 }: { size?: number }) {
    return (
        <StrokeIcon size={size}>
            <line x1="4" y1="21" x2="4" y2="14" />
            <line x1="4" y1="10" x2="4" y2="3" />
            <line x1="12" y1="21" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12" y2="3" />
            <line x1="20" y1="21" x2="20" y2="16" />
            <line x1="20" y1="12" x2="20" y2="3" />
            <line x1="1" y1="14" x2="7" y2="14" />
            <line x1="9" y1="8" x2="15" y2="8" />
            <line x1="17" y1="16" x2="23" y2="16" />
        </StrokeIcon>
    );
}

export function IconCog({ size = 15 }: { size?: number }) {
    return (
        <StrokeIcon size={size}>
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </StrokeIcon>
    );
}

export function IconCompass({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <circle cx="12" cy="12" r="10" />
            <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
        </StrokeIcon>
    );
}

export function IconLocate({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <line x1="2" x2="5" y1="12" y2="12" />
            <line x1="19" x2="22" y1="12" y2="12" />
            <line x1="12" x2="12" y1="2" y2="5" />
            <line x1="12" x2="12" y1="19" y2="22" />
            <circle cx="12" cy="12" r="7" />
        </StrokeIcon>
    );
}

export function IconRoute({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <circle cx="6" cy="19" r="3" />
            <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
            <circle cx="18" cy="5" r="3" />
        </StrokeIcon>
    );
}

export function IconMap({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
            <line x1="9" y1="3" x2="9" y2="18" />
            <line x1="15" y1="6" x2="15" y2="21" />
        </StrokeIcon>
    );
}

export function IconPack({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
            <path d="m3.3 7 8.7 5 8.7-5" />
            <path d="M12 22V12" />
        </StrokeIcon>
    );
}

export function IconMissions({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
            <line x1="4" x2="4" y1="22" y2="15" />
        </StrokeIcon>
    );
}

export function IconChat({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </StrokeIcon>
    );
}

export function IconGamepad({ size = 16 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <path d="M6 8h12a4 4 0 0 1 4 4v3a3 3 0 0 1-5.4 1.8L15 15H9l-1.6 1.8A3 3 0 0 1 2 15v-3a4 4 0 0 1 4-4z" />
            <path d="M7 11v3M5.5 12.5h3" />
            <circle cx="15.5" cy="11.5" r=".6" />
            <circle cx="17.5" cy="13" r=".6" />
        </StrokeIcon>
    );
}

export function IconWrench({ size = 16 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </StrokeIcon>
    );
}

/** The arrow that marks a link which opens the browser. */
export function IconExternal({ size = 11 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="2.2">
            <path d="M7 17 17 7M8 7h9v9" />
        </StrokeIcon>
    );
}

export function IconSend({ size = 15 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="2">
            <line x1="12" y1="19" x2="12" y2="5" />
            <polyline points="5 12 12 5 19 12" />
        </StrokeIcon>
    );
}

export function IconArrowRight({ size = 12 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="3">
            <line x1="5" y1="12" x2="19" y2="12" />
            <polyline points="12 5 19 12 12 19" />
        </StrokeIcon>
    );
}

export function IconCheck({ size = 12 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="2.5">
            <polyline points="20 6 9 17 4 12" />
        </StrokeIcon>
    );
}

/** Unknown, not missing: a question mark in a dashed ring, for state the game isn't reporting. */
export function IconUnknown({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="2">
            <circle cx="12" cy="12" r="10" strokeDasharray="3.2 2.9" />
            <path d="M8.6 8.9a3.5 3.5 0 0 1 6.8 1.2c0 2.3-3.4 2.9-3.4 5" />
            <line x1="12" y1="18.4" x2="12.01" y2="18.4" strokeWidth="2.8" />
        </StrokeIcon>
    );
}

export function IconChevronDown({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="2">
            <path d="m6 9 6 6 6-6" />
        </StrokeIcon>
    );
}

/** A magnifier with a plus in it, or a minus. */
export function IconZoom({ out = false, size = 18 }: { out?: boolean; size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="2">
            <circle cx="10.5" cy="10.5" r="7" />
            <path d={`M15.6 15.6 21 21M7.5 10.5h6${out ? '' : 'M10.5 7.5v6'}`} />
        </StrokeIcon>
    );
}

export function IconPlus({ size = 20 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="2">
            <path d="M12 5v14M5 12h14" />
        </StrokeIcon>
    );
}

export function IconClose({ size = 13 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
        </StrokeIcon>
    );
}

export function IconCopy({ size = 13 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </StrokeIcon>
    );
}

export function IconSun({ size = 13 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <circle cx="12" cy="12" r="5" />
            <line x1="12" y1="1" x2="12" y2="3" />
            <line x1="12" y1="21" x2="12" y2="23" />
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
            <line x1="1" y1="12" x2="3" y2="12" />
            <line x1="21" y1="12" x2="23" y2="12" />
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
        </StrokeIcon>
    );
}

export function IconPin({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <path d="M20 10c0 5.5-8 12-8 12s-8-6.5-8-12a8 8 0 1 1 16 0Z" />
            <circle cx="12" cy="10" r="2.8" />
        </StrokeIcon>
    );
}

export function IconMoon({ size = 13 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.85">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </StrokeIcon>
    );
}

export function IconLayers({ size = 14 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <polygon points="12 2 2 7 12 12 22 7 12 2" />
            <polyline points="2 17 12 22 22 17" />
            <polyline points="2 12 12 17 22 12" />
        </StrokeIcon>
    );
}

export function IconBook({ size = 15 }: { size?: number }) {
    return (
        <StrokeIcon size={size} strokeWidth="1.8">
            <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
            <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
        </StrokeIcon>
    );
}

/** Every direction a move names, as the angle the right-pointing arrow turns and the words a screen
 * reader gets (PADREF-37, PADREF-71): one arrow for all of them. The last six are relative to the
 * way the player faces. */
const DIRECTIONS = {
    up: { turn: -90, name: 'Up' },
    down: { turn: 90, name: 'Down' },
    left: { turn: 180, name: 'Left' },
    right: { turn: 0, name: 'Right' },
    forward: { turn: 0, name: 'Forward' },
    back: { turn: 180, name: 'Back' },
    'up-forward': { turn: -45, name: 'Up and forward' },
    'down-forward': { turn: 45, name: 'Down and forward' },
    'up-back': { turn: -135, name: 'Up and back' },
    'down-back': { turn: 135, name: 'Down and back' },
    /* the N64's C buttons: the arrow of the same way, named for the button (PADREF-97) */
    'c-up': { turn: -90, name: 'C-Up' },
    'c-down': { turn: 90, name: 'C-Down' },
    'c-left': { turn: 180, name: 'C-Left' },
    'c-right': { turn: 0, name: 'C-Right' },
} satisfies Record<string, { turn: number; name: string }>;

export type IconNote = 'A' | keyof typeof DIRECTIONS;

export function IconNoteBadge({ note, size = 18 }: { note: IconNote; size?: number }) {
    if (note === 'A') {
        return (
            <span
                className="oca-note is-a"
                title="A Button"
                style={{ width: `${size}px`, height: `${size}px` }}
            >
                A
            </span>
        );
    }
    const dir = DIRECTIONS[note];
    return (
        <span
            className="oca-note is-c"
            role="img"
            aria-label={dir.name}
            title={dir.name}
            style={{ width: `${size}px`, height: `${size}px` }}
        >
            <svg
                width={Math.round(size * 0.62)}
                height={Math.round(size * 0.62)}
                viewBox="0 0 24 24"
                aria-hidden="true"
                style={{ transform: `rotate(${dir.turn}deg)` }}
            >
                {/* an arrow with a shaft: a diagonal shows which corner it means */}
                <path
                    d="M4 12h14M12 5.5l6.5 6.5-6.5 6.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </svg>
        </span>
    );
}

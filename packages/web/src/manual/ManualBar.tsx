import { useEffect, useRef } from 'react';
import type { ManualSection } from '@gameslate/sdk';

/** A moon we draw (REFMAN-21): the game's logo sits over it. */
function Moon() {
    return (
        <svg className="ref-moon" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="17" className="ref-moon-disc" />
            <circle cx="27" cy="15" r="14" className="ref-moon-bite" />
            <circle cx="12" cy="24" r="2" className="ref-moon-crater" />
            <circle cx="16" cy="31" r="1.4" className="ref-moon-crater" />
        </svg>
    );
}

export interface ManualBarProps {
    sections: readonly ManualSection[];
    current: string;
    onPick: (id: string) => void;
    /** the game's logo picture, when it has one and a story page is listed to open */
    logoSrc: string | null;
    onLogo: (() => void) | null;
}

/** The sub bar under the main tab bar (REFMAN-20, REFMAN-21): one entry a listed section, in the
 * pack's order; the picked one stays in view as the bar slides. */
export function ManualBar({ sections, current, onPick, logoSrc, onLogo }: ManualBarProps) {
    const strip = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const bar = strip.current;
        const tab = bar?.querySelector<HTMLElement>('[aria-current="page"]');
        if (!bar || !tab) return;
        bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
    }, [current]);
    return (
        <nav className="ref-bar" aria-label="Manual sections">
            {onLogo && (
                <button
                    type="button"
                    className="ref-logo"
                    aria-label="Open the story"
                    onClick={onLogo}
                >
                    <Moon />
                    {logoSrc && <img src={logoSrc} alt="" className="ref-logo-img" />}
                </button>
            )}
            <div className="ref-bar-strip" ref={strip}>
                {sections.map(s => (
                    <button
                        key={s.id}
                        type="button"
                        className="ref-bar-entry"
                        aria-current={s.id === current ? 'page' : undefined}
                        onClick={() => onPick(s.id)}
                    >
                        {s.title}
                    </button>
                ))}
            </div>
        </nav>
    );
}

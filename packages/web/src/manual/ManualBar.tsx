import { useCallback, useEffect, useRef, useState } from 'react';
import type { ManualSection } from '@gameslate/sdk';

/** The game's logo over the moon; one wider than about 2:1 is a smear at 28 px, so the moon is
 * left alone (REFMAN-37). */
function LogoImg({ src }: { src: string }) {
    const [wide, setWide] = useState(false);
    if (wide) return null;
    return (
        <img
            src={src}
            alt=""
            className="ref-logo-img"
            onLoad={e => setWide(e.currentTarget.naturalWidth > 2 * e.currentTarget.naturalHeight)}
        />
    );
}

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
    /* REFMAN-42: what lies off either end is said by a fade, so a bar cut clean does not read as all */
    const [off, setOff] = useState({ before: false, after: false });
    const measure = useCallback(() => {
        const bar = strip.current;
        if (!bar) return;
        const before = bar.scrollLeft > 1;
        const after = bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1;
        setOff(o => (o.before === before && o.after === after ? o : { before, after }));
    }, []);
    useEffect(() => {
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [measure, sections]);
    useEffect(() => {
        const bar = strip.current;
        const tab = bar?.querySelector<HTMLElement>('[aria-current="page"]');
        if (!bar || !tab) return;
        bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
        measure();
    }, [current, measure]);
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
                    {logoSrc && <LogoImg src={logoSrc} />}
                </button>
            )}
            <div
                className={`ref-bar-strip ${off.before ? 'has-before' : ''} ${off.after ? 'has-after' : ''}`}
                ref={strip}
                onScroll={measure}
            >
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

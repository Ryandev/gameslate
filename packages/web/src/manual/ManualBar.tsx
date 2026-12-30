import { useCallback, useEffect, useRef, useState } from 'react';
import type { ManualSection } from '@mabelguide/sdk';

export interface ManualBarProps {
    sections: readonly ManualSection[];
    current: string;
    onPick: (id: string) => void;
}

/** The sub bar under the main tab bar (REFMAN-20, REFMAN-21): one entry a listed section, in the
 * pack's order; the picked one stays in view as the bar slides. */
export function ManualBar({ sections, current, onPick }: ManualBarProps) {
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
        /* the titles' font can arrive after the first drawing, and widens the bar with no resize;
         * jsdom has no fonts */
        if (!('fonts' in document)) return;
        const { fonts } = document;
        fonts.addEventListener('loadingdone', measure);
        return () => fonts.removeEventListener('loadingdone', measure);
    }, [measure]);
    useEffect(() => {
        const bar = strip.current;
        const tab = bar?.querySelector<HTMLElement>('[aria-current="page"]');
        if (!bar || !tab) return;
        bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
        measure();
    }, [current, measure]);
    return (
        <nav className="ref-bar" aria-label="Manual sections">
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

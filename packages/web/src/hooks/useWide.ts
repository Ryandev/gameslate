import { useEffect, useState } from 'react';

/** The width from which a page draws for a tablet, as styles.css's own breakpoint does. */
const WIDE_QUERY = '(min-width: 700px)';

/** Whether the screen is tablet-wide now; a browser without `matchMedia` (a test's DOM) is wide. */
export function useWide(): boolean {
    const [wide, setWide] = useState(() =>
        typeof matchMedia === 'undefined' ? true : matchMedia(WIDE_QUERY).matches,
    );
    useEffect(() => {
        if (typeof matchMedia === 'undefined') return;
        const query = matchMedia(WIDE_QUERY);
        const read = () => setWide(query.matches);
        read();
        query.addEventListener('change', read);
        return () => query.removeEventListener('change', read);
    }, []);
    return wide;
}

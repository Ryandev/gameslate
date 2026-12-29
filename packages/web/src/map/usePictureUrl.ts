import { useEffect, useState } from 'react';
import { retryDelayMs } from '../session/retryDelay.js';

/* an <img> that failed stays failed under its address: a try that worked is drawn under its own */
const againUrl = (url: string, tries: number): string =>
    tries === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}again=${tries}`;

/**
 * The address a floor's painted picture is drawn from, and whether it has failed to load so far
 * (MAP-594). It is asked for beside the elements that draw it (the browser fetches it once), and
 * asked for again until it comes; `url` null: no picture is shown.
 */
export function usePictureUrl(url: string | null): { url: string | null; failed: boolean } {
    const [tried, setTried] = useState<{ of: string; tries: number; failed: boolean } | null>(null);
    useEffect(() => {
        if (url === null) return;
        let tries = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let picture: HTMLImageElement | null = null;
        const ask = () => {
            picture = new Image();
            picture.onload = () => {
                if (tries > 0) setTried({ of: url, tries, failed: false });
            };
            picture.onerror = () => {
                setTried({ of: url, tries, failed: true });
                tries += 1;
                timer = setTimeout(ask, retryDelayMs(tries));
            };
            picture.src = againUrl(url, tries);
        };
        ask();
        return () => {
            clearTimeout(timer);
            if (picture) picture.onload = picture.onerror = null;
        };
    }, [url]);
    if (url === null || tried?.of !== url) return { url, failed: false };
    return { url: tried.failed ? url : againUrl(url, tried.tries), failed: tried.failed };
}

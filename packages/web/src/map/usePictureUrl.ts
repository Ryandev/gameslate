import { useEffect, useState } from 'react';
import { retryDelayMs } from '../session/retryDelay.js';

/* an <img> that failed stays failed under its address: a try that worked is drawn under its own */
const againUrl = (url: string, tries: number): string =>
    tries === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}again=${tries}`;

/* asks for a picture until it comes: `from` 0 at once, else after a wait. Ends it: what it returns. */
function askUntilItComes(
    url: string,
    from: number,
    on: { came: (tries: number) => void; failed?: (tries: number) => void },
): () => void {
    let tries = from;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let picture: HTMLImageElement | null = null;
    const ask = () => {
        picture = new Image();
        picture.onload = () => on.came(tries);
        picture.onerror = () => {
            on.failed?.(tries);
            tries += 1;
            timer = setTimeout(ask, retryDelayMs(tries));
        };
        picture.src = againUrl(url, tries);
    };
    if (from === 0) ask();
    else timer = setTimeout(ask, retryDelayMs(from));
    return () => {
        clearTimeout(timer);
        if (picture) picture.onload = picture.onerror = null;
    };
}

/**
 * The address a floor's painted picture is drawn from, and whether it has failed to load so far
 * (MAP-594). It is asked for beside the elements that draw it (the browser fetches it once), and
 * asked for again until it comes; `url` null: no picture is shown.
 */
export function usePictureUrl(url: string | null): { url: string | null; failed: boolean } {
    const [tried, setTried] = useState<{ of: string; tries: number; failed: boolean } | null>(null);
    useEffect(() => {
        if (url === null) return;
        return askUntilItComes(url, 0, {
            came: tries => {
                if (tries > 0) setTried({ of: url, tries, failed: false });
            },
            failed: tries => setTried({ of: url, tries, failed: true }),
        });
    }, [url]);
    if (url === null || tried?.of !== url) return { url, failed: false };
    return { url: tried.failed ? url : againUrl(url, tried.tries), failed: tried.failed };
}

/**
 * A mark's picture (MAP-635): `src` is what its `<img>` draws, none while it is lost, when the mark
 * has its glyph. The `<img>` asks first and says when it failed, so a mark off the screen asks for
 * nothing; a lost one is asked for again until it comes.
 */
export function useMarkPicture(url: string | null | undefined): {
    src: string | null;
    onError: () => void;
} {
    const [lost, setLost] = useState<{ of: string; tries: number; isBack: boolean } | null>(null);
    const mine = lost !== null && lost.of === url ? lost : null;
    const tries = mine?.tries ?? 0;
    const isLost = mine !== null && !mine.isBack;
    useEffect(() => {
        if (!url || !isLost) return;
        return askUntilItComes(url, tries + 1, {
            came: came => setLost({ of: url, tries: came, isBack: true }),
        });
    }, [url, isLost, tries]);
    return {
        src: url && !isLost ? againUrl(url, tries) : null,
        onError: () => {
            if (url) setLost({ of: url, tries, isBack: false });
        },
    };
}

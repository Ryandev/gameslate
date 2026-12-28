import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * What Settings → Permissions' list returns to when a game's page is left (SETTINGS-501): its
 * scroll position, and the row that was opened, which takes the focus again (the row carries
 * `data-game`). A game opened by its address had no list before it, so nothing is kept for it.
 * `listShown` is false when the player went on to another page, which keeps nothing either.
 */
export function useKeptGameRow(
    gameId: string | null,
    listShown: boolean,
    page: RefObject<HTMLDivElement | null>,
) {
    const left = useRef<{ gameId: string; scrollTop: number } | null>(null);
    /* undefined until the first render, so a page that starts on a game records nothing */
    const last = useRef<string | null | undefined>(undefined);
    useLayoutEffect(() => {
        const el = page.current;
        if (el === null) return;
        if (last.current === null && gameId !== null) {
            left.current = { gameId, scrollTop: el.scrollTop };
            el.scrollTop = 0;
        } else if (last.current !== null && last.current !== undefined && gameId === null) {
            const kept = left.current;
            left.current = null;
            if (kept !== null && listShown) {
                el.scrollTop = kept.scrollTop;
                const rows = el.querySelectorAll<HTMLElement>('[data-game]');
                [...rows]
                    .find(row => row.dataset.game === kept.gameId)
                    ?.focus({
                        preventScroll: true,
                    });
            }
        }
        last.current = gameId;
    }, [gameId, listShown, page]);
}

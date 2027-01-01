import { useEffect } from 'react';
import type { MapPanelProps } from '../map/map-types.js';

/* MAP-311: the Map's Follow, remembered across a visit to another place's map. */

type Memo = NonNullable<MapPanelProps['followMemo']>;

/** Keeps `now` as whether Follow is on, while the player's own place is the one shown. */
export function useMirrorFollow(
    p: Pick<MapPanelProps, 'followMemo' | 'viewing'>,
    follow: boolean,
    camera: Parameters<typeof restoreFollow>[1],
) {
    const memo = p.viewing ? undefined : p.followMemo;
    useEffect(() => {
        if (memo) memo.now.current = follow;
    }, [memo, follow]);
    /* a visit ended in this place (the player walked into it) asks for Follow after the Map has
     * drawn the player's own place, with no new place to reset on */
    useEffect(() => restoreFollow(memo, camera));
}

/** On coming back to the player's place: Follow on again, if it was on, once. */
export function restoreFollow(
    memo: Memo | undefined,
    camera: { camRef: { current: { follow: boolean } }; resumeFollow: () => void },
) {
    if (!memo?.resume.current) return;
    memo.resume.current = false;
    if (!camera.camRef.current.follow) camera.resumeFollow();
}

/** On opening the Map again, from another tab too: Follow as it was left, where the player had pressed
 * it on (MAP-633). Before what another screen asked to show, which ends it. */
export function followOnOpening(
    p: Pick<MapPanelProps, 'followMemo' | 'viewing'>,
    camera: Parameters<typeof restoreFollow>[1],
): void {
    const memo = p.viewing ? undefined : p.followMemo;
    if (memo?.now.current && memo.press.current === 'on') memo.resume.current = true;
    restoreFollow(p.followMemo, camera);
}

/** A press of Follow and the zoom button's level go with the game they were made in; a game that stopped
 * and came back keeps them. */
export function forgetOtherGamesPress(memo: Memo, gameId: string | null | undefined): void {
    if (!gameId || memo.game.current === gameId) return;
    if (memo.game.current !== null) {
        memo.press.current = null;
        memo.level.current = null;
    }
    memo.game.current = gameId;
}

/** The floor of the player's own place picked on the way back from another's, once. */
export function takeReturnLayer(memo: Memo | undefined): string | null {
    const id = memo?.layer.current ?? null;
    if (memo) memo.layer.current = null;
    return id;
}

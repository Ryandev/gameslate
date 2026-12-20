import { useEffect, useMemo } from 'react';
import { cellFocusHere, cellListsOf, cellsLeftOn } from '../map/map-cell-lists.js';
import type { AppModel } from './useAppModel.js';

/** MAP-29, MAP-30: the map's cell lists, the cells they mark and the focus a list's tap opened. */
export function useMapCellMarks(m: AppModel) {
    const { pack, collectibleLoad, prefs, gameId, gameState, manifest, shell } = m;
    const { scope } = m.spoilers;
    const cellLists = useMemo(() => cellListsOf(pack, collectibleLoad), [pack, collectibleLoad]);
    const marks = useMemo(
        () =>
            cellsLeftOn({
                lists: cellLists,
                load: collectibleLoad,
                options: prefs.mapOptions,
                gameId,
                scope,
                state: gameState,
                manifest,
            }),
        [cellLists, collectibleLoad, prefs.mapOptions, gameId, scope, gameState, manifest],
    );
    const here = gameState?.locationId;
    const { leaveCellFocus } = shell;
    useEffect(() => {
        if (here !== undefined) leaveCellFocus(here);
    }, [here, leaveCellFocus]);
    return {
        cellLists,
        cellsLeft: marks.left,
        cellsUnread: marks.unread,
        cellFocus: cellFocusHere(shell.cellFocus, here),
        onCellFocusApplied: shell.markCellFocusApplied,
    };
}

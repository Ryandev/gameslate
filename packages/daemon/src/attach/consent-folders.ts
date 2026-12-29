import type { Attach, ConsentDeskDeps } from './consent-desk.js';

/** What the desk tells the folder offers about a game's program (GAMEDIR-01, 40, 43). */
export interface FolderDeps {
    /** a program was matched to a game: its folder may be offered for map builds (GAMEDIR-01) */
    programSeen?: (gameId: string, pid: number) => void;
    /** a PC game's run may be read now: the folder of its checked file may be offered for map
     * builds, on its own question (GAMEDIR-40) */
    runFolder?: (gameId: string, exePath: string) => void;
    /** a game stopped: the folder its run found is no longer offered (GAMEDIR-02) */
    programGone?: (gameId: string) => void;
}

/** A program is read from now on, or no longer. A PC game's folder follows its Allow: offered
 * once it may be read, forgotten when it may not (docs/specs/game-folder.md, GAMEDIR-40, 43). */
export function readChanged(
    deps: Pick<ConsentDeskDeps, 'readable' | 'unreadable' | 'runFolder' | 'programGone'>,
    attach: Attach,
    readable: boolean,
): void {
    const { gameId, run } = attach;
    if (readable) deps.readable(attach);
    else deps.unreadable(gameId);
    /* an emulator's own folder is not the game's (SETTINGS-120) */
    if (run === undefined || run.via !== undefined || run.path === null) return;
    if (readable) deps.runFolder?.(gameId, run.path);
    else deps.programGone?.(gameId);
}

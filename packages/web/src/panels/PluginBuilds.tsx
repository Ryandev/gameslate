import { useState } from 'react';
import type { PluginView, ReadPlace } from '@gameslate/sdk';
import { FileGroups } from './FileGroups.js';
import { fullPath } from './readGroups.js';

/*
 * The folder the PC found a game running from, asked on the game's permissions page (SETTINGS-594).
 */

type Game = PluginView['games'][number];

/** A folder the PC found for a game (where it runs, or its data variable), shown before
 * anything is read from it: the player's yes makes it a place to build from, their no leaves
 * it be (GAMEDIR-07, 08, 31). */
export function FoundFolder(props: {
    game: Game;
    found: { id: string; folder: string; places: readonly ReadPlace[] };
    /** the PC's home folder, for the `~` (FILES-38) */
    home: string | undefined;
    answer: (id: string, use: boolean) => Promise<void>;
}) {
    const { game, found, home } = props;
    const [problem, setProblem] = useState<string | null>(null);
    /* the answer's failure is caught below and shown: nothing is left to await at a click */
    const send = (use: boolean) =>
        props.answer(found.id, use).then(
            () => setProblem(null),
            (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)),
        );
    return (
        <div className="plugin-source-row">
            <p className="plugin-job-note">
                Found a folder for {game.title}:{' '}
                <span className="plugin-source-folder">{fullPath(found.folder, home)}</span>. Build
                maps from it?
            </p>
            <p className="plugin-job-note">GameSlate remembers this folder for {game.title}.</p>
            {found.places.length > 0 && <FileGroups places={found.places} home={home} />}
            <div className="plugin-source">
                <button
                    type="button"
                    className="spot-action-btn primary"
                    onClick={() => {
                        /* `send` shows a refusal itself: nothing is left to await at a click */
                        void send(true);
                    }}
                >
                    Use this folder
                </button>
                <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                        /* as above */
                        void send(false);
                    }}
                >
                    Not this one
                </button>
            </div>
            {problem && (
                <p className="plugin-job-note is-error" role="alert">
                    {problem}
                </p>
            )}
        </div>
    );
}

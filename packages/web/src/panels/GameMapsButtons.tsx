import { useState } from 'react';
import { cannotRebuildWhy, mayDelete } from '../settings/delete-maps-words.js';
import type { GameEntry } from '../settings/games-list.js';
import { MapsDeletePopup } from './MapsDeletePopup.js';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';

/* The buttons of a game's Maps block (SETTINGS-376, 696): Build, Rebuild, Review files or Stop,
 * and Delete beside it, which is there also where the game's files are off and there is no Build.
 * Deleting says the plugins' change event, so the page reads the PC again by itself. */

export function GameMapsButtons(props: {
    entry: GameEntry;
    /** the headline and the one button `mapsHeadline` gives */
    page: { headline: string; button: string | null };
    onPress: () => void;
    canPress: boolean;
    /** the button reads "Review files": the plugin's files aren't all accepted yet */
    reviews: boolean;
}) {
    const { entry, page } = props;
    const [deleting, setDeleting] = useState(false);
    const deletable = mayDelete(entry.game.maps, page.button);
    if (page.button === null && !deletable) return null;
    return (
        <SettingsButtons>
            {page.button !== null && (
                <SettingsButton kind="plain" onClick={props.onPress} disabled={!props.canPress}>
                    {props.reviews ? 'Review files' : page.button}
                </SettingsButton>
            )}
            {deletable && (
                <SettingsButton kind="danger" onClick={() => setDeleting(true)}>
                    Delete
                </SettingsButton>
            )}
            {deleting && (
                <MapsDeletePopup
                    gameId={entry.game.id}
                    title={`Delete the maps for ${entry.game.title}?`}
                    cannotRebuild={cannotRebuildWhy(entry.game.maps, page)}
                    onClose={() => setDeleting(false)}
                    onDeleted={() => undefined}
                />
            )}
        </SettingsButtons>
    );
}

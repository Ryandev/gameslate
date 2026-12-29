import { useRef, useState } from 'react';
import { deleteGameMaps } from '../hooks/deleteGameMaps.js';
import { useStorage } from '../hooks/useStorage.js';
import {
    DELETE_STAYS,
    goesOf,
    LEFTOVER_SAYS,
    rebuildWords,
} from '../settings/delete-maps-words.js';
import { SettingsPopup } from './SettingsPopup.js';
import { formatBytes } from './UninstallSection.js';

/* The popup that deletes a game's built maps (SETTINGS-697, 699): from the game's page and from a
 * Storage row. It asks the PC for the size once, as Storage does, and is the only confirmation. */

const ignore = () => undefined;
const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function MapsDeletePopup(props: {
    gameId: string;
    title: string;
    /** why the maps can't be built again, or null when Build would (see `rebuildWords`) */
    cannotRebuild: string | null;
    onClose: () => void;
    /** the PC deleted them: the page reads again */
    onDeleted: () => void;
}) {
    const { data } = useStorage();
    const bytes = data?.maps.find(m => m.gameId === props.gameId)?.bytes;
    const [deleting, setDeleting] = useState(false);
    const [reason, setReason] = useState<string | null>(null);
    const [leftover, setLeftover] = useState(false);
    /* which opening an answer belongs to: one after Cancel is shown nowhere (as SETTINGS-432) */
    const opening = useRef(0);
    const close = () => {
        opening.current += 1;
        props.onClose();
    };
    const confirm = () => {
        const mine = opening.current;
        setDeleting(true);
        setReason(null);
        deleteGameMaps(props.gameId).then(
            ({ leftover }) => {
                if (mine !== opening.current) return;
                props.onDeleted();
                if (!leftover) return close();
                /* the maps are gone: the popup stays only to say what is left to remove */
                setDeleting(false);
                setLeftover(true);
            },
            (e: unknown) => {
                setDeleting(false);
                if (mine === opening.current) setReason(`The PC didn’t delete: ${reasonOf(e)}.`);
            },
        );
    };
    if (leftover) {
        return (
            <SettingsPopup
                title="The maps are deleted"
                kind="notice"
                says={LEFTOVER_SAYS}
                onCancel={close}
            />
        );
    }
    return (
        <SettingsPopup
            title={props.title}
            goes={goesOf(bytes === undefined ? null : formatBytes(bytes))}
            stays={DELETE_STAYS}
            confirm={deleting ? 'Deleting…' : 'Delete'}
            busy={deleting}
            kind="danger"
            /* not while the PC answers: closing would lose its answer, a failure included */
            onCancel={deleting ? ignore : close}
            onConfirm={confirm}
            extra={
                <>
                    <p className="settings-popup-notice">{rebuildWords(props.cannotRebuild)}</p>
                    {reason !== null && (
                        <p className="settings-plate update-warning" role="alert">
                            {reason}
                        </p>
                    )}
                </>
            }
        />
    );
}

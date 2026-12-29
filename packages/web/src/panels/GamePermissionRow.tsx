import { createContext, useContext } from 'react';
import {
    hashOfPermissionGame,
    STATUS_WORD,
    type PermissionsListing,
} from '../settings/permissions-state.js';
import { SettingsIcon } from './SettingsIcons.js';

/*
 * A game's page in Games, above "Provided by": "Permissions" and the game's state, as Settings →
 * Permissions says it, linking there (SETTINGS-480). The state is the PC's list, read for a paired
 * screen only while a game's page is open (SETTINGS-481); none is drawn where there is none.
 */

/** The PC's permissions list as Settings holds it now, or null where none is read. */
export const PermissionStates = createContext<PermissionsListing | null>(null);

export function GamePermissionRow({ gameId }: { gameId: string }) {
    const status = useContext(PermissionStates)?.games.find(g => g.gameId === gameId)?.status;
    if (status === undefined) return null;
    return (
        <li>
            <a className="settings-row plugin-row" href={hashOfPermissionGame(gameId)}>
                <span className="plugin-row-text">
                    <span className="settings-row-title">Permissions</span>
                </span>
                <span className="settings-state">
                    <span aria-hidden="true">● </span>
                    {STATUS_WORD[status]}
                </span>
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </a>
        </li>
    );
}

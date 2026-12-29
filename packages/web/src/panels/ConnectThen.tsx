import { createContext, useContext, type ReactNode } from 'react';
import type { SettingsPageId } from '../settings/settings-route.js';

/** What follows the scan (SETTINGS-790): the first code only opens the set-up page, and a device
 * is paired by a second one, from Add a device. */
export const THEN_ADD_LINE = 'Then press Add a device for its code.';

/** The shell's Add a device for the Connect card, or none where there is no shell (a test, a page
 * with nothing to open). */
export const AddDeviceContext = createContext<(() => void) | undefined>(undefined);

/** Opens Settings at Share with another device and makes the code there, as its own Add a device
 * does (the same `add`, nothing new sent). */
export const addDeviceIn =
    (openSettings: (page?: SettingsPageId) => void, add: () => void) => (): void => {
        openSettings('share');
        add();
    };

/** Over a game the card is a pop-up: it closes first, then the code is made (SETTINGS-790). */
export function ClosingFirst(props: { onClose: () => void; children: ReactNode }) {
    const add = useContext(AddDeviceContext);
    const value =
        add &&
        (() => {
            props.onClose();
            add();
        });
    return <AddDeviceContext.Provider value={value}>{props.children}</AddDeviceContext.Provider>;
}

/** Under the QR code: the sentence and the Add a device button; nothing without a shell's handler. */
export function ConnectThen() {
    const add = useContext(AddDeviceContext);
    if (!add) return null;
    return (
        <div className="connect-then">
            <p className="connect-line">{THEN_ADD_LINE}</p>
            <button type="button" className="tool-btn" onClick={add}>
                Add a device
            </button>
        </div>
    );
}

/** Where public Wi-Fi and Windows' own question are said once the code is up (FIRSTRUN-03,
 * NETWORK-13): short, as the way in from the tray never showed the longer note first. */
export function CodeNote(props: { pcOs: 'windows' | 'other' }) {
    return (
        <p className="connect-line connect-wifi">
            On public Wi-Fi, turn this off.
            {props.pcOs === 'windows'
                ? ' Windows may ask whether to allow GameSlate: choose Allow.'
                : ''}
        </p>
    );
}

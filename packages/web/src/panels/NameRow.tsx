import { pageOriginNow } from '../connection/secure-page.js';
import { addressAt, useHostSwitch } from '../hooks/useHostSwitch.js';
import { SettingsIcon } from './SettingsIcons.js';

/** On a device paired at the PC's IP address: the way to its .local name, and what going costs, for
 * the pairing stays at this address (PAIRING-146). Nothing until the name is found, so it is the
 * last thing on Share, where nothing under it can move. */
export function NameRow(props: { primary: boolean }) {
    const { state } = useHostSwitch({
        may: pageOriginNow().startsWith('https:'),
        sending: false,
        evenIfStayed: true,
    });
    if (state.kind !== 'found') return null;
    const cost = props.primary
        ? 'You pair once more there, and make this the primary device again on the PC.'
        : 'You pair this device once more there.';
    return (
        <ul className="settings-list" aria-label="Open at your PC’s name">
            <li>
                <a className="settings-row" href={addressAt(window.location, state.name)}>
                    <span className="plugin-row-text">
                        <span className="settings-row-title">Open {state.name}</span>
                        <span className="plugin-row-line">
                            It keeps working if the PC’s address changes. {cost}
                        </span>
                    </span>
                    <span className="settings-chevron">
                        <SettingsIcon name="chevron" size={16} />
                    </span>
                </a>
            </li>
        </ul>
    );
}

import { SettingsIcon } from './SettingsIcons.js';

/** A row of the Danger zone: a button that opens a popup, never a link to a page (SETTINGS-420). */
export function DangerRow(props: { title: string; onOpen: () => void }) {
    return (
        <li>
            <button
                type="button"
                className="settings-row settings-row-button"
                aria-haspopup="dialog"
                onClick={props.onOpen}
            >
                <span className="settings-row-icon">
                    <SettingsIcon name="uninstall" />
                </span>
                <span className="settings-row-title">{props.title}</span>
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </button>
        </li>
    );
}

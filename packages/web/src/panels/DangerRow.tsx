import { useState, type ComponentProps } from 'react';
import { SettingsIcon } from './SettingsIcons.js';

/** A row of the Danger zone: a button that opens a popup, never a link to a page (SETTINGS-420).
 * Where this device may not do it the row keeps its place and its look, greyed, and a press says
 * who may (SETTINGS-848): `aria-disabled`, not `disabled`, so a finger, a key and a controller all
 * reach the reason. */
export function DangerRow(props: {
    title: string;
    icon?: ComponentProps<typeof SettingsIcon>['name'];
    onOpen: () => void;
    refusal?: string;
}) {
    const { refusal } = props;
    const [asked, setAsked] = useState(false);
    return (
        <li>
            <button
                type="button"
                className={`settings-row settings-row-button${refusal === undefined ? '' : ' is-refused'}`}
                aria-haspopup={refusal === undefined ? 'dialog' : undefined}
                aria-disabled={refusal !== undefined}
                onClick={refusal === undefined ? props.onOpen : () => setAsked(true)}
            >
                <span className="settings-row-icon">
                    <SettingsIcon name={props.icon ?? 'uninstall'} />
                </span>
                <span className="settings-row-title">{props.title}</span>
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </button>
            {/* there and empty before it says anything, never hidden: a screen reader hears words arrive
             * only in a line it already knows */}
            {refusal !== undefined && (
                <p className="settings-row-note" role="status">
                    {asked ? refusal : ''}
                </p>
            )}
        </li>
    );
}

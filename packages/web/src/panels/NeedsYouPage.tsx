import type { NeedItem } from '../settings/settings-needs.js';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';

/** Settings → Needs you (SETTINGS-341 to 348): what waits on the player, each row a state (a mark
 * and a word), what waits, the one next step that opens its fix, and a Dismiss. */
export function NeedsYouPage(props: {
    rows: readonly NeedItem[];
    onGo: (page: NeedItem['page']) => void;
    onDismiss: (key: string) => void;
}) {
    if (props.rows.length === 0) {
        return (
            <p className="needs-empty">
                <span aria-hidden="true">✓ </span>Nothing needs you.
            </p>
        );
    }
    return (
        <ul className="needs-list">
            {props.rows.map(n => (
                <li key={n.key} className="needs-row" aria-labelledby={`needs-${n.key}`}>
                    <p className="needs-state">
                        <span className="settings-dot" aria-hidden="true">
                            ●{' '}
                        </span>
                        Waiting on you
                    </p>
                    <h3 className="needs-title" id={`needs-${n.key}`}>
                        {n.title}
                    </h3>
                    <p className="needs-why">{n.why}</p>
                    <SettingsButtons>
                        <SettingsButton kind="next" onClick={() => props.onGo(n.page)}>
                            {n.action}
                        </SettingsButton>
                        <SettingsButton kind="plain" onClick={() => props.onDismiss(n.key)}>
                            Dismiss
                        </SettingsButton>
                    </SettingsButtons>
                </li>
            ))}
        </ul>
    );
}

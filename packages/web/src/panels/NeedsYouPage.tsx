import { useId } from 'react';
import type { NeedItem } from '../settings/settings-needs.js';
import { hashOfGamePlace } from '../settings/game-hash.js';
import { SettingsButton, SettingsButtons } from './SettingsButton.js';

const openGame = (id: string): void => {
    window.location.hash = hashOfGamePlace(id);
};

/** Settings → Needs you (SETTINGS-341 to 348): what waits on the player, each row a state (a mark
 * and a word), what waits, the one next step that opens its fix, and a Dismiss. */
export function NeedsYouPage(props: {
    rows: readonly NeedItem[];
    onGo: (page: NeedItem['page']) => void;
    onDismiss: (key: string) => void;
}) {
    /* a row's key holds game and plugin ids, spaces and all: an id of its own is made instead */
    const base = useId();
    if (props.rows.length === 0) {
        return (
            <p className="needs-empty">
                <span aria-hidden="true">✓ </span>Nothing needs you.
            </p>
        );
    }
    return (
        <ul className="needs-list">
            {props.rows.map((n, i) => (
                <li key={n.key} className="needs-row" aria-labelledby={`${base}-${i}`}>
                    <p className="needs-state">
                        <span className="settings-dot" aria-hidden="true">
                            ●{' '}
                        </span>
                        Waiting on you
                    </p>
                    <h3 className="needs-title" id={`${base}-${i}`}>
                        {n.title}
                    </h3>
                    <p className="needs-why">{n.why}</p>
                    <SettingsButtons>
                        <SettingsButton
                            kind="next"
                            onClick={() =>
                                n.game === undefined ? props.onGo(n.page) : openGame(n.game)
                            }
                        >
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

import { useState } from 'react';
import type { useRestart } from '../hooks/useRestart.js';
import { DangerRow } from './DangerRow.js';
import { SettingsPopup } from './SettingsPopup.js';

/* The Danger zone's Restart Mabel (docs/specs/steam-entry.md, STEAMENTRY-10): its popup asks, then
 * says how it goes until Mabel is back. */

export const RESTART_ASKS = 'Restart Mabel?';
export const RESTART_GOES =
    'Live data, for a few seconds. A map being built starts again the next time Mabel sees its game.';
export const RESTART_STAYS = 'Your game runs on, untouched. Your devices stay paired.';
export const RESTARTING = 'This page carries on by itself once Mabel is back.';
export const NOT_BACK = 'It has been a minute. If it stays away, restart the PC.';
export const NOT_RESTARTED = 'Mabel is still running and didn’t restart. Try again.';

type Restart = ReturnType<typeof useRestart>;

/* once the PC said yes there is nothing left to cancel: what is under way, in a popup that closes */
function Under(props: { title: string; says: string; onClose: () => void }) {
    return (
        <SettingsPopup
            kind="notice"
            title={props.title}
            says={props.says}
            onCancel={props.onClose}
        />
    );
}

function Popup(props: { restart: Restart; onClose: () => void }) {
    const { state, restart } = props.restart;
    const { onClose } = props;
    if (state.kind === 'restarting')
        return <Under title="Restarting…" says={RESTARTING} onClose={onClose} />;
    if (state.kind === 'late')
        return state.gone ? (
            <Under title="Mabel isn’t back yet" says={NOT_BACK} onClose={onClose} />
        ) : (
            <Under title="Mabel didn’t restart" says={NOT_RESTARTED} onClose={onClose} />
        );
    return (
        <SettingsPopup
            title={RESTART_ASKS}
            goes={RESTART_GOES}
            stays={RESTART_STAYS}
            confirm={state.kind === 'asked' ? 'Restarting…' : 'Restart'}
            busy={state.kind === 'asked'}
            kind="next"
            onCancel={onClose}
            onConfirm={restart}
            extra={
                state.kind === 'refused' ? (
                    <p className="settings-plate update-warning" role="alert">
                        {state.why}
                    </p>
                ) : undefined
            }
        />
    );
}

/** The row, greyed with `refusal` where this device may not restart the PC's Mabel. */
export function RestartRow(props: { restart: Restart; refusal: string | undefined }) {
    const { restart, refusal } = props;
    const { kind } = restart.state;
    /* closed while it is under way: it goes on, and its answer opens nothing by itself, which could
     * be over another popup (SETTINGS-160, 587); the row shows it again */
    const [hidden, setHidden] = useState(false);
    const open = () => {
        setHidden(false);
        if (kind === 'idle' || (kind === 'refused' && hidden)) restart.ask();
    };
    return (
        <>
            <DangerRow
                title="Restart Mabel"
                icon="restart"
                onOpen={open}
                {...(refusal === undefined ? {} : { refusal })}
            />
            {kind !== 'idle' && !hidden && (
                <Popup
                    restart={restart}
                    onClose={() => {
                        if (kind === 'asked' || kind === 'restarting') setHidden(true);
                        else restart.dismiss();
                    }}
                />
            )}
        </>
    );
}

import { useRef, useState } from 'react';
import { managesDevices, RESET_NO_ANSWER, type PairingApi } from '../hooks/usePairing.js';
import { useRestart } from '../hooks/useRestart.js';
import type { ConnStatus } from '../session/liveMessages.js';
import { DangerRow } from './DangerRow.js';
import { RestartRow } from './RestartRow.js';
import { SettingsPopup } from './SettingsPopup.js';
import { UninstallSection } from './UninstallSection.js';

/* Settings' Danger zone (SETTINGS-420 to 425): rows that open a popup, not pages. */

/** What the popup says before it asks: the maintainer's own words for what a factory reset does
 * (PAIRING-18, 62) and what it leaves. */
export const FACTORY_ASKS = 'Factory reset Mabel?';
export const FACTORY_GOES =
    'Every device is removed, the primary one too. The next device to open Mabel becomes the primary device.';
export const FACTORY_STAYS =
    'Your maps, notes, plugins and permissions. Your games and saves are never touched.';

/** What another device is told when it presses the row. */
export const RESET_ELSEWHERE = 'Only the primary device or the PC can do this.';

/* a reset the PC refused keeps the popup open with the reason (SETTINGS-432) */
function FactoryResetRow(props: { onReset: () => Promise<string | null> }) {
    const [asking, setAsking] = useState(false);
    const [reason, setReason] = useState<string | null>(null);
    /* a reset under way: its button waits for the answer, so two presses are never two resets */
    const [resetting, setResetting] = useState(false);
    /* which opening of the popup an answer belongs to: one that comes after Cancel is not shown,
     * now or when the popup opens again (SETTINGS-587) */
    const opening = useRef(0);
    const close = () => {
        opening.current += 1;
        setAsking(false);
        setReason(null);
    };
    return (
        <>
            <DangerRow title="Factory reset" onOpen={() => setAsking(true)} />
            {asking && (
                <SettingsPopup
                    title={FACTORY_ASKS}
                    goes={FACTORY_GOES}
                    stays={FACTORY_STAYS}
                    confirm={resetting ? 'Resetting…' : 'Factory reset'}
                    busy={resetting}
                    kind="danger"
                    onCancel={close}
                    onConfirm={() => {
                        const mine = opening.current;
                        setResetting(true);
                        setReason(null);
                        /* nothing to await: the answer is shown here, as the reason or the close */
                        void props.onReset().then(failure => {
                            setResetting(false);
                            if (mine !== opening.current) return;
                            if (failure === null) close();
                            else
                                setReason(
                                    failure === RESET_NO_ANSWER
                                        ? failure
                                        : `The PC didn't reset: ${failure}.`,
                                );
                        });
                    }}
                    extra={
                        reason === null ? undefined : (
                            <p className="settings-plate update-warning" role="alert">
                                {reason}
                            </p>
                        )
                    }
                />
            )}
        </>
    );
}

/** The group: Restart where something starts Mabel again (SETTINGS-421), then Factory reset, both
 * greyed where this device may not (PAIRING-60), then Uninstall. */
export function DangerZone(props: {
    pairing: Pick<PairingApi, 'view' | 'reset'>;
    connStatus: ConnStatus;
}) {
    const { view, reset } = props.pairing;
    const restart = useRestart(props.connStatus);
    return (
        <section className="settings-group is-danger" aria-labelledby="settings-danger-title">
            <h2 className="settings-group-title" id="settings-danger-title">
                Danger zone
            </h2>
            <ul className="settings-list">
                {view && restart.offered && (
                    <RestartRow
                        restart={restart}
                        refusal={managesDevices(view) ? undefined : RESET_ELSEWHERE}
                    />
                )}
                {managesDevices(view) && <FactoryResetRow onReset={reset} />}
                {/* in its place, not left out: a device whose icon was added again is a new device,
                 * and its owner looked for the row (SETTINGS-422, 848) */}
                {view && !managesDevices(view) && (
                    <DangerRow
                        title="Factory reset"
                        onOpen={() => undefined}
                        refusal={RESET_ELSEWHERE}
                    />
                )}
                <UninstallSection />
            </ul>
        </section>
    );
}

import { useState } from 'react';
import { managesDevices, type PairingApi } from '../hooks/usePairing.js';
import { DangerRow } from './DangerRow.js';
import { SettingsPopup } from './SettingsPopup.js';
import { UninstallSection } from './UninstallSection.js';

/* Settings' Danger zone (SETTINGS-420 to 425): rows that open a popup, not pages. Restart GameSlate
 * is not here: GameSlate has no way to start itself again on Linux (SETTINGS-421). */

/** What the popup says before it asks: the maintainer's own words for what a factory reset does
 * (PAIRING-18, 62) and what it leaves. */
export const FACTORY_GOES =
    'Every device is removed, the main one too. The next device to open GameSlate becomes the main device.';
export const FACTORY_STAYS =
    'Your maps, notes, plugins and permissions. Your games and saves are never touched.';

/* a reset the PC refused keeps the popup open with the reason (SETTINGS-432) */
function FactoryResetRow(props: { onReset: () => Promise<string | null> }) {
    const [asking, setAsking] = useState(false);
    const [reason, setReason] = useState<string | null>(null);
    const close = () => {
        setAsking(false);
        setReason(null);
    };
    return (
        <>
            <DangerRow title="Factory reset" onOpen={() => setAsking(true)} />
            {asking && (
                <SettingsPopup
                    title="Factory reset GameSlate?"
                    goes={FACTORY_GOES}
                    stays={FACTORY_STAYS}
                    confirm="Factory reset"
                    kind="danger"
                    onCancel={close}
                    onConfirm={() => {
                        /* nothing to await: the answer is shown here, as the reason or the close */
                        void props.onReset().then(failure => {
                            if (failure === null) close();
                            else setReason(`The PC didn't reset: ${failure}.`);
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

/** The group: Factory reset only where this device may reset (PAIRING-60), then Uninstall. */
export function DangerZone(props: { pairing: Pick<PairingApi, 'view' | 'reset'> }) {
    const { view, reset } = props.pairing;
    return (
        <section className="settings-group is-danger" aria-labelledby="settings-danger-title">
            <h2 className="settings-group-title" id="settings-danger-title">
                Danger zone
            </h2>
            <ul className="settings-list">
                {managesDevices(view) && <FactoryResetRow onReset={reset} />}
                <UninstallSection />
            </ul>
        </section>
    );
}

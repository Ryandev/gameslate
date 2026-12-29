/* Remove on the Devices list asks first, in the app's own popup (docs/specs/settings.md,
 * SETTINGS-742). The words of what goes are the Make primary offer's too. */
import type { PairedDeviceView } from '@gameslate/sdk';
import { removeGoes } from './MakeMainDialog.js';
import { SettingsPopup } from './SettingsPopup.js';

export function RemoveDeviceDialog(props: {
    device: PairedDeviceView;
    onRemove: (id: string) => void;
    onDone: () => void;
}) {
    const { device } = props;
    return (
        <SettingsPopup
            title={`Remove ${device.name}?`}
            goes={removeGoes(device)}
            stays="Every other paired device stays paired."
            confirm="Remove"
            kind="danger"
            onCancel={props.onDone}
            onConfirm={() => {
                props.onRemove(device.id);
                props.onDone();
            }}
        />
    );
}

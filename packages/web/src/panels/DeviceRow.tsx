/* One device in Share's list (docs/specs/settings.md, SETTINGS-740, 844): a row that opens on a
 * press, with what can be done to the device under it. */
import { useId, useState } from 'react';
import { IconChevronDown } from '../icons.js';
import { RenameDevice } from './RenameDevice.js';
import { SettingsButton } from './SettingsButton.js';

/** What a row shows, whoever the page belongs to. */
export interface DeviceShown {
    /** the typed name, else the guess, numbered when two read alike (SETTINGS-741) */
    title: string;
    /** what the PC guessed from the browser */
    name: string;
    givenName?: string;
    main: boolean;
    /** "Connected now", or when it was last seen */
    seen: string;
}

const PrimaryPill = () => <span className="device-pill">Primary device</span>;

/** The PC's own browser, when it is the primary device: nothing can be done to it here. */
export function ThisPcRow() {
    return (
        <li className="settings-row device-row">
            <span className="plugin-row-text">
                <span className="settings-row-title">This PC</span>
            </span>
            <PrimaryPill />
        </li>
    );
}

export function DeviceRow(props: {
    device: DeviceShown;
    onRename: (name: string) => Promise<string | null>;
    /** the PC's own page only (PAIRING-79) */
    onMakeMain: (() => void) | null;
    /** null for the primary device, which only a factory reset removes (PAIRING-60) */
    onRemove: (() => void) | null;
}) {
    const { device: d, onMakeMain, onRemove } = props;
    const body = useId();
    const [open, setOpen] = useState(false);
    /* `renamed` is the row after its field was put away: Rename has the focus back */
    const [step, setStep] = useState<'actions' | 'renaming' | 'renamed'>('actions');
    /* why a name was refused once its field was put away, until the next Rename */
    const [refusedLate, setRefusedLate] = useState<string | null>(null);
    const rename = () => {
        setRefusedLate(null);
        setStep('renaming');
    };
    const toggle = () => {
        setOpen(!open);
        setStep('actions');
    };
    return (
        <li>
            <button
                type="button"
                className="settings-row settings-row-button device-row"
                aria-expanded={open}
                aria-controls={open ? body : undefined}
                onClick={toggle}
            >
                <span className="plugin-row-text">
                    {/* a typed name may read right to left: it turns nothing round but itself */}
                    <bdi className="settings-row-title">{d.title}</bdi>
                    {d.givenName !== undefined && <span className="device-kind">{d.name}</span>}
                    <span className="plugin-row-line device-seen">{d.seen}</span>
                </span>
                {d.main && <PrimaryPill />}
                <IconChevronDown size={18} />
            </button>
            {refusedLate !== null && (
                <p className="device-refusal device-refused-late" role="alert">
                    {refusedLate}
                </p>
            )}
            {open && (
                <div className="device-open" id={body}>
                    {step === 'renaming' ? (
                        <RenameDevice
                            givenName={d.givenName}
                            guess={d.name}
                            save={props.onRename}
                            onDone={() => setStep('renamed')}
                            onRefusedLate={setRefusedLate}
                        />
                    ) : (
                        <div className="device-actions">
                            <SettingsButton
                                kind="plain"
                                onClick={rename}
                                autoFocus={step === 'renamed'}
                            >
                                Rename
                            </SettingsButton>
                            {onMakeMain !== null && (
                                <SettingsButton kind="plain" onClick={onMakeMain}>
                                    Make primary
                                </SettingsButton>
                            )}
                            {onRemove !== null && (
                                <SettingsButton kind="danger" onClick={onRemove}>
                                    Remove
                                </SettingsButton>
                            )}
                        </div>
                    )}
                </div>
            )}
        </li>
    );
}

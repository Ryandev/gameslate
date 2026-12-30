/* Rename on a device's row (docs/specs/settings.md, SETTINGS-845): the field, and what the PC said
 * when it refused the name. The rule for a name is the PC's (PAIRING-138); this page only sends it. */
import { useEffect, useId, useRef, useState } from 'react';
import { SettingsButton } from './SettingsButton.js';

export function RenameDevice(props: {
    /** the name typed before, if any */
    givenName: string | undefined;
    /** what the PC guessed: what an empty field goes back to */
    guess: string;
    /** resolves null once the PC has kept it, else why not in its words */
    save: (name: string) => Promise<string | null>;
    onDone: () => void;
    /** the PC refused the name after this field was put away */
    onRefusedLate: (said: string) => void;
}) {
    const { save, onDone } = props;
    const field = useId();
    const why = useId();
    const [name, setName] = useState(props.givenName ?? '');
    const [busy, setBusy] = useState(false);
    const [refusal, setRefusal] = useState<string | null>(null);
    /* Cancel puts the field away while the PC still answers: that answer is not the next field's */
    const gone = useRef(false);
    useEffect(() => {
        gone.current = false;
        return () => {
            gone.current = true;
        };
    }, []);
    const send = () => {
        if (busy) return;
        setBusy(true);
        setRefusal(null);
        /* `save` never rejects: a refusal is what it resolves, and is said under the field */
        void save(name).then(said => {
            if (gone.current) {
                if (said !== null) props.onRefusedLate(said);
                return;
            }
            setBusy(false);
            if (said === null) onDone();
            else setRefusal(said);
        });
    };
    return (
        /* Escape and B anywhere in here press Cancel (useSettingsInput) */
        <form
            className="device-rename"
            data-escape-cancels
            onSubmit={e => {
                e.preventDefault();
                send();
            }}
        >
            <label htmlFor={field}>Name</label>
            <input
                id={field}
                className="fm-input"
                type="text"
                dir="auto"
                autoComplete="off"
                enterKeyHint="done"
                autoFocus
                value={name}
                placeholder={props.guess}
                aria-describedby={refusal === null ? undefined : why}
                aria-invalid={refusal !== null}
                onChange={e => setName(e.target.value)}
                onKeyDown={e => {
                    /* the Enter that pressed Rename, still held, would save before anything is typed */
                    if (e.key === 'Enter' && e.repeat) e.preventDefault();
                }}
            />
            {refusal !== null && (
                <p className="device-refusal" id={why} role="alert">
                    {refusal}
                </p>
            )}
            <div className="device-actions">
                <SettingsButton kind="plain" onClick={onDone}>
                    Cancel
                </SettingsButton>
                <SettingsButton kind="next" onClick={send} disabled={busy}>
                    Save
                </SettingsButton>
            </div>
        </form>
    );
}

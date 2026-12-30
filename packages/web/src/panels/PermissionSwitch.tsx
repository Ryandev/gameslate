import { OptionToggle } from './PanelChrome.js';

/** One switch: its name, a line under it, and its state as a mark and a word. */
export function SwitchRow(props: {
    label: string;
    line?: string;
    on: boolean;
    usable: boolean;
    /** the PC is saving this switch's answer (SETTINGS-645) */
    saving: boolean;
    onPress: () => void;
}) {
    /* the row "Keep the screen awake" is, so the two look alike wherever that row changes
     * (SETTINGS-462); while it is saved its line says so and it waits for the PC */
    const line = props.saving ? 'Saving…' : props.line;
    return (
        <OptionToggle
            label={props.label}
            checked={props.on}
            disabled={!props.usable || props.saving}
            onToggle={props.onPress}
            {...(line === undefined ? {} : { line })}
        />
    );
}

/** What `drive disc-check` says of a copy. It passes only with nothing wrong and nothing left unchecked. */
export interface DiscReport {
    facts: string[];
    wrong: string[];
    /** what could hide a fault and can't be looked at */
    notChecked: string[];
    /** the last line of a copy that passes: what was looked at, and what that can't tell */
    checked: string;
}

/** What `drive disc-check` says of an image: what to compare with the published disc, and what is wrong. */
export interface DiscReport {
    facts: string[];
    /** empty for an image the game's data can be trusted in */
    problems: string[];
}

/*
 * Whether a Factory reset started on the PC has happened and the PC's page hasn't yet been told
 * (docs/specs/pairing.md, PAIRING-65): the first-boot notice's one bit. It lives in the daemon's
 * memory only, so a restart forgets it, and it is read once: the PC's own page asks for it on
 * opening, and asking clears it. It is on no pairing view, so no device is told it.
 */
export class FirstBoot {
    private marked = false;

    /** A reset started on the PC (the tray, the command, the Steam page) was written. */
    mark(): void {
        this.marked = true;
    }

    /** Whether the PC's page should say GameSlate was reset; reading it clears it. */
    take(): boolean {
        const was = this.marked;
        this.marked = false;
        return was;
    }
}

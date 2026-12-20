/**
 * What a panel shows in place of the parts it reads from the game's pack while the pack is still
 * on its way (SHELL-30): one fetch with no size to count, so a plain sentence, not a bar. The rest
 * of the panel (the live values the PC sends) is already drawn around it.
 */
export function PackPending({ what }: { what: string }) {
    return (
        <p className="empty-note pack-pending" role="status">
            {`Loading this game's ${what}…`}
        </p>
    );
}

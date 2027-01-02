import type { ActorsWait } from './actorsWait.js';

/** The old look's stand-in for the list: its title and the note; nothing with no title or no wait. */
export function ActorsWaitBlock({
    title,
    built,
    wait,
}: {
    title: string | undefined;
    built: boolean;
    wait: ActorsWait | null | undefined;
}) {
    if (title === undefined || built || !wait) return null;
    return (
        <div className="ref-page-body">
            <h3 className="ref-page-heading">{title}</h3>
            <ActorsWaitNote wait={wait} />
        </div>
    );
}

/** What stands where an actor list will be, while its maps are not built (REFMAN-53) or are being
 * built (REFMAN-54). The same line in the manual's Enemies page and in the old look. */
export function ActorsWaitNote({ wait }: { wait: ActorsWait }) {
    if (wait.kind === 'building')
        return (
            <p className="empty-note" role="status">
                {wait.title}: {wait.detail}
            </p>
        );
    return (
        <p className="empty-note">
            This list is read from your own game when its maps are built. Build the maps again from
            the cog (⚙) to fill it in.
        </p>
    );
}

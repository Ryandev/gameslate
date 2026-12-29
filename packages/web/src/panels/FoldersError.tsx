/** Why the PC could not look for a game's folders, where a game's folders are switched
 * (SETTINGS-674): without it the page shows none and says nothing. */
export function FoldersError({ message }: { message: string | null }) {
    if (message === null) return null;
    return (
        <p className="plugin-job-note is-error" role="alert">
            {message}
        </p>
    );
}

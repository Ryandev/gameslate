import { Fragment } from 'react';
import type { FileLine } from '@mabelguide/sdk';

/** What was looked for and where, in the core's words, each folder in an element of its own
 * (FILES-32): its own class, since `plugin-files-folder` is the card's list of what a plugin reads
 * (FILES-06), which a check and a reader count line by line. Says only "no game files" when the plugin names none. */
export function NotFoundNote(props: { lookedFor: readonly FileLine[] }) {
    if (props.lookedFor.length === 0) {
        return <p className="plugin-job-note">No game files found in the usual places.</p>;
    }
    const files = [...new Set(props.lookedFor.map(l => l.files))].join('; ');
    return (
        <p className="plugin-job-note">
            We couldn&apos;t find {files}. Looked in{' '}
            {props.lookedFor.map((l, i) => (
                <Fragment key={l.folder}>
                    {i > 0 && ', '}
                    <span className="plugin-looked-folder">{l.folder}</span>
                </Fragment>
            ))}
            ; put it in one of these.
        </p>
    );
}

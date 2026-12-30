import { Fragment } from 'react';
import type { ReadPlace } from '@gameslate/sdk';
import { IconCheck } from '../icons.js';
import { fullPath, readGroups, type ReadGroup, type ReadRow } from './readGroups.js';

/*
 * What a plugin reads (docs/specs/plugin-files.md, FILES-34 to 38): the kinds of file, then every
 * folder they are read from, marked with whether it is on the PC. The one drawing of it, for a game's
 * permissions page, the question before a build and every other ask about files.
 */

/** A folder's permission, drawn on each of its bullets (SETTINGS-857, 858). */
export interface FolderSwitch {
    folder: string;
    on: boolean;
    usable: boolean;
    /** the PC is saving this folder's answer (SETTINGS-645) */
    saving: boolean;
    /** the other games that read it (SETTINGS-393) */
    shared: string | undefined;
    onPress: () => void;
}

/* a long path breaks after its slashes, never in a name that fits */
function FolderPath({ path, home }: { path: string; home: string | undefined }) {
    const parts = fullPath(path, home).match(/[^\\/]*[\\/]|[^\\/]+/g) ?? [];
    return (
        <span className="file-group-path">
            {parts.map((part, i) => (
                /* the parts of one fixed text, in order: their place is their identity */
                <Fragment key={i}>
                    {i > 0 && <wbr />}
                    {part}
                </Fragment>
            ))}
        </span>
    );
}

/** Said where a bullet stands for each folder inside one, and some of those are off (FILES-43). */
export const OFF_INSIDE = 'Folders inside it that are switched off are not read';

/* why nothing is read from a folder that is here (FILES-39, 41), or null: one with a switch on its
 * bullet has its answer there */
function whyNotRead(row: ReadRow, of: FolderSwitch | undefined): string | null {
    if (row.unused === 'empty')
        return 'Found on this PC, but GameSlate found nothing to read in it';
    if (row.unused === 'other') return 'Found on this PC, but not read';
    if (of || row.blocked === undefined) return null;
    return row.blocked === 'folder'
        ? 'Found on this PC, and switched off'
        : 'Found on this PC, but not read';
}

/* what is said of a folder that isn't here; that it is off only where the folder is, not its game */
function notFound(row: ReadRow): string {
    if (row.blocked === 'folder') return 'Not found on this PC, and switched off';
    return row.folder === null ? 'None of these found on this PC' : 'Not found on this PC';
}

/* the PC's look at the folder (FILES-37); nothing where it said nothing */
function Mark({ row, why }: { row: ReadRow; why: string | null }) {
    if (row.here === undefined) return null;
    if (row.here && why === null)
        return (
            <span className="file-group-here">
                <IconCheck size={15} /> Found on this PC
            </span>
        );
    return <span className="file-group-gone">{row.here ? why : notFound(row)}</span>;
}

function Row(props: { row: ReadRow; home: string | undefined; of: FolderSwitch | undefined }) {
    const { row, home, of } = props;
    const line = of?.saving ? 'Saving…' : of?.shared;
    const why = whyNotRead(row, of);
    return (
        <li className={row.here === false || (row.here && why !== null) ? 'is-missing' : undefined}>
            <span className="file-group-text">
                <span>
                    {row.each && 'Each folder inside '}
                    <FolderPath path={row.path} home={home} />
                </span>
                <Mark row={row} why={why} />
                {row.here && row.offInside && why === null && of?.on !== false && (
                    <span className="file-group-also">{OFF_INSIDE}</span>
                )}
                {line !== undefined && <span className="file-group-also">{line}</span>}
            </span>
            {of && (
                <button
                    type="button"
                    role="switch"
                    aria-checked={of.on}
                    aria-label={`${row.each ? 'Each folder inside ' : ''}${fullPath(row.path, home)}`}
                    className="file-group-switch"
                    disabled={!of.usable || of.saving}
                    onClick={of.onPress}
                >
                    <span className={`switch${of.on ? ' on' : ''}`} aria-hidden="true" />
                </button>
            )}
        </li>
    );
}

function Heading({ group, home }: { group: ReadGroup; home: string | undefined }) {
    return (
        <p className="file-group-head">
            {group.kind === 'files' ? (
                <>
                    Reads <strong>{group.words}</strong> from:
                </>
            ) : (
                <>
                    Reads <strong>the same folders and files</strong> as in{' '}
                    <FolderPath path={group.as} home={home} />, from:
                </>
            )}
        </p>
    );
}

/** Said under a list with a folder that isn't on the PC (FIRSTRUN-93): the yes covers it too, unless
 * it is switched off, which its own bullet says (FILES-41, `laterRead`). */
export const NOT_FOUND_ALLOWED =
    'Folders not found on this PC are allowed too, if they appear later.';

export function FileGroups(props: {
    places: readonly ReadPlace[];
    /** the PC's home folder, for the `~` (FILES-38) */
    home: string | undefined;
    switches?: readonly FolderSwitch[];
    /** the folders that come first: the one the game was found in (FIRSTRUN-26) */
    top?: (folder: string) => boolean;
}) {
    const { places, home, switches = [], top } = props;
    const switchOf = (folder: string | null) => switches.find(s => s.folder === folder);
    /* the switch that decides a bullet: a subfolder that is off while the folder around it is on has
     * its own, where this game has one for it (FILES-43) */
    const decides = (row: ReadRow) => {
        const around = switchOf(row.folder);
        return around?.on && row.blocked === 'folder' ? switchOf(row.path) : around;
    };
    const groups = readGroups(places, {
        byItself: folder => switchOf(folder) !== undefined,
        ...(top ? { top } : {}),
    });
    return (
        <div className="file-groups">
            {groups.map(group => (
                <div
                    className="file-group"
                    key={`${group.kind} ${group.rows[0]?.path} ${group.kind === 'files' ? group.words : group.as}`}
                >
                    <Heading group={group} home={home} />
                    <ul>
                        {group.rows.map(row => (
                            <Row
                                key={`${row.folder ?? ''} ${row.each} ${row.path}`}
                                row={row}
                                home={home}
                                of={decides(row)}
                            />
                        ))}
                    </ul>
                </div>
            ))}
        </div>
    );
}

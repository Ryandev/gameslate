import { useState } from 'react';
import type { NotesBlock } from '../connection/update-notes.js';
import { HelpEntry } from './HelpEntry.js';

/* text from the signed release, never markup (UPDATES-19) */
function Block({ block }: { block: NotesBlock }) {
    switch (block.kind) {
        case 'heading':
            return <h4 className="update-area">{block.text}</h4>;
        case 'paragraph':
            return <p>{block.text}</p>;
        case 'bullets':
            return (
                <ul>
                    {block.items.map((item, at) => (
                        <li key={at}>{item}</li>
                    ))}
                </ul>
            );
    }
}

/** What's new in a version: a row that opens and shuts as Help's do, shut at first, so the long list never
 * stands between the player and what the page asks of them (UPDATES-42, 44). */
export function UpdateNotes(props: { version: string; blocks: readonly NotesBlock[] }) {
    const [open, setOpen] = useState(false);
    return (
        <div className="unpaired-help share-help update-notes">
            <HelpEntry
                level={3}
                question={`What's new in ${props.version}`}
                open={open}
                onToggle={() => setOpen(!open)}
            >
                {props.blocks.map((block, at) => (
                    <Block key={at} block={block} />
                ))}
            </HelpEntry>
        </div>
    );
}

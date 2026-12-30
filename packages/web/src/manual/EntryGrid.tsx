import { useState } from 'react';
import type { ReferenceSection } from '@mabelguide/sdk';
import { getReferenceEntryStatus, spoilerKey } from '@mabelguide/sdk';
import { entryIconSrc } from '../prompt/guide-context.js';
import { EntryDetails, Sequence } from '../widgets/EntryDetails.js';
import { EntryPinAction } from '../widgets/RowPinAction.js';
import { PictureGrid, type PictureTile } from '../widgets/PictureGrid.js';
import { RowDetails } from '../widgets/RowDetails.js';
import type { EntryView } from '../widgets/ReferenceSections.js';
import { RevealButton, UnseenMark } from '../widgets/Spoilers.js';
import { AskThis } from './AskThis.js';
import type { PageProps } from './pages.js';

/*
 * REFMAN-31: a manual page's entries as the enemy grid draws them (#533): pictures with the name
 * beneath, a tap opening the entry under its row with the rows, "Ask AI" and "Show on map" that
 * Ref's own entry has. A held-back one is a "?" tile whose details are its Reveal.
 */

type Props = Pick<PageProps, 'state' | 'ctx' | 'guide'> & {
    section: ReferenceSection;
    /** the section's entries as the spoiler setting draws them, numbered by their place in it */
    views: readonly EntryView[];
    all: readonly EntryView[];
};

/** A grid is for a list that is mostly pictures; one with few is cards, not empty boxes (REFMAN-31). */
export const mostlyPictures = (props: Pick<Props, 'views' | 'guide'>): boolean => {
    /* the held-back ones count too, or a page with nothing found yet is tall "?" cards */
    const pictured = props.views.filter(v => entryIconSrc(props.guide, v.entry) !== null);
    return pictured.length * 2 > props.views.length;
};

export function EntryGrid(props: Props) {
    const { section, views, all, state, ctx, guide } = props;
    const [openKey, setOpenKey] = useState<string | null>(null);
    const tracked = views.some(v => v.entry.item ?? v.entry.done);
    const tiles = views.map((v, i): PictureTile & { view: EntryView } => {
        const held = v.view === 'masked';
        return {
            key: v.entry.id,
            name: held ? '' : v.entry.title,
            mark: state ? getReferenceEntryStatus(v.entry, state, ctx) : 'untracked',
            picture: held ? null : entryIconSrc(guide, v.entry),
            unseen: held,
            number: all.findIndex(a => a.entry.id === v.entry.id) + 1,
            dom: held ? `held-${i}` : v.entry.id,
            view: v,
        };
    });
    return (
        <PictureGrid
            tiles={tiles}
            openKey={openKey}
            onOpen={setOpenKey}
            showMark={tracked}
            markKind="item"
            details={({ view: v, dom, name }, tip) => (
                <RowDetails
                    key={`details-${dom}`}
                    scrollKey={dom}
                    tip={tip}
                    id={`actor-details-${dom}`}
                    label={v.view === 'masked' ? 'Not seen yet' : `${name}, details`}
                >
                    {v.view === 'masked' ? (
                        <p className="actor-unseen">
                            <UnseenMark />
                            <RevealButton
                                revealKey={spoilerKey.reference(section.id, v.entry.id)}
                            />
                            {v.entry.area && <span className="person-area">{v.entry.area}</span>}
                        </p>
                    ) : (
                        <>
                            <h3 className="actor-details-name">{v.entry.title}</h3>
                            {v.entry.sequence && <Sequence steps={v.entry.sequence} />}
                            {v.entry.summary && <p>{v.entry.summary}</p>}
                            <EntryDetails entry={v.entry} state={state} ctx={ctx} guide={guide} />
                            {(v.entry.pinId ?? v.entry.pins) && (
                                <div className="guide-acts">
                                    <EntryPinAction
                                        guide={guide}
                                        entry={v.entry}
                                        state={state}
                                        ctx={ctx}
                                    />
                                </div>
                            )}
                            <AskThis guide={guide} title={v.entry.title} />
                        </>
                    )}
                </RowDetails>
            )}
        />
    );
}

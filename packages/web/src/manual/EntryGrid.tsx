import { useState } from 'react';
import type { ReferenceSection } from '@gameslate/sdk';
import { getReferenceEntryStatus, spoilerKey } from '@gameslate/sdk';
import { entryIconSrc } from '../prompt/guide-context.js';
import { EntryDetails, Sequence } from '../widgets/EntryDetails.js';
import { AskAction, PinAction } from '../widgets/GuideBits.js';
import { PictureGrid, type PictureTile } from '../widgets/PictureGrid.js';
import { RowDetails } from '../widgets/RowDetails.js';
import type { EntryView } from '../widgets/ReferenceSections.js';
import { RevealButton, UnseenMark } from '../widgets/Spoilers.js';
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

/** A grid is for a list with pictures; one with none is cards (the pages' own). */
export const anyPicture = (props: Pick<Props, 'views' | 'guide'>): boolean =>
    props.views.some(v => v.view === 'shown' && entryIconSrc(props.guide, v.entry) !== null);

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
                            <div className="guide-acts">
                                <PinAction
                                    guide={guide}
                                    pinId={v.entry.pinId}
                                    locationId={v.entry.locationId}
                                />
                                <AskAction
                                    guide={guide}
                                    prompt={`Tell me about ${v.entry.title}: what it is for, and how I get it from where I am now. Keep it short.`}
                                />
                            </div>
                        </>
                    )}
                </RowDetails>
            )}
        />
    );
}

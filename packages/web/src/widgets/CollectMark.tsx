import type { CollectibleStatus } from '@mabelguide/sdk';
import { UnknownMark } from './GuideBits.js';

const picClass = (status: CollectibleStatus) =>
    status === 'collected' ? '' : status === 'missing' ? 'is-missing' : 'is-untracked';

/**
 * A checklist entry's picture, as a slot grid draws its item (ITEMS-28): in colour once
 * collected, dimmed while missing, grey in a dashed frame while not tracked. With no picture
 * (`src` null) the same square frame holds a plain "?" (ITEMS-29): it means "no picture", and the
 * state is said by the frame, as for a picture. It isn't the unknown mark: a ring in a frame
 * would read as "not tracked" in every state.
 */
export function CollectPicture({ src, status }: { src: string | null; status: CollectibleStatus }) {
    if (src === null) {
        return (
            <span className={`collect-pic collect-pic-none ${picClass(status)}`} aria-hidden="true">
                ?
            </span>
        );
    }
    return <img src={src} alt="" loading="lazy" className={`collect-pic ${picClass(status)}`} />;
}

/**
 * The round mark of a checklist with no pictures at all: filled once collected, an empty ring
 * while missing, and the one unknown mark while not tracked (design rules 4 and 8: a dashed ring
 * of its own would be a second way of drawing it).
 */
export function CollectDot({ status }: { status: CollectibleStatus }) {
    if (status === 'untracked') return <UnknownMark className="collect-dot-unknown" />;
    return <span className={`collect-dot ${status === 'collected' ? 'got' : 'missing'}`} />;
}

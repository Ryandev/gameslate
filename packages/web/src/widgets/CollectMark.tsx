import type { CollectibleStatus } from '@gameslate/sdk';

const picClass = (status: CollectibleStatus) =>
    status === 'collected' ? '' : status === 'missing' ? 'is-missing' : 'is-untracked';
const dotClass = (status: CollectibleStatus) =>
    status === 'collected' ? 'got' : status === 'missing' ? 'missing' : 'unknown';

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

/** The round mark of a checklist with no pictures at all. */
export function CollectDot({ status }: { status: CollectibleStatus }) {
    return <span className={`collect-dot ${dotClass(status)}`} />;
}

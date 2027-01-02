import { useState } from 'react';
import { GUIDE_SANDBOX, guideHost, opensInFrame, type Guide } from './guides.js';

/*
 * A guide's page (GUIDES-11): a thin bar, and the guide's own page filling the rest in a
 * sandboxed frame. A site known to refuse being shown (GUIDES-14) gets one note and a button that
 * opens it in the browser, never a blank frame. The page can't read where the player has been in
 * the guide (another site's frame is closed to it), so Reload goes back to the saved address.
 */

/** Remove, asked twice: the first tap offers "Remove this guide" or "Keep", at the bar's far end. */
function RemoveGuide({ onRemove }: { onRemove: () => Promise<boolean> }) {
    const [sure, setSure] = useState(false);
    const [removing, setRemoving] = useState(false);
    const remove = async () => {
        setRemoving(true);
        const done = await onRemove();
        if (!done) setRemoving(false);
        setSure(false);
    };
    return sure ? (
        <>
            <button
                type="button"
                className="tool-btn danger-btn guide-remove"
                disabled={removing}
                onClick={() => void remove()}
            >
                Remove this guide
            </button>
            <button type="button" className="tool-btn" onClick={() => setSure(false)}>
                Keep
            </button>
        </>
    ) : (
        <button type="button" className="tool-btn guide-remove" onClick={() => setSure(true)}>
            Remove…
        </button>
    );
}

export function GuidePage(props: {
    guide: Guide;
    /** the page's policy, served before this guide was saved, doesn't allow its site yet */
    needsReload?: boolean;
    /** why the last removal (or the list) failed, shown here where it was tried */
    problem?: string | null;
    /** a Chat answer is arriving: loading now would cut it off (GUIDES-22) */
    answerArriving?: boolean;
    /** loads Mabel again and comes back here (GUIDES-22) */
    onLoad: () => void;
    /** resolves true once the PC has removed it */
    onRemove: () => Promise<boolean>;
}) {
    const { guide } = props;
    const [reloads, setReloads] = useState(0);
    /* a site that refuses keeps its own note: no load would show it (GUIDES-14) */
    const refused = !opensInFrame(guide);
    const inFrame = !refused && !props.needsReload;
    const openInBrowser = (
        <a
            className="tool-btn guide-open"
            href={guide.url}
            target="_blank"
            rel="noopener noreferrer"
        >
            Open in browser ↗
        </a>
    );
    return (
        <main className="fm-main guide-page" data-guide-page={guide.id}>
            <div className="guide-bar">
                <span className="guide-host" title={guide.name}>
                    {guideHost(guide.url)}
                </span>
                {inFrame && (
                    <button
                        type="button"
                        className="tool-btn"
                        onClick={() => setReloads(n => n + 1)}
                    >
                        ↻ Reload
                    </button>
                )}
                {inFrame && openInBrowser}
                <RemoveGuide onRemove={props.onRemove} />
            </div>
            {props.problem && (
                <p className="guide-problem" role="alert">
                    {props.problem}
                </p>
            )}
            {inFrame ? (
                <iframe
                    key={reloads}
                    className="guide-frame"
                    title={guide.name}
                    src={guide.url}
                    sandbox={GUIDE_SANDBOX}
                    referrerPolicy="no-referrer"
                />
            ) : (
                <div className="guide-refused">
                    {refused ? (
                        <p>This site doesn’t let other apps show it.</p>
                    ) : (
                        <>
                            <p>Mabel has to load again to show this guide.</p>
                            <button
                                type="button"
                                className="tool-btn guide-load"
                                disabled={props.answerArriving}
                                onClick={props.onLoad}
                            >
                                Show it here
                            </button>
                        </>
                    )}
                    {openInBrowser}
                </div>
            )}
        </main>
    );
}

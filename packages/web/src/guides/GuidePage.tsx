import { useState } from 'react';
import { GUIDE_SANDBOX, guideHost, opensInFrame, type Guide } from './guides.js';

/*
 * A guide's page (GUIDES-11): a thin bar, and the guide's own page filling the rest in a
 * sandboxed frame. A site known to refuse being shown (GUIDES-14) gets one note and a button that
 * opens it in the browser, never a blank frame. The page can't read where the player has been in
 * the guide (another site's frame is closed to it), so Reload goes back to the saved address.
 */

export function GuidePage({ guide, onRemove }: { guide: Guide; onRemove: () => void }) {
    const [reloads, setReloads] = useState(0);
    const inFrame = opensInFrame(guide);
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
                {inFrame && (
                    <button
                        type="button"
                        className="tool-btn"
                        onClick={() => setReloads(n => n + 1)}
                    >
                        ↻ Reload
                    </button>
                )}
                <span className="guide-host">{guideHost(guide.url)}</span>
                {inFrame && openInBrowser}
                <button type="button" className="tool-btn guide-remove" onClick={onRemove}>
                    Remove
                </button>
            </div>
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
                    <p>This site doesn’t let other apps show it.</p>
                    {openInBrowser}
                </div>
            )}
        </main>
    );
}

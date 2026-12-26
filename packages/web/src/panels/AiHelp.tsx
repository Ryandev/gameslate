/* The in-app setup pages for each type of AI key (SETTINGS-19), and the "No AI set up yet" note
 * that Chat and Settings → Chat AI both show (CHAT-05). Served with the web app by the PC, so
 * they open with no internet. */
import type { SettingsPageId } from '../settings/settings-route.js';
import { useEffect, useState } from 'react';
import { FREE_AS_OF, FREE_OPTIONS, HELP_PAGES, type HelpTopic } from '../ai/ai-help.js';
import { IconClose } from '../icons.js';

/** A pop-up with one type's setup steps; closes with ✕, Esc or a tap outside. */
export function AiHelpSheet(props: { topic: HelpTopic; onClose: () => void }) {
    const { onClose } = props;
    const page = HELP_PAGES[props.topic];
    const free = FREE_OPTIONS.find(o => o.kind === props.topic);
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    return (
        <div className="settings-backdrop" onClick={onClose}>
            <section
                className="settings-modal ai-help-sheet"
                role="dialog"
                aria-label={page.title}
                onClick={e => e.stopPropagation()}
            >
                <div className="modal-header">
                    <h2>{page.title}</h2>
                    <button
                        type="button"
                        className="tool-btn icon-only"
                        aria-label="Close"
                        onClick={onClose}
                    >
                        <IconClose />
                    </button>
                </div>
                <ol className="ai-help-steps">
                    {page.steps.map(step => (
                        <li key={step}>{step}</li>
                    ))}
                </ol>
                {free && (
                    <p className="ai-help-free">
                        What&apos;s free (as of {FREE_AS_OF}): {free.limits} Check the
                        provider&apos;s page:{' '}
                        <a href={free.source} target="_blank" rel="noreferrer">
                            {free.source}
                        </a>
                    </p>
                )}
                {page.links.length > 0 && (
                    <ul className="ai-help-links">
                        {page.links.map(l => (
                            <li key={l.url}>
                                <a href={l.url} target="_blank" rel="noreferrer">
                                    {l.label}
                                </a>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}

/** CHAT-05: no AI set up yet, and the free ways to try one; each opens its setup page (CHAT-06). */
export function NoAiNote(props: { onOpenSettings?: (page: SettingsPageId) => void }) {
    const [topic, setTopic] = useState<HelpTopic | null>(null);
    return (
        <div className="no-ai-note" role="status">
            <p className="no-ai-title">No AI set up yet. Free ways to try it:</p>
            <ul className="no-ai-options">
                {FREE_OPTIONS.map(o => (
                    <li key={o.kind}>
                        <button
                            type="button"
                            className="text-link-btn"
                            onClick={() => setTopic(o.kind)}
                        >
                            {o.name}
                        </button>{' '}
                        <span>({o.free})</span>
                    </li>
                ))}
            </ul>
            <p className="no-ai-small">Not sponsored: GameSlate gets nothing from these links.</p>
            <div className="no-ai-actions">
                <button type="button" className="text-link-btn" onClick={() => setTopic('choose')}>
                    How to choose
                </button>
                {props.onOpenSettings && (
                    <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => props.onOpenSettings?.('ai')}
                    >
                        Set one up in Settings → Chat AI
                    </button>
                )}
            </div>
            {topic && <AiHelpSheet topic={topic} onClose={() => setTopic(null)} />}
        </div>
    );
}

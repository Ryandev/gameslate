import type { ChangeEvent, Dispatch, MutableRefObject, SetStateAction } from 'react';
import { IconClose } from '../icons.js';
import type { NoteDraft } from './note-draft.js';

/* One-tap labels for the most common reasons to come back to a spot, in any game (MAP-649). */
const QUICK_LABELS = ['Locked', 'Come back', 'Can’t reach yet', 'Need an item'];

function QuickLabels(props: {
    setDraft: Dispatch<SetStateAction<NoteDraft | null>>;
    titleInputRef: MutableRefObject<HTMLInputElement | null>;
}) {
    const { setDraft, titleInputRef } = props;
    return (
        <div className="note-quick-tags">
            {QUICK_LABELS.map(preset => (
                <button
                    key={preset}
                    type="button"
                    className="note-quick-chip"
                    onClick={() => {
                        setDraft(prev => (prev ? { ...prev, label: preset } : prev));
                        titleInputRef.current?.focus();
                    }}
                >
                    {preset}
                </button>
            ))}
        </div>
    );
}

/** Drop or edit a personal map note: quick labels, a label, optional details. */
export function NoteEditor(props: {
    draft: NoteDraft;
    setDraft: Dispatch<SetStateAction<NoteDraft | null>>;
    titleInputRef: MutableRefObject<HTMLInputElement | null>;
    onSubmit: () => void;
}) {
    const { draft, setDraft, titleInputRef, onSubmit } = props;
    const setField =
        (key: 'label' | 'note') =>
        (e: ChangeEvent<HTMLInputElement>): void =>
            setDraft(prev => (prev ? { ...prev, [key]: e.target.value } : prev));
    return (
        <div className="spot-popover" onClick={e => e.stopPropagation()}>
            <div className="pop-title">
                <span>{draft.isEdit ? 'Edit Map Note' : 'Drop Map Note'}</span>
                <button
                    type="button"
                    className="close-hit-btn"
                    aria-label="Cancel note"
                    onClick={() => setDraft(null)}
                >
                    <IconClose />
                </button>
            </div>
            <form
                className="note-editor-form"
                onSubmit={e => {
                    e.preventDefault();
                    onSubmit();
                }}
            >
                <QuickLabels setDraft={setDraft} titleInputRef={titleInputRef} />
                <input
                    ref={titleInputRef}
                    className="fm-input"
                    type="text"
                    maxLength={120}
                    placeholder="Label (e.g. Locked, needs a key)"
                    value={draft.label}
                    onChange={setField('label')}
                />
                <input
                    className="fm-input"
                    type="text"
                    maxLength={400}
                    placeholder="Optional details (ledge, switch, code…)"
                    value={draft.note}
                    onChange={setField('note')}
                />
                <div className="spot-actions">
                    <button
                        type="submit"
                        className="spot-action-btn primary"
                        disabled={!draft.label.trim()}
                    >
                        {draft.isEdit ? 'Save changes' : 'Save note'}
                    </button>
                    <button
                        type="button"
                        className="spot-action-btn"
                        onClick={() => setDraft(null)}
                    >
                        Cancel
                    </button>
                </div>
            </form>
        </div>
    );
}

import { useId, useState } from 'react';

/*
 * The box a "+" opens (GUIDES-11): the address, an optional name, Add. It says up front what the
 * PC found out when it saved the guide: a site that refuses being shown opens in the browser
 * from its tab, so that's said after the add, with the guide already saved.
 */

export function AddGuideDialog(props: {
    gameTitle: string;
    error: string | null;
    onAdd: (url: string, name: string) => Promise<boolean>;
    onClose: () => void;
}) {
    const [url, setUrl] = useState('');
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const id = useId();
    const submit = async () => {
        setBusy(true);
        const ok = await props.onAdd(url, name);
        setBusy(false);
        if (ok) props.onClose();
    };
    return (
        <div
            className="settings-backdrop"
            onMouseDown={e => e.target === e.currentTarget && props.onClose()}
        >
            <form
                className="guide-add"
                role="dialog"
                aria-modal="true"
                aria-labelledby={`${id}-t`}
                onSubmit={e => {
                    e.preventDefault();
                    void submit();
                }}
                onKeyDown={e => e.key === 'Escape' && props.onClose()}
            >
                <h2 id={`${id}-t`}>Add a guide for {props.gameTitle}</h2>
                <p>
                    Paste the address of a guide you want beside the game. It is kept on this PC, so
                    every screen has it.
                </p>
                <label htmlFor={`${id}-u`}>Address</label>
                <input
                    id={`${id}-u`}
                    type="url"
                    placeholder="https://"
                    value={url}
                    onChange={e => setUrl(e.target.value)}
                    autoFocus
                />
                <label htmlFor={`${id}-n`}>Name (optional)</label>
                <input
                    id={`${id}-n`}
                    type="text"
                    placeholder="The site's name if left empty"
                    value={name}
                    onChange={e => setName(e.target.value)}
                />
                {props.error && (
                    <p className="guide-add-error" role="alert">
                        {props.error}
                    </p>
                )}
                <div className="guide-add-actions">
                    <button type="button" className="tool-btn" onClick={props.onClose}>
                        Cancel
                    </button>
                    <button
                        type="submit"
                        className="tool-btn guide-add-go"
                        disabled={busy || !url.trim()}
                    >
                        {busy ? 'Checking the site…' : 'Add'}
                    </button>
                </div>
            </form>
        </div>
    );
}

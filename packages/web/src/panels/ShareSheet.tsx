import { useEffect, useMemo, useState } from 'react';
import { IconClose, IconCopy } from '../icons.js';
import { encodeQrMatrix } from '../qr.js';

/** The address another device opens: this app, with no token or setup in it. */
export function shareUrl(): string {
    return `${window.location.origin}${window.location.pathname}`;
}

/** Copies the share link; says "Copied" for a moment. */
export function CopyLinkButton() {
    const [copied, setCopied] = useState(false);
    return (
        <button
            type="button"
            className="tool-btn"
            onClick={() => {
                /* clipboard access can be refused (insecure origin); the button just stays as is */
                navigator.clipboard.writeText(shareUrl()).then(
                    () => {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 1800);
                    },
                    () => undefined,
                );
            }}
        >
            <IconCopy />
            <span>{copied ? 'Copied' : 'Copy link'}</span>
        </button>
    );
}

/** What plain http means, said under every link to this app (SETTINGS-22). */
export function UnsecuredNote() {
    return (
        <p className="qr-help share-unsecured">
            This connection is unsecured: anyone on your local network or Wi-Fi can see what
            GameSlate shows and change it (pins, plugins, map builds), and a plugin installed from
            here can read files on the PC. Your AI key is never sent to the PC.
        </p>
    );
}

function QrCode(props: { url: string; modules: boolean[][] }) {
    const { modules } = props;
    const size = modules.length + 6;
    return (
        <svg
            className="share-qr"
            viewBox={`-3 -3 ${size} ${size}`}
            role="img"
            aria-label={`QR code for ${props.url}`}
            shapeRendering="crispEdges"
        >
            <rect x="-3" y="-3" width={size} height={size} fill="#FCFBF8" rx="2" />
            {modules.map((row, y) =>
                row.map((dark, x) =>
                    dark ? (
                        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#181715" />
                    ) : null,
                ),
            )}
        </svg>
    );
}

/** A pop-up with a large QR code of the share link, for another device to scan. */
export function ShareSheet(props: { onClose: () => void }) {
    const url = shareUrl();
    /* a URL too long for a QR code can't be drawn as one; the link is still there to copy */
    const modules = useMemo(() => {
        try {
            return encodeQrMatrix(url);
        } catch {
            return null;
        }
    }, [url]);
    const { onClose } = props;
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
                className="settings-modal share-sheet"
                role="dialog"
                aria-label="Share with another device"
                onClick={e => e.stopPropagation()}
            >
                <div className="modal-header">
                    <h2>Scan to open GameSlate</h2>
                    <button
                        type="button"
                        className="tool-btn icon-only"
                        aria-label="Close"
                        onClick={onClose}
                    >
                        <IconClose />
                    </button>
                </div>
                {modules && <QrCode url={url} modules={modules} />}
                <p className="share-url">{url}</p>
                <UnsecuredNote />
                <CopyLinkButton />
            </section>
        </div>
    );
}

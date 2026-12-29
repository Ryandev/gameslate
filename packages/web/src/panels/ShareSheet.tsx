import { useEffect, useMemo, useRef, useState } from 'react';
import { IconClose, IconCopy } from '../icons.js';
import { SECURITY_NOTICE, authorityText, type AuthorityCheck } from '@gameslate/sdk';
import { encodeQrMatrix } from '../qr.js';
import { keepFocusIn, useRestoreFocus } from './useModalFocus.js';

/** Copies the share link (`shareLink`: this app, with no token or setup in it); says "Copied"
 * for a moment. */
export function CopyLinkButton(props: { url: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <button
            type="button"
            className="tool-btn"
            onClick={() => {
                /* clipboard access can be refused (insecure origin); the button just stays as is */
                navigator.clipboard.writeText(props.url).then(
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

/** What the connection protects and what it doesn't, under every link to this app (PAIRING-21,
 * which replaced SETTINGS-22 on 2026-12-18). */
export function SecurityNote() {
    return <p className="qr-help share-security">{SECURITY_NOTICE}</p>;
}

/** The landing page by address, under the link (PAIRING-36): for a device that can't resolve
 * the PC's `.local` name. An iPhone or iPad opening it is sent back to the name. */
export function AddressFallback(props: { link: string | null }) {
    if (props.link === null) return null;
    return (
        <p className="qr-help share-address">
            If that doesn't open, use <span className="share-address-url">{props.link}</span>
        </p>
    );
}

/** GameSlate's certificate to compare with the one a device installed (PAIRING-20): on the
 * PC's own page only, where no page in the middle can rewrite it; the PC gives no other device
 * one (`authority` null). A check, not a step. */
export function AuthorityFingerprint(props: { authority: AuthorityCheck | null }) {
    if (props.authority === null) return null;
    return (
        <p className="qr-help share-fingerprint">
            {authorityText(props.authority)}. Optional: compare this with the installed
            certificate's details on your device.
        </p>
    );
}

/** A QR code of `url`; nothing when the URL is too long for one (the link is still shown). */
export function QrCode(props: { url: string }) {
    const { url } = props;
    const modules = useMemo(() => {
        try {
            return encodeQrMatrix(url);
        } catch {
            /* Recovered: any encoder failure (in practice a link too long for a QR; the encoder throws plain errors, so it can't be told apart) shows no QR code, and the link itself is still shown. */
            return null;
        }
    }, [url]);
    if (modules === null) return null;
    const size = modules.length + 6;
    return (
        <svg
            className="share-qr"
            viewBox={`-3 -3 ${size} ${size}`}
            role="img"
            aria-label={`QR code for ${url}`}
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
export function ShareSheet(props: {
    url: string;
    /** `shareAddressLink` */
    addressLink: string | null;
    onClose: () => void;
}) {
    const { url, onClose } = props;
    const box = useRef<HTMLElement>(null);
    useRestoreFocus(box);
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== 'Escape') return;
            /* closes the sheet and nothing else: the shell's own Escape leaves Settings (STEAMENTRY-03) */
            ev.preventDefault();
            ev.stopPropagation();
            onClose();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);
    return (
        <div className="settings-backdrop" onClick={onClose}>
            <section
                ref={box}
                className="settings-modal share-sheet"
                role="dialog"
                aria-modal="true"
                aria-label="Share with another device"
                onClick={e => e.stopPropagation()}
                onKeyDown={ev => keepFocusIn(box, ev)}
            >
                <div className="modal-header">
                    <h2>Scan to open GameSlate</h2>
                    <button
                        type="button"
                        className="tool-btn icon-only"
                        aria-label="Close"
                        autoFocus
                        onClick={onClose}
                    >
                        <IconClose />
                    </button>
                </div>
                <QrCode url={url} />
                <p className="share-url">{url}</p>
                <AddressFallback link={props.addressLink} />
                <SecurityNote />
                <CopyLinkButton url={url} />
            </section>
        </div>
    );
}

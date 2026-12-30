import { useMemo } from 'react';
import { encodeQrMatrix } from '../qr.js';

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

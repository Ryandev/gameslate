/*
 * Reads a colour as the browser reports it and measures contrast (WCAG), for the UI checks. One
 * reader for them all: the browser reports a color-mix() as `color(srgb 0.26 0.21 0.11)` on a 0-1
 * scale, which a reader of `rgb()` took for near black (2026-12-11: the current-tab check passed a
 * bright plate that way).
 */

/** A colour's red, green and blue, 0-255: `#rrggbb`, `rgb()`/`rgba()` or `color(srgb …)`. */
export function channels(css) {
    const text = css.trim();
    if (/^#[0-9a-f]{6}$/i.test(text)) return [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16));
    const srgb = text.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
    if (srgb) return srgb.slice(1, 4).map(v => Number(v) * 255);
    const lch = text.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/);
    if (lch)
        return oklchToSrgb(Number(lch[1]) / (lch[2] ? 100 : 1), Number(lch[3]), Number(lch[4]));
    const rgb = text.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
    if (rgb) return rgb.slice(1, 4).map(Number);
    throw new Error(`can't read the colour "${css}"`);
}

/** OKLCH (lightness 0-1, chroma, hue in degrees) as 0-255 sRGB, clamped: how a browser reports
 * a colour made with relative colour syntax (`oklch(from ...)`). */
function oklchToSrgb(l, c, hDeg) {
    const h = (hDeg * Math.PI) / 180;
    const [a, b] = [c * Math.cos(h), c * Math.sin(h)];
    const [l_, m_, s_] = [
        l + 0.3963377774 * a + 0.2158037573 * b,
        l - 0.1055613458 * a - 0.0638541728 * b,
        l - 0.0894841775 * a - 1.291485548 * b,
    ].map(v => v ** 3);
    const lin = [
        4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
        -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
        -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
    ];
    const enc = v =>
        255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
    return lin.map(enc);
}

/** Relative luminance, 0 (black) to 1 (white). */
export function luminance(css) {
    const lin = c => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = channels(css).map(lin);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio of two colours, 1 to 21. */
export function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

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
    const rgb = text.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
    if (rgb) return rgb.slice(1, 4).map(Number);
    throw new Error(`can't read the colour "${css}"`);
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

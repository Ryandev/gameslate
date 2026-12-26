/**
 * The D-pad's cross as a path (PADREF-77): arms `w` wide reaching `l` past the middle square, the
 * top arm's top-left corner at (x, y). Each outer corner takes a radius of an eighth of the arm
 * width; the four joins where the arms meet stay sharp.
 */
export function crossPath(x: number, y: number, w: number, l: number): string {
    const r = w / 8;
    const n = (v: number) => String(Math.round(v * 1000) / 1000);
    const arc = (dx: number, dy: number) => `a${n(r)} ${n(r)} 0 0 1 ${n(dx * r)} ${n(dy * r)}`;
    const flat = n(w - 2 * r);
    const arm = n(l - r);
    return [
        `M${n(x + r)} ${n(y)}h${flat}`,
        arc(1, 1),
        `v${arm}h${arm}`,
        arc(1, 1),
        `v${flat}`,
        arc(-1, 1),
        `h-${arm}v${arm}`,
        arc(-1, 1),
        `h-${flat}`,
        arc(-1, -1),
        `v-${arm}h-${arm}`,
        arc(-1, -1),
        `v-${flat}`,
        arc(1, -1),
        `h${arm}v-${arm}`,
        arc(1, -1),
        'Z',
    ].join('');
}

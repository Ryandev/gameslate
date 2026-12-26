import { crossPath } from './cross.js';
import type { Pad } from './types.js';

/**
 * An N64 pad (PADREF-11, PADREF-15). The body's outline and where each button sits are traced from
 * LambBrainz's scan of the shell (thingiverse.com/thing:5859650, Creative Commons Attribution; THIRD_PARTY_NOTICES.md),
 * laid flat, smoothed and mirrored; the buttons' shapes are our own.
 */
export const N64_PAD: Pad = {
    id: 'n64',
    height: 408,
    viewBox: '0 -6 400 414',
    body: 'M200 30C185.2 30 137.7 35.2 128 45.7C123 51.1 123.3 59.3 116.2 62.2C113.2 63.5 103.1 64.5 99.3 65C72.8 68.5 53.6 70.7 35 92.4C28.4 100 23.5 109 20.6 118.7C16.9 131.2 18 141.4 16.3 153.9C14.2 169.2 10.3 183.2 8.7 199.2C6 224.6 7.1 295.6 20.9 315.7C24.5 321.1 29.8 324.7 36.3 325.2C42.4 325.6 48.2 323.1 52.3 318.7C66.4 303.2 81.1 224.5 88.1 218.9C93.8 214.2 109 217 116.4 217.7C128.7 219.1 138.2 223.6 143.2 235.6C154.3 262.6 159.7 403.5 200 403.5C240.3 403.5 245.7 262.6 256.8 235.6C261.8 223.6 271.3 219.1 283.6 217.7C291 217 306.2 214.2 311.9 218.9C318.9 224.5 333.6 303.2 347.7 318.7C351.8 323.1 357.6 325.6 363.7 325.2C370.2 324.7 375.5 321.1 379.1 315.7C392.9 295.6 394 224.6 391.3 199.2C389.7 183.2 385.8 169.2 383.7 153.9C382 141.4 383.1 131.2 379.4 118.7C376.5 109 371.6 100 365 92.4C346.4 70.7 327.2 68.5 300.7 65C296.9 64.5 286.8 63.5 283.8 62.2C276.7 59.3 277 51.1 272 45.7C262.3 35.2 214.8 30 200 30Z',
    decor: [],
    groups: [
        {
            id: 'C',
            name: 'C buttons',
            hit: { x: 293, y: 98, w: 70, h: 66 },
            mark: {
                kind: 'letter',
                tag: 'text',
                attrs: { x: 328, y: 137, 'font-size': 15, 'text-anchor': 'middle' },
                text: 'C',
            },
        },
    ],
    buttons: [
        {
            id: 'L',
            name: 'L',
            x: 90,
            y: 40,
            side: 'top',
            route: [[90, -20]],
            hit: { x: 38, y: 0, w: 104, h: 62 },
            layer: 'behind',
            align: 'right',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: 'M38 94C48 58 76 36 110 35C121 35 126 40 126 49L126 70Z' },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 90, y: 57.5, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'L',
                },
            ],
        },
        {
            id: 'R',
            name: 'R',
            x: 310,
            y: 40,
            side: 'top',
            route: [[310, -20]],
            hit: { x: 258, y: 0, w: 104, h: 62 },
            layer: 'behind',
            align: 'left',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: 'M362 94C352 58 324 36 290 35C279 35 274 40 274 49L274 70Z' },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 310, y: 57.5, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'R',
                },
            ],
        },
        {
            id: 'dpad',
            name: 'D-pad',
            x: 82,
            y: 146,
            side: 'left',
            route: [[-2, 146]],
            hit: { cx: 82, cy: 146, r: 33 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: crossPath(72, 116, 20, 20) },
                },
            ],
        },
        {
            id: 'start',
            name: 'Start',
            x: 200,
            y: 157,
            side: 'left',
            route: [
                [162, 98],
                [-2, 98],
            ],
            hit: { cx: 200, cy: 157, r: 28 },
            layer: 'front',
            shapes: [{ kind: 'outline', tag: 'circle', attrs: { cx: 200, cy: 157, r: 13 } }],
        },
        {
            id: 'stick',
            name: 'Stick',
            x: 200,
            y: 231,
            side: 'left',
            route: [
                [150, 200],
                [-2, 200],
            ],
            hit: { cx: 200, cy: 231, r: 38 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M214.9 195L236 216.1L236 245.9L214.9 267L185.1 267L164 245.9L164 216.1L185.1 195Z',
                    },
                },
                { kind: 'inner', tag: 'circle', attrs: { cx: 200, cy: 231, r: 22 } },
            ],
        },
        {
            id: 'Z',
            name: 'Z',
            x: 200,
            y: 322,
            side: 'left',
            route: [
                [160, 370],
                [-2, 370],
            ],
            hit: { x: 168, y: 284, w: 64, h: 76 },
            layer: 'underneath',
            shapes: [
                {
                    kind: 'hidden',
                    tag: 'rect',
                    attrs: { x: 180, y: 292, width: 40, height: 58, rx: 11 },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 200, y: 327.1, 'font-size': 17, 'text-anchor': 'middle' },
                    text: 'Z',
                },
            ],
        },
        {
            id: 'cup',
            name: 'Top C',
            x: 328,
            y: 109,
            side: 'right',
            route: [[402, 109]],
            hit: { cx: 328, cy: 109, r: 12 },
            layer: 'front',
            group: 'C',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 328, cy: 109, r: 11 } },
                { kind: 'solid', tag: 'path', attrs: { d: 'M328 103L333.4 112.6L322.6 112.6Z' } },
            ],
        },
        {
            id: 'cleft',
            name: 'Left C',
            x: 305,
            y: 132,
            side: 'right',
            route: [[402, 132]],
            hit: { cx: 305, cy: 132, r: 12 },
            layer: 'front',
            group: 'C',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 305, cy: 132, r: 11 } },
                { kind: 'solid', tag: 'path', attrs: { d: 'M299 132L308.6 137.4L308.6 126.6Z' } },
            ],
        },
        {
            id: 'cright',
            name: 'Right C',
            x: 351,
            y: 132,
            side: 'right',
            route: [[402, 132]],
            hit: { cx: 351, cy: 132, r: 12 },
            layer: 'front',
            group: 'C',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 351, cy: 132, r: 11 } },
                { kind: 'solid', tag: 'path', attrs: { d: 'M357 132L347.4 137.4L347.4 126.6Z' } },
            ],
        },
        {
            id: 'cdown',
            name: 'Bottom C',
            x: 328,
            y: 155,
            side: 'right',
            route: [[402, 155]],
            hit: { cx: 328, cy: 155, r: 12 },
            layer: 'front',
            group: 'C',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 328, cy: 155, r: 11 } },
                { kind: 'solid', tag: 'path', attrs: { d: 'M328 161L333.4 151.4L322.6 151.4Z' } },
            ],
        },
        {
            id: 'B',
            name: 'B',
            x: 272,
            y: 154,
            side: 'right',
            route: [
                [284, 86],
                [402, 86],
            ],
            hit: { cx: 260, cy: 159, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 272, cy: 154, r: 15 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 272, y: 160, 'font-size': 17, 'text-anchor': 'middle' },
                    text: 'B',
                },
            ],
        },
        {
            id: 'A',
            name: 'A',
            x: 299,
            y: 181,
            side: 'right',
            route: [
                [312, 200],
                [402, 200],
            ],
            hit: { cx: 305, cy: 193, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 299, cy: 181, r: 15 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 299, y: 187, 'font-size': 17, 'text-anchor': 'middle' },
                    text: 'A',
                },
            ],
        },
    ],
};

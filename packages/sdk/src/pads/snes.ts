import { crossPath } from './cross.js';
import type { Pad } from './types.js';

/** A snes pad (PADREF-11, PADREF-15). Traced from Evan-Amos's photo (public domain; THIRD_PARTY_NOTICES.md). */
export const SNES_PAD: Pad = {
    id: 'snes',
    height: 212,
    viewBox: '0 -6 400 218',
    body: 'M200 46L282 46C294.3 46 311.2 45.1 323 46.2C327.2 46.6 331.6 47.8 335.6 49.1C368.8 59.9 387.9 87.4 391.1 121.3C391.4 124.6 392.1 127.1 392 130.4C390.8 167.9 360.5 199.6 324.1 206.2C306 209.5 286.7 206.5 270.5 197.8C264.6 194.6 260.2 190.8 253.4 189.5C247 188.1 235.7 188.9 228.8 188.9L200 189L171.2 188.9C164.3 188.9 153 188.1 146.6 189.5C139.8 190.8 135.4 194.6 129.5 197.8C113.3 206.5 94 209.5 75.9 206.2C39.5 199.6 9.2 167.9 8 130.4C7.9 127.1 8.6 124.6 8.9 121.3C12.1 87.4 31.2 59.9 64.4 49.1C68.4 47.8 72.8 46.6 77 46.2C88.8 45.1 105.7 46 118 46L200 46Z',
    decor: [
        { kind: 'decor', tag: 'circle', attrs: { cx: 310, cy: 126, r: 72 } },
        { kind: 'decor', tag: 'circle', attrs: { cx: 88.5, cy: 126, r: 45.5 } },
        {
            kind: 'decor',
            tag: 'path',
            attrs: {
                d: 'M262 111.1L298.6 82.8A19 19 0 0 1 321.8 112.9L285.3 141.1A19 19 0 0 1 262 111.1Z',
            },
        },
        {
            kind: 'decor',
            tag: 'path',
            attrs: {
                d: 'M298.8 139.3L335.3 111.1A19 19 0 0 1 358.5 141.1L322 169.3A19 19 0 0 1 298.8 139.3Z',
            },
        },
    ],
    groups: [],
    buttons: [
        {
            id: 'L',
            name: 'L',
            x: 88,
            y: 22,
            side: 'top',
            route: [[88, -20]],
            hit: { x: 40, y: -4, w: 96, h: 60 },
            layer: 'behind',
            align: 'right',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: 'M43 74C48 40 66 22 96 20C122 19 134 22 136 32L136 66Z' },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 92, y: 39.4, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'L',
                },
            ],
        },
        {
            id: 'R',
            name: 'R',
            x: 312,
            y: 22,
            side: 'top',
            route: [[312, -20]],
            hit: { x: 264, y: -4, w: 96, h: 60 },
            layer: 'behind',
            align: 'left',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: 'M357 74C352 40 334 22 304 20C278 19 266 22 264 32L264 66Z' },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 308, y: 39.4, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'R',
                },
            ],
        },
        {
            id: 'dpad',
            name: 'D-pad',
            x: 88.5,
            y: 126,
            side: 'left',
            route: [[-2, 126]],
            hit: { cx: 88.5, cy: 126, r: 32 },
            layer: 'front',
            shapes: [{ kind: 'outline', tag: 'path', attrs: { d: crossPath(77, 92.5, 23, 22) } }],
        },
        {
            id: 'select',
            name: 'Select',
            x: 164,
            y: 138,
            side: 'bottom',
            route: [
                [164, 178],
                [164, 218],
            ],
            hit: { cx: 150, cy: 138, r: 28 },
            layer: 'front',
            align: 'right',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M152 140.5L169.4 127.1A5.5 5.5 0 0 1 176.2 135.8L158.8 149.2A5.5 5.5 0 0 1 152 140.5Z',
                    },
                },
            ],
        },
        {
            id: 'start',
            name: 'Start',
            x: 206,
            y: 138,
            side: 'bottom',
            route: [
                [206, 178],
                [206, 218],
            ],
            hit: { cx: 206.5, cy: 142, r: 28 },
            layer: 'front',
            align: 'left',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M194 140.5L211.4 127.1A5.5 5.5 0 0 1 218.1 135.8L200.7 149.2A5.5 5.5 0 0 1 194 140.5Z',
                    },
                },
            ],
        },
        {
            id: 'X',
            name: 'X',
            x: 310,
            y: 98,
            side: 'right',
            route: [[402, 98]],
            hit: { cx: 310, cy: 90.5, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 310, cy: 98, r: 14.5 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 310, y: 103.6, 'font-size': 16, 'text-anchor': 'middle' },
                    text: 'X',
                },
            ],
        },
        {
            id: 'A',
            name: 'A',
            x: 347,
            y: 126,
            side: 'right',
            route: [[402, 126]],
            hit: { cx: 354, cy: 126, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 347, cy: 126, r: 14.5 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 347, y: 131.9, 'font-size': 16, 'text-anchor': 'middle' },
                    text: 'A',
                },
            ],
        },
        {
            id: 'B',
            name: 'B',
            x: 310,
            y: 154.5,
            side: 'right',
            route: [[402, 154.5]],
            hit: { cx: 310, cy: 161.5, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 310, cy: 154.5, r: 14.5 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 310, y: 160.1, 'font-size': 16, 'text-anchor': 'middle' },
                    text: 'B',
                },
            ],
        },
        {
            id: 'Y',
            name: 'Y',
            x: 273.5,
            y: 126,
            side: 'right',
            route: [
                [273.5, 152],
                [287.5, 182],
                [402, 182],
            ],
            hit: { cx: 266, cy: 126, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 273.5, cy: 126, r: 14.5 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 273.5, y: 131.9, 'font-size': 16, 'text-anchor': 'middle' },
                    text: 'Y',
                },
            ],
        },
    ],
};

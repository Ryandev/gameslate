import type { Pad } from './types.js';

/** Our own drawing of a gamecube pad (PADREF-11, PADREF-15). */
export const GAMECUBE_PAD: Pad = {
    id: 'gamecube',
    height: 318,
    viewBox: '0 -26 400 344',
    body: 'M200 62C188 62 176 62 164 62C144 60 132 50 104 46C54 40 12 76 10 128C9 160 22 182 28 208C34 236 34 262 44 284C56 304 84 299 88 274C91 256 98 250 116 250C140 252 162 246 174 226C180 216 190 214 200 214C210 214 220 216 226 226C238 246 260 252 284 250C302 250 309 256 312 274C316 299 344 304 356 284C366 262 366 236 372 208C378 182 391 160 390 128C388 76 346 40 296 46C268 50 256 60 236 62C224 62 212 62 200 62Z',
    decor: [],
    groups: [],
    buttons: [
        {
            id: 'L',
            name: 'L',
            x: 86,
            y: 14,
            side: 'top',
            route: [[86, -20]],
            hit: { x: 44, y: -24, w: 90, h: 66 },
            layer: 'behind',
            align: 'right',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: 'M46 74C46 30 60 14 94 14C120 14 130 26 134 54Z' },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 88, y: 38.4, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'L',
                },
            ],
        },
        {
            id: 'R',
            name: 'R',
            x: 334,
            y: 18,
            side: 'top',
            route: [[334, -20]],
            hit: { x: 304, y: -24, w: 66, h: 62 },
            layer: 'behind',
            align: 'left',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: 'M354 74C354 30 340 14 306 14C280 14 270 26 266 54Z' },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 330, y: 39.4, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'R',
                },
            ],
        },
        {
            id: 'Z',
            name: 'Z',
            x: 274,
            y: 24,
            side: 'top',
            route: [[274, -20]],
            hit: { x: 240, y: -24, w: 62, h: 62 },
            layer: 'behind',
            align: 'right',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M246 62C246 34 252 26 266 24L300 24C310 24 314 30 314 40L314 56Z',
                    },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 280, y: 43, 'font-size': 14, 'text-anchor': 'middle' },
                    text: 'Z',
                },
            ],
        },
        {
            id: 'stick',
            name: 'Control Stick',
            x: 84,
            y: 122,
            side: 'left',
            route: [[-2, 122]],
            hit: { cx: 84, cy: 122, r: 34 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M96.8 91L115 109.2L115 134.8L96.8 153L71.2 153L53 134.8L53 109.2L71.2 91Z',
                    },
                },
                { kind: 'inner', tag: 'circle', attrs: { cx: 84, cy: 122, r: 19 } },
            ],
        },
        {
            id: 'dpad',
            name: 'D-pad',
            x: 142,
            y: 206,
            side: 'left',
            route: [
                [112, 222],
                [-2, 222],
            ],
            hit: { cx: 142, cy: 206, r: 29 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: 'M134 183h16v15h15v16h-15v15h-16v-15h-15v-16h15Z' },
                },
            ],
        },
        {
            id: 'start',
            name: 'Start',
            x: 200,
            y: 116,
            side: 'left',
            route: [
                [170, 82],
                [-2, 82],
            ],
            hit: { cx: 200, cy: 116, r: 28 },
            layer: 'front',
            shapes: [{ kind: 'outline', tag: 'circle', attrs: { cx: 200, cy: 116, r: 10 } }],
        },
        {
            id: 'cstick',
            name: 'C-stick',
            x: 258,
            y: 208,
            side: 'right',
            route: [
                [288, 224],
                [402, 224],
            ],
            hit: { cx: 258, cy: 208, r: 28 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M268.4 183L283 197.6L283 218.4L268.4 233L247.6 233L233 218.4L233 197.6L247.6 183Z',
                    },
                },
                { kind: 'inner', tag: 'circle', attrs: { cx: 258, cy: 208, r: 13 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 258, y: 213, 'font-size': 14, 'text-anchor': 'middle' },
                    text: 'C',
                },
            ],
        },
        {
            id: 'Y',
            name: 'Y',
            x: 303,
            y: 73,
            side: 'right',
            route: [
                [326, 64],
                [402, 64],
            ],
            hit: { cx: 303, cy: 68, r: 28 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M289.7 90.4A42 42 0 0 1 322.2 85.2A12 12 0 0 0 328 62A66 66 0 0 0 277 70A12 12 0 0 0 289.7 90.4Z',
                    },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 303, y: 78.4, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'Y',
                },
            ],
        },
        {
            id: 'X',
            name: 'X',
            x: 364,
            y: 112,
            side: 'right',
            route: [[402, 112]],
            hit: { cx: 368, cy: 112, r: 28 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M345.1 100.1A42 42 0 0 1 353.6 131.8A12 12 0 0 0 377.4 135.2A66 66 0 0 0 364 85.4A12 12 0 0 0 345.1 100.1Z',
                    },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 364, y: 117.4, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'X',
                },
            ],
        },
        {
            id: 'A',
            name: 'A',
            x: 312,
            y: 126,
            side: 'right',
            route: [
                [338, 150],
                [402, 150],
            ],
            hit: { cx: 312, cy: 126, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 312, cy: 126, r: 27 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 312, y: 133.2, 'font-size': 20, 'text-anchor': 'middle' },
                    text: 'A',
                },
            ],
        },
        {
            id: 'B',
            name: 'B',
            x: 262,
            y: 152,
            side: 'right',
            route: [
                [284, 176],
                [402, 176],
            ],
            hit: { cx: 262, cy: 152, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 262, cy: 152, r: 15 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 262, y: 158.1, 'font-size': 17, 'text-anchor': 'middle' },
                    text: 'B',
                },
            ],
        },
    ],
};

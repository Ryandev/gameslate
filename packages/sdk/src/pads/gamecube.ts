import { crossPath } from './cross.js';
import type { Pad } from './types.js';

/** A gamecube pad (PADREF-11, PADREF-15). Traced from Evan-Amos's photo (public domain; THIRD_PARTY_NOTICES.md). */
export const GAMECUBE_PAD: Pad = {
    id: 'gamecube',
    height: 348,
    viewBox: '0 -26 400 374',
    body: 'M200 56C247.6 56 289.7 66.1 332.9 85.8C340.6 89.3 349 92.5 355.9 97.5C365.9 104.9 374 115.2 378.9 126.6C387.4 146.5 388.8 197 390.1 220.5C391.7 247.9 394.9 297.5 384.6 322.4C380.7 331.8 373.7 342.9 362.5 343.4C324.2 345.2 330.4 247 318.6 240.3C313.3 237.3 308.8 253.5 307.4 256.7C306 259.8 304.6 262.7 302.7 265.4C298.8 271.4 293.7 276.2 287.5 279.9C263.9 294.3 233.5 286.6 219.8 262.6C210.7 246.6 211 227.4 221.2 212C225.8 205 231.7 200.8 236.5 194.5C238.1 192.4 241 188.5 239.8 185.8C237.2 179.9 206.4 179.3 200 179.3C193.6 179.3 162.8 179.9 160.2 185.8C159 188.5 161.9 192.4 163.5 194.5C168.3 200.8 174.2 205 178.8 212C189 227.4 189.3 246.6 180.2 262.6C166.5 286.6 136.1 294.3 112.5 279.9C106.3 276.2 101.2 271.4 97.3 265.4C95.4 262.7 94 259.8 92.6 256.7C91.2 253.5 86.7 237.3 81.4 240.3C69.6 247 75.8 345.2 37.5 343.4C26.3 342.9 19.3 331.8 15.4 322.4C5.1 297.5 8.3 247.9 9.9 220.5C11.2 197 12.6 146.5 21.1 126.6C26 115.2 34.1 104.9 44.1 97.5C51 92.5 59.4 89.3 67.1 85.8C110.3 66.1 152.4 56 200 56Z',
    decor: [
        {
            kind: 'decor',
            tag: 'path',
            attrs: { d: 'M22 142C26 172 44 190 74 196C90 200 88 226 96 238' },
        },
        {
            kind: 'decor',
            tag: 'path',
            attrs: { d: 'M378 142C374 172 356 190 326 196C310 200 312 226 304 238' },
        },
    ],
    groups: [],
    buttons: [
        {
            id: 'L',
            name: 'L',
            x: 86,
            y: 32,
            side: 'top',
            route: [[86, -20]],
            hit: { x: 40, y: -24, w: 92, h: 84 },
            layer: 'behind',
            align: 'right',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: 'M50 100C53 56 68 30 90 30C108 30 117 42 121 84Z' },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 88, y: 61.4, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'L',
                },
            ],
        },
        {
            id: 'R',
            name: 'R',
            x: 334,
            y: 42,
            side: 'top',
            route: [[336, -20]],
            hit: { x: 308, y: -24, w: 62, h: 82 },
            layer: 'behind',
            align: 'left',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: { d: 'M350 100C347 56 332 30 310 30C292 30 283 42 279 84Z' },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 319, y: 47.7, 'font-size': 13, 'text-anchor': 'middle' },
                    text: 'R',
                },
            ],
        },
        {
            id: 'Z',
            name: 'Z',
            x: 276,
            y: 44,
            side: 'top',
            route: [[276, -20]],
            hit: { x: 246, y: -24, w: 60, h: 82 },
            layer: 'behind',
            align: 'right',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M254 74C254 48 258 42 270 42C298 43 330 54 346 70C352 77 354 90 352 106Z',
                    },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 273, y: 57.7, 'font-size': 13, 'text-anchor': 'middle' },
                    text: 'Z',
                },
            ],
        },
        {
            id: 'stick',
            name: 'Stick',
            x: 81.5,
            y: 152,
            side: 'left',
            route: [[-2, 152]],
            hit: { cx: 81.5, cy: 152, r: 34 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M94.4 120.8L112.5 138.9L112.5 164.6L94.4 182.8L68.7 182.8L50.5 164.6L50.5 138.9L68.7 120.8Z',
                    },
                },
                { kind: 'inner', tag: 'circle', attrs: { cx: 81.5, cy: 152, r: 19 } },
            ],
        },
        {
            id: 'dpad',
            name: 'D-pad',
            x: 136,
            y: 237,
            side: 'left',
            route: [
                [102, 271],
                [-2, 271],
            ],
            hit: { cx: 136, cy: 237, r: 30 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'path', attrs: { d: crossPath(127.5, 211, 17, 17.5) } },
            ],
        },
        {
            id: 'start',
            name: 'Start',
            x: 199,
            y: 154.5,
            side: 'left',
            route: [
                [166, 108],
                [-2, 108],
            ],
            hit: { cx: 199, cy: 154.5, r: 28 },
            layer: 'front',
            shapes: [{ kind: 'outline', tag: 'circle', attrs: { cx: 199, cy: 154.5, r: 9 } }],
        },
        {
            id: 'cstick',
            name: 'Second stick',
            x: 262,
            y: 237,
            side: 'right',
            route: [
                [298, 265],
                [402, 265],
            ],
            hit: { cx: 262, cy: 239, r: 28 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M274.5 206.6L292.3 224.5L292.3 249.8L274.5 267.6L249.2 267.6L231.3 249.8L231.3 224.5L249.2 206.6Z',
                    },
                },
                { kind: 'inner', tag: 'circle', attrs: { cx: 262, cy: 237, r: 17 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 262, y: 242.2, 'font-size': 14, 'text-anchor': 'middle' },
                    text: 'C',
                },
            ],
        },
        {
            id: 'Y',
            name: 'Y',
            x: 304.5,
            y: 112,
            side: 'right',
            route: [
                [330.5, 88],
                [402, 88],
            ],
            hit: { cx: 299.5, cy: 101, r: 28 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M289.9 106.2C297.4 101.9 305.7 99.5 314.3 99.2C329 98.6 329.8 120.6 315.2 121.2C310.1 121.4 305.2 122.8 300.8 125.3C288.1 132.6 277.2 113.4 289.9 106.2Z',
                    },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 304.5, y: 117.2, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'Y',
                },
            ],
        },
        {
            id: 'X',
            name: 'X',
            x: 357.5,
            y: 143.5,
            side: 'right',
            route: [[402, 143.5]],
            hit: { cx: 369.5, cy: 144.5, r: 28 },
            layer: 'front',
            shapes: [
                {
                    kind: 'outline',
                    tag: 'path',
                    attrs: {
                        d: 'M364.1 129C367.9 136.7 369.8 145.2 369.6 153.7C369.3 168.4 347.3 167.9 347.6 153.3C347.7 148.2 346.6 143.3 344.4 138.8C337.9 125.6 357.6 115.9 364.1 129Z',
                    },
                },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 357.5, y: 148.8, 'font-size': 15, 'text-anchor': 'middle' },
                    text: 'X',
                },
            ],
        },
        {
            id: 'A',
            name: 'A',
            x: 316.5,
            y: 152.5,
            side: 'right',
            route: [
                [342.5, 186.5],
                [402, 186.5],
            ],
            hit: { cx: 313.5, cy: 156.5, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 316.5, cy: 152.5, r: 23 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 316.5, y: 159.8, 'font-size': 20, 'text-anchor': 'middle' },
                    text: 'A',
                },
            ],
        },
        {
            id: 'B',
            name: 'B',
            x: 272.5,
            y: 174,
            side: 'right',
            route: [
                [292.5, 208],
                [402, 208],
            ],
            hit: { cx: 263.5, cy: 181, r: 28 },
            layer: 'front',
            shapes: [
                { kind: 'outline', tag: 'circle', attrs: { cx: 272.5, cy: 174, r: 15 } },
                {
                    kind: 'letter',
                    tag: 'text',
                    attrs: { x: 272.5, y: 180.4, 'font-size': 17, 'text-anchor': 'middle' },
                    text: 'B',
                },
            ],
        },
    ],
};

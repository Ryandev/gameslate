/*
 * doom-wasm has no touch controls: these buttons press the keys Chocolate Doom is bound to by
 * default, as keyboard events on the engine's frame. Not measured on a real iPad (DEMO-14).
 */

export interface TouchKey {
    id: string;
    label: string;
    key: string;
    code: string;
    keyCode: number;
}

export const TOUCH_KEYS: readonly TouchKey[] = [
    { id: 'forward', label: '▲', key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
    { id: 'back', label: '▼', key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
    { id: 'left', label: '◀', key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
    { id: 'right', label: '▶', key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    { id: 'fire', label: 'Fire', key: 'Control', code: 'ControlLeft', keyCode: 17 },
    { id: 'use', label: 'Use', key: ' ', code: 'Space', keyCode: 32 },
    { id: 'run', label: 'Run', key: 'Shift', code: 'ShiftLeft', keyCode: 16 },
    { id: 'menu', label: 'Menu', key: 'Escape', code: 'Escape', keyCode: 27 },
];

/** The event a press or release of `k` sends the engine (SDL reads `code` and the legacy `keyCode`). */
export function keyEvent(k: TouchKey, type: 'keydown' | 'keyup'): KeyboardEvent {
    const event = new KeyboardEvent(type, {
        key: k.key,
        code: k.code,
        bubbles: true,
        cancelable: true,
    });
    /* the legacy field SDL's Emscripten port still reads is not settable by the constructor */
    Object.defineProperty(event, 'keyCode', { value: k.keyCode });
    Object.defineProperty(event, 'which', { value: k.keyCode });
    return event;
}

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { focusFirstControlWhenReady } from './firstControl.js';

/* STEAMENTRY-18, 19 (#1088): what the wait for a page's first control leaves alone. */

let stop: () => void = () => undefined;
const frame = () => new Promise(done => setTimeout(done, 5));

function page(html: string): HTMLElement {
    const el = document.createElement('div');
    el.innerHTML = html;
    document.body.append(el);
    return el;
}
beforeEach(() => {
    stop = () => undefined;
});
afterEach(() => {
    stop();
    document.body.replaceChildren();
});

describe('STEAMENTRY-19: the first control takes the focus, and a press of the player ends the wait', () => {
    it("a controller's A is a bare click: after one, a control that arrives does not take the focus", async () => {
        const el = page(
            '<div class="settings-card-body"><button id="read" role="switch">Read</button></div>',
        );
        stop = focusFirstControlWhenReady(el);
        expect(document.activeElement?.id).toBe('read');
        window.dispatchEvent(new Event('click'));
        el.querySelector('.settings-card-body')?.insertAdjacentHTML(
            'afterbegin',
            '<button id="early">Early</button>',
        );
        await frame();
        expect(document.activeElement?.id).toBe('read');
    });

    it('the control placed, still in the page but disabled while it saves, is not left for another', async () => {
        const el = page(
            '<div class="settings-card-body"><button id="read" role="switch">Read</button>' +
                '<button id="live" role="switch">Live</button></div>',
        );
        stop = focusFirstControlWhenReady(el);
        const read = el.querySelector<HTMLButtonElement>('#read');
        read?.setAttribute('disabled', '');
        /* a browser drops the focus from a button that has just been disabled; jsdom does not */
        read?.blur();
        await frame();
        expect(document.activeElement?.id).not.toBe('live');
    });
});

describe('STEAMENTRY-19: the list keeps the first item it was given', () => {
    it('a row that arrives within the wait (what the PC is busy with) does not take the focus', async () => {
        const el = page('<a href="#" id="one">One</a><a href="#" id="two">Two</a>');
        stop = focusFirstControlWhenReady(el);
        expect(document.activeElement?.id).toBe('one');
        el.insertAdjacentHTML('afterbegin', '<a href="#" id="busy">Busy</a>');
        await frame();
        expect(document.activeElement?.id).toBe('one');
    });
});

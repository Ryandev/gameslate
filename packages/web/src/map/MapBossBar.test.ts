/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/* MAP-374: the health bar of a live boss is drawn once, in its name, at the opening zoom. */

describe('MAP-302, MAP-374: the health bar is drawn once at the opening zoom', () => {
    const css = readFileSync('packages/web/src/styles.css', 'utf8');
    const block = (start: string) => {
        const i = css.indexOf(start);
        return css.slice(i, css.indexOf('}', i) + 1);
    };
    const barRule = block(
        ".map-landmark[data-label-side='hidden']:not(:hover):not(.is-spotlight) + .enemy-bar-layer",
    );

    it('shows the bar under an ordinary enemy and not under a live boss, whose name carries it', () => {
        const style = document.createElement('style');
        style.textContent = `.enemy-bar-layer { display: none; } ${barRule}`;
        document.head.append(style);
        try {
            const stage = document.createElement('div');
            stage.className = 'map-stage';
            const enemy = (cls: string) => {
                const pin = document.createElement('button');
                pin.className = `map-landmark kind-enemy ${cls}`;
                const bar = document.createElement('span');
                bar.className = 'enemy-bar-layer';
                stage.append(pin, bar);
                return bar;
            };
            const plain = enemy('');
            const boss = enemy('is-live-boss');
            document.body.append(stage);
            expect(getComputedStyle(plain).display).toBe('block');
            expect(getComputedStyle(boss).display).toBe('none');
            stage.remove();
        } finally {
            style.remove();
        }
    });
});

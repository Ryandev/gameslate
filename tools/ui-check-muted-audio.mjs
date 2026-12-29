/*
 * Run in the page before it (`ctx.addInitScript(installMutedAudio, label)`), by EVERY check that opens the
 * Steam entry (`?steam`): its switches make a sound there (STEAMENTRY-22), and a check must never make one on
 * the machine that runs it. It replaces AudioContext with one that makes none, and records each note asked
 * for with what the switch whose words contain `label` showed at that instant (no switch when `label` is '').
 */
export function installMutedAudio(label) {
    window.__notes = [];
    const shown = () =>
        [...document.querySelectorAll('[role="switch"]')]
            .find(s => label !== '' && (s.textContent ?? '').includes(label))
            ?.getAttribute('aria-checked') ?? null;
    class Muted {
        constructor() {
            this.currentTime = 0;
            this.state = 'running';
            this.destination = {};
        }
        resume() {
            return Promise.resolve();
        }
        createOscillator() {
            return {
                frequency: { value: 0 },
                type: 'sine',
                connect() {},
                stop() {},
                start() {
                    window.__notes.push({ hz: this.frequency.value, shown: shown() });
                },
            };
        }
        createGain() {
            return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} };
        }
    }
    window.AudioContext = Muted;
    window.webkitAudioContext = Muted;
}

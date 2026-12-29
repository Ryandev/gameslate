/*
 * "Play it now" (docs/specs/site.md, SITE-25): the opening's television and tablet come up over the page,
 * and the demo, in a frame laid over them, puts the real game and the real app on their screens
 * (`demo/?stage`, packages/web/src/demo/stage.ts). Nothing of the demo is fetched before the press, and
 * leaving takes the frame away.
 */
(() => {
    const stage = document.querySelector('.stage');
    const zoom = document.querySelector('.zoom');
    const hold = document.querySelector('.hold');
    const tv = stage.querySelector('.tv');
    const tablet = stage.querySelector('.tab');
    const video = stage.querySelector('video');
    const controls = zoom.querySelector('.pctl');
    const press = document.querySelector('[data-play]');
    const parts = [stage.querySelector('.left'), tablet];
    const over = Object.fromEntries(
        ['game', 'app'].map(k => [k, stage.querySelector(`[data-ov="${k}"]`)]),
    );
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const ZOOM_MS = 1100;
    const MB = 1_000_000;
    const { name } = hold.dataset;
    let frame = null;
    let moving = false;

    const say = (ov, words, percent) => {
        ov.querySelector('p').textContent = words;
        ov.querySelector('i').style.setProperty('--p', `${Math.min(100, percent)}%`);
    };
    const GAME = {
        getting: 'Getting the game',
        starting: 'Starting the game',
        running: '',
        failed: 'The game didn’t start. Exit, then try again.',
    };
    const APP = {
        opening: `Opening ${name}`,
        waiting: 'Waiting for the game',
        drawing: 'Drawing your map',
        ready: '',
        stopped: 'The map stopped following. Exit, then try again.',
        failed: 'The map couldn’t be shown. Exit, then try again.',
    };
    const loading = ({ loaded, total, game, app }) => {
        const got = total > 0 ? loaded / total : 0;
        const size = `, ${Math.floor(loaded / MB)} of ${Math.floor(total / MB)} MB`;
        say(over.game, GAME[game] + (game === 'getting' ? size : ''), got * 100);
        say(over.app, APP[app], app === 'drawing' ? 95 : got * 80);
        over.game.classList.toggle('done', game === 'running');
        over.app.classList.toggle('done', app === 'ready');
        over.game.classList.toggle('failed', game === 'failed');
        over.app.classList.toggle('failed', app === 'failed' || app === 'stopped');
    };
    const using = what => {
        tv.classList.toggle('live', what === 'game');
        tablet.classList.toggle('live', what === 'app');
        if (what) controls.dataset.on = what;
    };

    /* where the two screens are, in the frame's own pixels: the app takes the whole of the tablet */
    const layout = () => {
        if (!frame || moving) return;
        const from = frame.getBoundingClientRect();
        const box = (e, inset) => {
            const r = e.getBoundingClientRect();
            return {
                left: r.left - from.left + inset,
                top: r.top - from.top + inset,
                width: r.width - 2 * inset,
                height: r.height - 2 * inset,
            };
        };
        frame.contentWindow.postMessage(
            {
                type: 'gameslate-stage:layout',
                game: box(tv.querySelector('.scrn'), 0),
                app: box(tablet, Number.parseFloat(getComputedStyle(tablet).paddingLeft) + 1),
            },
            location.origin,
        );
    };
    addEventListener('message', e => {
        if (!frame || e.origin !== location.origin || e.source !== frame.contentWindow) return;
        const { type } = e.data ?? {};
        if (type === 'gameslate-stage:here') {
            frame.classList.add('here');
            layout();
        }
        if (type === 'gameslate-stage:loading') loading(e.data);
        else if (type === 'gameslate-stage:using') using(e.data.what);
    });
    new ResizeObserver(layout).observe(stage);

    const places = () => parts.map(p => p.getBoundingClientRect());
    const between = (a, b) =>
        `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})`;
    const move = async (frames, share) => {
        moving = true;
        const running = parts.map((p, i) => {
            p.style.transformOrigin = '0 0';
            return p.animate(frames(i), {
                duration: still.matches ? 0 : ZOOM_MS * share,
                easing: 'cubic-bezier(.45, 0, .15, 1)',
                fill: 'forwards',
            });
        });
        await Promise.all(running.map(r => r.finished));
        return () => {
            running.forEach(r => r.cancel());
            moving = false;
        };
    };

    const start = async () => {
        if (moving || frame) return;
        video.pause();
        scrollTo({ top: 0, behavior: 'instant' });
        const small = places();
        hold.style.height = `${hold.offsetHeight}px`;
        zoom.style.setProperty('--ms', still.matches ? '0ms' : `${ZOOM_MS}ms`);
        zoom.classList.add('on');
        loading({ loaded: 0, total: 0, game: 'starting', app: 'opening' });
        say(over.game, GAME.getting, 0);
        const large = places();
        frame = document.createElement('iframe');
        frame.title = 'Freedoom, and the app beside it';
        frame.allow = 'autoplay';
        frame.src = 'demo/?stage';
        stage.append(frame);
        using('game');
        requestAnimationFrame(() => zoom.style.setProperty('--b', '1'));
        const settle = await move(
            i => [{ transform: between(small[i], large[i]) }, { transform: 'none' }],
            1,
        );
        settle();
        layout();
        frame.focus();
    };
    const stop = async () => {
        if (moving || !frame) return;
        frame.remove();
        frame = null;
        const large = places();
        zoom.classList.remove('on');
        const small = places();
        zoom.classList.add('on');
        Object.values(over).forEach(o => o.classList.add('done'));
        using(null);
        zoom.style.setProperty('--b', '0');
        const settle = await move(
            i => [{ transform: 'none' }, { transform: between(small[i], large[i]) }],
            0.75,
        );
        zoom.classList.remove('on');
        settle();
        hold.style.height = '';
        /* Recovered: a browser that won't start the film leaves its still picture */
        if (!still.matches) video.play().catch(() => {});
        press.focus({ preventScroll: true });
    };
    press.hidden = false;
    press.addEventListener('click', start);
    controls.querySelector('[data-exit]').addEventListener('click', stop);
})();

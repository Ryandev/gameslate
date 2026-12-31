/*
 * The front page's own behaviour (docs/specs/site.md, SITE-18, 22, 24). Everything it touches is on the page
 * already and works without it: this adds the moving picture, a section a turn, the tabs' dots, a
 * window for a game in place of its page, and the help's three tabs.
 */
const all = (selector, from = document) => [...from.querySelectorAll(selector)];
const one = (selector, from = document) => from.querySelector(selector);
const still = matchMedia('(prefers-reduced-motion: reduce)');
const smooth = () => (still.matches ? 'auto' : 'smooth');
const button = (className, label, onPress) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onPress);
    return b;
};
const current = (list, at) =>
    list.forEach((e, i) =>
        i === at ? e.setAttribute('aria-current', 'true') : e.removeAttribute('aria-current'),
    );

/* The film: its left part is the television's, and its map is copied to the tablet a frame at a
 * time. It plays only while seen, never for someone who asked for less motion, and a press stops
 * and starts it. */
function film() {
    const stage = one('.stage');
    const video = one('video', stage);
    const canvas = one('canvas', stage);
    const pen = canvas.getContext('2d');
    const { width, height } = canvas;
    let held = still.matches;
    /* Recovered: a browser that won't start a film by itself leaves its still picture */
    const play = () => void video.play().catch(() => {});
    const copy = () => {
        if (video.paused) return;
        pen.drawImage(video, 768, 0, width, height, 0, 0, width, height);
        requestAnimationFrame(copy);
    };
    video.addEventListener('playing', copy);
    stage.addEventListener('click', () => {
        if (one('.zoom.on')) return;
        held = !video.paused;
        if (held) video.pause();
        else play();
    });
    new IntersectionObserver(
        seen => {
            if (seen.at(-1).intersectionRatio < 0.35) video.pause();
            else if (!held) play();
        },
        { threshold: [0, 0.35, 0.6] },
    ).observe(stage);
}

/* A section a turn: the two arrows, and one turn of the wheel, where a section fills the screen. */
function sections() {
    const list = all('.screen');
    const up = one('.ud.up');
    const down = one('.ud.dn');
    const topOf = e => e.getBoundingClientRect().top;
    const go = e => e?.scrollIntoView({ behavior: smooth() });
    const before = () => list.findLast(e => topOf(e) < -8);
    const after = () => list.find(e => topOf(e) > 8);
    const ends = () => {
        up.hidden = !before();
        down.hidden =
            !after() || scrollY + innerHeight >= document.documentElement.scrollHeight - 8;
    };
    up.addEventListener('click', () => go(before()));
    down.addEventListener('click', () => go(after()));
    addEventListener('scroll', ends, { passive: true });
    addEventListener('resize', ends);
    ends();

    const fills = matchMedia(
        '(min-width: 1100px) and (min-height: 740px) and (prefers-reduced-motion: no-preference)',
    );
    /* a list under the pointer that can still scroll that way takes the wheel itself */
    const scrolls = (from, dy) => {
        for (let e = from; e && e !== document.body; e = e.parentElement) {
            const own = /auto|scroll/.test(getComputedStyle(e).overflowY);
            const more =
                dy > 0 ? e.scrollHeight - e.clientHeight - e.scrollTop > 1 : e.scrollTop > 0;
            if (own && more) return true;
        }
        return false;
    };
    let quietAt = 0;
    let lastAt = 0;
    addEventListener(
        'wheel',
        e => {
            const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
            if (e.ctrlKey || sideways || !fills.matches || one('dialog[open]')) return;
            if (one('.zoom.on')) return e.preventDefault();
            if (scrolls(e.target, e.deltaY)) return;
            e.preventDefault();
            /* a trackpad goes on sending after the fingers lift: that is still the same turn */
            const now = performance.now();
            const sameTurn = now - lastAt < 120;
            lastAt = now;
            if (now < quietAt || (sameTurn && now < quietAt + 500) || Math.abs(e.deltaY) < 4)
                return;
            const next = list[Math.round(scrollY / innerHeight) + Math.sign(e.deltaY)];
            if (!next) return;
            quietAt = now + 700;
            go(next);
        },
        { passive: false },
    );
}

/* On a phone each tab is as tall as itself: between two, as far between their heights as the swipe is. */
function ownHeight(track) {
    const phone = matchMedia('(max-width: 760px)');
    const pages = [...track.children];
    const fit = () => {
        if (!phone.matches) {
            track.style.height = '';
            return;
        }
        const x = Math.min(Math.max(track.scrollLeft / track.clientWidth, 0), pages.length - 1);
        const [from, to] = [Math.floor(x), Math.ceil(x)].map(n => pages[n].offsetHeight);
        track.style.height = `${from + (to - from) * (x % 1)}px`;
    };
    track.addEventListener('scroll', fit, { passive: true });
    phone.addEventListener('change', fit);
    const sizes = new ResizeObserver(fit);
    pages.forEach(p => sizes.observe(p));
}

/* The pictures of a section are fetched a screen and a half before it is reached, those off to the
 * side too: left to the browser, each comes only once it is swiped to. */
function pictures() {
    const near = new IntersectionObserver(
        seen => {
            for (const { isIntersecting, target } of seen) {
                if (!isIntersecting) continue;
                near.unobserve(target);
                for (const i of all('img', target)) i.loading = 'eager';
            }
        },
        { rootMargin: '150% 0px' },
    );
    all('.track, .pic').forEach(e => near.observe(e));
}

/* The app's tabs: the bar and a row of dots move the pages, and follow a swipe. */
function tabs() {
    const track = one('.track');
    const bar = one('.tabbar');
    const links = all('a', bar);
    const at = () => Math.round(track.scrollLeft / track.clientWidth);
    const show = n => track.scrollTo({ left: n * track.clientWidth, behavior: smooth() });
    const dots = document.createElement('div');
    dots.className = 'dots';
    dots.append(...links.map((a, n) => button('', a.textContent, () => show(n))));
    track.after(dots);
    links.forEach((a, n) =>
        a.addEventListener('click', e => {
            e.preventDefault();
            show(n);
        }),
    );
    const mark = () => {
        current(links, at());
        current([...dots.children], at());
    };
    track.addEventListener('scroll', mark, { passive: true });
    track.addEventListener('scrollend', () => {
        const link = links[at()];
        bar.scrollLeft =
            link.offsetLeft - bar.offsetLeft - (bar.clientWidth - link.offsetWidth) / 2;
    });
    mark();
    ownHeight(track);
}

/* The number of games counts up the first time it is seen. Until any of it is in view it stays the
 * number itself: a still picture of the page, or a script that stops, never says 0 games. */
function count() {
    const number = one('#count');
    const total = Number(number.textContent);
    if (still.matches) return;
    const ms = 1800;
    const run = () => {
        const from = performance.now();
        const step = now => {
            const part = Math.min(Math.max(now - from, 0) / ms, 1);
            number.textContent = String(Math.round(total * (1 - (1 - part) ** 4)));
            if (part < 1) requestAnimationFrame(step);
        };
        step(from);
    };
    new IntersectionObserver(
        (seen, watch) => {
            const { isIntersecting, intersectionRatio } = seen.at(-1);
            if (!isIntersecting) return;
            if (intersectionRatio < 1) {
                number.textContent = '0';
                return;
            }
            watch.disconnect();
            run();
        },
        { threshold: [0, 1] },
    ).observe(number);
}

/* The group of features named comes first, the others sliding down to make room. */
function toFront(groups, name) {
    const was = groups.map(g => g.getBoundingClientRect().top);
    const any = groups.some(g => g.dataset.name === name);
    groups.forEach((g, i) => {
        const on = g.dataset.name === name;
        g.classList.toggle('on', on);
        g.classList.toggle('off', any && !on);
        g.style.order = on ? '-1' : String(i);
    });
    if (still.matches) return;
    groups.forEach((g, i) => {
        const by = was[i] - g.getBoundingClientRect().top;
        if (by)
            g.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], {
                duration: 450,
                easing: 'cubic-bezier(.2,.7,.2,1)',
            });
    });
}

/* The visitor's own hand on a window of pictures: the arrow keys, a group's name, a touch, and
 * reading on by the keyboard. `step` and `pick` turn to a page, `stop` ends the turning by itself. */
function byHand(article, names, { step, pick, stop }) {
    one('.gal', article).addEventListener('pointerdown', e => {
        if (e.pointerType !== 'mouse') stop();
    });
    article.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        step(e.key === 'ArrowRight' ? 1 : -1);
    });
    article.addEventListener('focusin', e => {
        if (e.target.matches(':focus-visible') && !e.target.matches('h1')) stop();
    });
    /* a group's name shows its picture, where there is one */
    article.addEventListener('click', e => {
        const group = e.target.closest('.grp > summary')?.parentElement;
        const n = group ? names.indexOf(group.dataset.name) : -1;
        if (n < 0) return;
        e.preventDefault();
        pick(n);
    });
}

/* A game's pictures: the arrows, the dots and the arrow keys turn them, and they turn by themselves
 * every six seconds until the visitor takes over. The features' group that the picture shows
 * comes to the front. Returns how to stop it. */
function gallery(dialog, article) {
    const track = one('.gt', article);
    if (!track) return () => {};
    const names = all('.pg', track).map(p => p.dataset.name);
    const groups = all('.grp', article);
    const box = one('.gal', article);
    let [at, goal, turning, waiting] = [0, -1, 0, false];

    const word = document.createElement('p');
    word.className = 'gc';
    all('figcaption', track).forEach(c => c.remove());
    const mark = () => {
        word.textContent = names[at] || '\u00a0';
        current([...dots.children], at);
        toFront(groups, names[at]);
    };
    const show = n => {
        at = goal = (n + names.length) % names.length;
        track.scrollTo({ left: at * track.clientWidth, behavior: smooth() });
        mark();
    };
    const stop = () => {
        clearInterval(turning);
        turning = 0;
        word.setAttribute('aria-live', 'polite');
    };
    const pick = n => {
        stop();
        show(n);
    };
    const dots = document.createElement('div');
    dots.className = 'dots gd';
    dots.append(...names.map((n, i) => button('', n || 'The game', () => pick(i))));
    if (names.length > 1) {
        box.append(
            button('ar', 'Previous picture', () => pick(at - 1)),
            button('ar nx', 'Next picture', () => pick(at + 1)),
        );
        one('.ar', box).textContent = '‹';
        one('.ar.nx', box).textContent = '›';
        box.after(word, dots);
    } else box.after(word);

    track.addEventListener('scrollend', () => {
        const n = Math.round(track.scrollLeft / track.clientWidth);
        if (goal >= 0) {
            if (n === goal) goal = -1;
            return;
        }
        if (n === at) return;
        at = n;
        mark();
    });
    /* a swipe settles where it settles */
    const loose = () => {
        goal = -1;
    };
    track.addEventListener('pointerdown', loose);
    track.addEventListener('wheel', loose, { passive: true });
    box.addEventListener('pointerenter', e => {
        if (e.pointerType === 'mouse') waiting = true;
    });
    box.addEventListener('pointerleave', () => {
        waiting = false;
    });
    byHand(article, names, { step: by => pick(at + by), pick, stop });
    /* someone reading the list is not moved on */
    const reading = () => {
        if (dialog.scrollTop > 40) stop();
    };
    dialog.addEventListener('scroll', reading, { passive: true });
    mark();
    if (!still.matches && names.length > 1)
        turning = setInterval(() => {
            if (!waiting && !document.hidden) show(at + 1);
        }, 6000);
    word.setAttribute('aria-live', turning ? 'off' : 'polite');
    return () => {
        stop();
        dialog.removeEventListener('scroll', reading);
    };
}

/* A game's window: the article of its own page, its addresses made whole for this one. */
function games() {
    const dialog = one('dialog');
    const into = one('.into', dialog);
    let stop = () => {};
    let asked = 0;

    const articleOf = async href => {
        const got = await fetch(href);
        if (!got.ok) throw new Error(`${href}: ${got.status}`);
        const page = new DOMParser().parseFromString(await got.text(), 'text/html');
        const article = document.importNode(one('article.game', page), true);
        for (const name of ['href', 'src'])
            for (const e of all(`[${name}]`, article))
                e.setAttribute(name, new URL(e.getAttribute(name), got.url).href);
        return article;
    };
    const open = async (href, isInHistory) => {
        const mine = ++asked;
        const article = await articleOf(href);
        if (mine !== asked || dialog.open) return;
        into.replaceChildren(article);
        /* a phone's Back closes the window: it is a step of its own in the history */
        if (!isInHistory) history.pushState({ game: href }, '');
        dialog.showModal();
        dialog.scrollTop = 0;
        stop = gallery(dialog, article);
    };
    /* Recovered: with no window to show, the game's own page opens */
    const show = (href, isInHistory) => open(href, isInHistory).catch(() => location.assign(href));
    all('.sys a[data-game]').forEach(a =>
        a.addEventListener('click', e => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            show(a.href);
        }),
    );
    one('.x button', dialog).addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', e => {
        if (e.target !== dialog) return;
        const { left, right, top, bottom } = dialog.getBoundingClientRect();
        const { clientX: x, clientY: y } = e;
        if (x < left || x > right || y < top || y > bottom) dialog.close();
    });
    /* a link to a place on this page is a way out of the window */
    into.addEventListener('click', e => {
        if (e.target.closest('a')?.hash && !e.target.closest('a').target) dialog.close();
    });
    addEventListener('popstate', e => {
        asked++;
        /* Forward, onto a window's step, opens it again */
        if (e.state?.game) show(e.state.game, true);
        else dialog.close();
    });
    dialog.addEventListener('close', () => {
        stop();
        into.replaceChildren();
        if (history.state?.game) history.back();
    });
}

/* The help's three tabs, opened by their own links too (#fix, #know, #works). */
function help() {
    const list = one('.htabs');
    const buttons = all('button', list);
    const panelOf = b => document.getElementById(b.getAttribute('aria-controls'));
    const pick = (b, focus) => {
        for (const x of buttons) {
            const on = x === b;
            x.setAttribute('aria-selected', String(on));
            x.tabIndex = on ? 0 : -1;
            panelOf(x).classList.toggle('off', !on);
        }
        if (focus) b.focus();
    };
    list.hidden = false;
    list.setAttribute('role', 'tablist');
    one('.panels').classList.add('one');
    buttons.forEach((b, n) => {
        b.setAttribute('role', 'tab');
        panelOf(b).setAttribute('role', 'tabpanel');
        panelOf(b).setAttribute('aria-labelledby', b.id);
        b.addEventListener('click', () => pick(b));
        b.addEventListener('keydown', e => {
            const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!by) return;
            e.preventDefault();
            pick(buttons.at((n + by) % buttons.length), true);
        });
    });
    const fromLink = () => {
        const id = location.hash.slice(1);
        const b = buttons.find(x => x.getAttribute('aria-controls') === id);
        if (b) pick(b);
        if (b || id === 'help') one('.screen.last').scrollIntoView();
    };
    pick(buttons[0]);
    fromLink();
    addEventListener('hashchange', fromLink);
}

film();
sections();
pictures();
tabs();
count();
games();
help();

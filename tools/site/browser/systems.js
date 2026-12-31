/*
 * The front page's list, all of it or the games one system reads (docs/specs/site.md, SITE-49). The
 * buttons come hidden, as they do nothing without this script. Consoles with no such game go, the others
 * open, and "All" puts each back as it was.
 */
(() => {
    const all = (selector, from = document) => [...from.querySelectorAll(selector)];
    const one = (selector, from = document) => from.querySelector(selector);
    const bar = one('.pick');
    const buttons = all('button', bar);
    const consoles = all('.sys details').map(d => ({
        d,
        number: one('.num', d),
        total: one('.num', d).textContent,
        games: all('li', d),
        open: d.open,
    }));
    let shown = '';
    const show = system => {
        if (system === shown) return;
        for (const b of buttons)
            b.setAttribute('aria-pressed', String(b.dataset.system === system));
        one('.sys').scrollTop = 0;
        for (const c of consoles) {
            if (shown === '') c.open = c.d.open;
            for (const li of c.games)
                li.hidden = system !== '' && !li.dataset.on.split(' ').includes(system);
            const left = c.games.filter(li => !li.hidden).length;
            c.d.hidden = left === 0;
            c.d.open = system !== '' || c.open;
            c.number.textContent = system === '' ? c.total : String(left);
        }
        shown = system;
    };
    for (const b of buttons) b.addEventListener('click', () => show(b.dataset.system));
    bar.hidden = false;
})();

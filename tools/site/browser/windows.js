/*
 * The front page's list, all of it or the games Windows reads (docs/specs/site.md, SITE-49): the number
 * beside the total becomes the button for them. The systems with none go, the others open, and "All
 * games" puts each back as it was.
 */
(() => {
    const all = (selector, from = document) => [...from.querySelectorAll(selector)];
    const one = (selector, from = document) => from.querySelector(selector);
    const bar = one('.pick');
    const systems = all('.sys details').map(d => ({
        d,
        number: one('.num', d),
        total: one('.num', d).textContent,
        rest: all('li:not(.win)', d),
        few: all('li.win', d).length,
        open: d.open,
    }));
    const show = few => {
        if (few === (buttons[1].getAttribute('aria-pressed') === 'true')) return;
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(few === (i === 1))));
        one('.sys').scrollTop = 0;
        for (const s of systems) {
            if (few) s.open = s.d.open;
            s.d.hidden = few && s.few === 0;
            s.d.open = few || s.open;
            s.number.textContent = few ? String(s.few) : s.total;
            for (const li of s.rest) li.hidden = few;
        }
    };
    const buttons = ['All games', one('span', bar).textContent].map((text, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.addEventListener('click', () => show(i === 1));
        b.setAttribute('aria-pressed', String(i === 0));
        return b;
    });
    bar.replaceChildren(...buttons);
})();

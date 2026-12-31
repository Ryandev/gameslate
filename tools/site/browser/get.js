/*
 * "Get Mabel" (docs/specs/site.md, SITE-51): the button of the first step, and the icons at the top and the
 * foot, show the popup in the games' window, whose closing, by any way, is site.js's. Without this file the
 * button goes to the latest release and the icons to the button.
 */
(() => {
    const dialog = document.querySelector('dialog');
    const into = dialog.querySelector('.into');
    const open = () => {
        if (dialog.open) return;
        into.replaceChildren(
            document.importNode(document.querySelector('#get-popup').content, true),
        );
        /* a step of its own in the history, which a phone's Back closes, as a game's */
        history.pushState({ game: true }, '');
        dialog.showModal();
        dialog.scrollTop = 0;
    };
    for (const a of document.querySelectorAll('#get, a[href="#get"]')) {
        a.setAttribute('aria-haspopup', 'dialog');
        a.addEventListener('click', e => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            open();
        });
    }
    into.addEventListener('click', async e => {
        const copy = e.target.closest('.line button');
        if (!copy) return;
        const line = copy.parentElement.querySelector('code');
        try {
            await navigator.clipboard.writeText(line.textContent);
            copy.textContent = 'Copied';
        } catch {
            /* Recovered: a browser that won't copy leaves the line marked, to be copied by hand */
            document.getSelection().selectAllChildren(line);
            copy.textContent = 'Selected';
        }
    });
    /* from another page of the site */
    const arrived = () => {
        if (location.hash === '#get') open();
    };
    arrived();
    addEventListener('hashchange', arrived);
})();

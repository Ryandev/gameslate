/*
 * A link to one question (`#<id>`) opens its answer (docs/specs/site.md, SITE-34), for a browser that
 * doesn't open a closed <details> by itself. The page works without this file.
 */
const openLinked = () => {
    const answer = document.getElementById(location.hash.slice(1));
    const closed = answer?.closest('details:not([open])');
    if (!closed) return;
    closed.open = true;
    answer.scrollIntoView();
};
openLinked();
addEventListener('hashchange', openLinked);

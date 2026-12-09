/* jsdom does no layout, so it has no scrollIntoView; a component that brings itself into view
 * would throw in every test that renders it. A test about the scroll replaces this with its own. */
if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView !== 'function') {
    Element.prototype.scrollIntoView = () => undefined;
}

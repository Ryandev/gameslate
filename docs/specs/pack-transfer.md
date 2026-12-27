# The pack data on the wire, and what the page keeps of it (#744, items 1 and 2)

A game's pack data (`GET /api/packs/<gameId>`) is a few hundred kilobytes of JSON that the page
checks against its schema before it draws anything. Phones fetch it often (each load, each wake,
each `assets:updated`), so it travels compressed, and the page keeps what it parsed while the pack
has not changed.

## Criteria

- **PACKXFER-01** The pack data is sent gzipped under the same rule as the daemon's static files
  (`acceptsGzip` of `static-files.ts`, one rule): when the request's `Accept-Encoding` allows gzip
  (`gzip` or `*`, and not `q=0`) and the body is at least the size static files compress from; the
  answer says `Content-Encoding: gzip`, unzips to exactly the plain body, and a client that does
  not accept gzip (none, `identity`, `gzip;q=0`) gets the plain body with no `Content-Encoding`.
- **PACKXFER-02** The answer says `Vary: Accept-Encoding` (200 and 304 alike), and the ETag is
  one per representation: the plain body's tag and a different tag for the gzipped one, so a cache
  never takes one for the other. A matching `If-None-Match` is a 304 with no body, for the tag of
  the representation this request would get; the other representation's tag is not a match.
  Every request is still revalidated (`Cache-Control: no-cache`), a rebuild changes the tag.
- **PACKXFER-03** The page keeps the pack it parsed, per game, with the ETag it came with. A
  response whose ETag is the kept one (a 304 the browser's cache turned into a 200 included) is
  not read, parsed or checked again: the kept pack, the same object, is the answer. A response
  with another ETag, or none, is parsed and checked in full, and replaces what was kept; a failed
  or refused fetch keeps nothing new, and a game no plugin covers (404) drops what was kept.

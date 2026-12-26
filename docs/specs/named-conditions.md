# Named conditions

#242 (from the Star Fox 64 Ref manual, 2026-12-22): a pack's story and character gates each
repeat the same chain of clears, so the expanded gates made one pack about 98 KB. A pack names a
condition once, in its catalogue's `conditions` table, and any condition refers to it with
`{ ref: '<name>' }` (sdk; a plugin using it requires the sdk release that carries it, since an
older core refuses all its packs). Plugins move to it as they like.

The names are resolved once, where a catalogue is loaded: the daemon for its own reading, the web
after it fetches the pack, and the pack check before its other rules. Each `{ ref }` becomes the
named condition's own object, so `evaluate`, `collectReferences` and the gate checks have no
`{ ref }` case and no caller can forget a table. The pack on disk and on the wire stays short.

- **NAMEDCOND-01** A catalogue's `conditions` table maps a name to a condition, and a
  `{ ref: name }` is a condition wherever the catalogue holds one, in the table's own entries too.
- **NAMEDCOND-02** `resolveNamedConditions` replaces each `{ ref }` with the named condition's
  own object, and what is evaluated is then as met, unmet or unknown as that condition, an
  unknown one staying unknown, with no table at hand. What reads a condition's shape
  (`collectReferences`, `unpairedUnprovenGates`) sees through a name. The input is not changed.
- **NAMEDCOND-03** A name used in many places is one object after resolving, so the catalogue is
  no bigger in memory than the short one, and a context made for one state reads it once.
- **NAMEDCOND-04** A `{ ref }` that names nothing in the table is refused, by the pack check and
  by resolving, with where it is; a name on `Object.prototype` (`constructor`) names nothing.
- **NAMEDCOND-05** A cycle of named conditions (a name that refers, through others, back to
  itself) is refused, naming the names on it.
- **NAMEDCOND-06** A table of names is read in bounded time, whatever order its names are used
  in: a chain of names deeper than 16 (one naming the next) is refused, and so is a name, or a
  catalogue's uses of names, that written out in full (each use counted) passes 1,000,000 nodes.
  A finished name keeps its depth and size, so a name is walked once, and a chain is refused
  before it is walked past the cap. The biggest pack known (Star Fox 64, about 98 KB written out)
  is at most about 49,000 nodes (a node can take 2 bytes), so the cap has twenty times that.
  `resolveNamedConditions` throws on any refusal; the daemon leaves such a pack out and says so.
- **NAMEDCOND-07** The ids, items, counters and missions a named condition reads are checked
  like any other condition's, once where the name is written.
- **NAMEDCOND-08** A condition in a location's map file, a navigation graph or an actor-notes
  file may not be a `{ ref }`: those files hold no table, and the schema refuses it.

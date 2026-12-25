# Named conditions

#242 (from the Star Fox 64 Ref manual, 2026-12-22): a pack's story and character gates each
repeat the same chain of clears, so the expanded gates made one pack about 98 KB. A pack names a
condition once, in its catalogue's `conditions` table, and any condition refers to it with
`{ ref: '<name>' }` (sdk; a plugin using it requires the sdk release that carries it, since an
older core refuses all its packs). Plugins move to it as they like.

- **NAMEDCOND-01** A catalogue's `conditions` table maps a name to a condition, and a
  `{ ref: name }` is a condition wherever a condition goes, in the table's own entries too.
- **NAMEDCOND-02** A `{ ref }` is as met, unmet or unknown as the condition it names, an unknown
  one staying unknown.
- **NAMEDCOND-03** A named condition is evaluated once per state: many `{ ref }`s to one name
  read the state once, through the context made for that state.
- **NAMEDCOND-04** The pack contract check names every `{ ref }` that names nothing in the table.
- **NAMEDCOND-05** The pack contract check names a cycle of named conditions (a name that
  refers, through others, back to itself) and the names on it.
- **NAMEDCOND-06** A `{ ref }` met without a table, or naming nothing in it, throws, and one
  evaluated inside its own name throws instead of overflowing the stack.
- **NAMEDCOND-07** The ids, items, counters and missions a named condition reads are checked
  like any other condition's.

# Design

The internals of `src/lib/schema.ts` and the modules beside it. The approach is
[Valibot](https://valibot.dev/)'s, one tree-shakeable export per schema and
action and `pipe` for refinement, and this page is where it differs.

A schema is a plain object, `{kind, def, run}`: `kind` names it, `def` holds
what it was made from, and `run(value, ctx)` validates. Three choices are
behind its speed and size, each a section below:

- [One shape](#one-shape): every schema shares one V8 hidden class, so the
  call to a child's `run` reads the same everywhere.
- [Running](#running): failures are counted, and an issue is built only
  when a parse reports one, so a `union` trying its options, and `is`, build
  none, and valid input never touches a path.
- [Copy-on-write output](#copy-on-write-output): a valid input that needs no
  change comes back as itself, with nothing allocated for it, and a change
  copies only the path to it.

A feature not every consumer needs is an export of its own,
[below](#costs-are-opt-in). From [Missing keys](#missing-keys) on the page is
reference, and its last section,
[Behavior that differs from Valibot and Zod](#behavior-that-differs-from-valibot-and-zod),
is the list a test holds the library to. [declined.md](declined.md) has what
was built and not taken, and [rust.md](rust.md#the-interchange-form) the form
`to_schema_json` writes a schema in, and the Rust crate that reads it.

## One shape

Every schema and every action is `{kind, def, run}`, keys in that order.

- An action is a schema whose `run` assumes typed input. `pipe` is a loop.
- Kind-specific data goes in `def`, never in extra fields.
- `def` makes schemas introspectable: an object's entries, a literal's value.
- Schemas with no options are constants: `s.string`, not `s.string()`.
- **Nothing writes to a schema after it is made**, so a frozen one parses. A
  `lazy` keeps the schema it got in a closure, not in itself: a write to one
  schema's `run` makes that field a mutable one for every schema, since they
  share a hidden class, and the engine then loads it on calls it had folded.
- **The engine is asked.** `src/test/schema.shape.test.ts` builds one of
  every schema the library makes, runs each, and then reads from V8, in a
  process under `--allow-natives-syntax`, that they share one map and that
  none of its fields was written to. Neither shows in what a parse returns,
  and a grade shows it only in its `apart` regime, which holds a version to a
  process, see [grading.md](grading.md#apart).

## Costs are opt-in

A feature not every consumer needs is a separate export or module the core never
reaches: `message`, `format_issue`, `format_issue_with_value`, `get_issue_value`,
`check_at`, `with_default_fn`, `memo_union`, `loose_object`,
`object_with_rest`, and `keyed_record` with their loops, `meta`, `to_standard_schema`,
`introspect.ts`, `schema_json.ts`, `json_schema.ts`, `compile.ts`.
Factories are marked `// @__NO_SIDE_EFFECTS__` so an unused definition is
dropped.

`to_standard_schema` is an adapter for this reason: schemas don't each carry
a `~standard` property.

## What `def` holds

`kind` and `def` describe a schema as data. The `SchemaDefs` interface maps
every kind to the type of its `def`, and `SchemaNode` is the union of
`{kind, def}` pairs derived from it, so checking `kind` narrows `def`.
`SchemaKind` and `SchemaDef` are the keys and the lookup. The schemas inside a
`def` are typed as `SchemaNode` too, so a walk needs no cast.

| `def` | Kinds |
|---|---|
| `undefined` | `string`, `number`, `boolean`, `bigint`, `unknown`, `integer`, `safe_integer`, `uuid`, `iso_datetime`, `to_lower_case` |
| the value given | `literal`, `literals`, `min_length`, `max_length`, `min_value`, `max_value`, `regex` |
| the function given | `check`, `transform`, `lazy` |
| `{schema}` | `optional`, `nullable` |
| `{schema, value}` | `with_default` |
| `{schema, make}` | `with_default_fn` |
| the entries | `object`, `loose_object`, `strip_object` |
| `{entries, rest}` | `object_with_rest` |
| the schema of every value or item | `record`, `array` |
| the schemas, in order | `union`, `pipe` |
| `{key, options}` | `tagged_union` |
| `{key, value}` | `keyed_record` |
| `{unsigned, trim}`, both written | `to_integer` |

- **`lazy` holds the function it was given**, not a schema. Nothing is held
  until it's called, and it is where a recursive schema comes back to itself,
  so a walk treats it apart whatever its shape.
- **`array` and `record` hold the schema itself.** They are containers, like
  `union`, and an object around the schema would be bytes in every bundle
  with an array.
- **Some inputs are not in `def`**: the `expected` text given to `regex`,
  `check`, and `check_at`, the path given to `check_at`, which is a `check`
  to every reader, and the text given to `message`.
- **A `def` is read as given when the schema is made, and is not to be
  changed after.** One changed later is not guarded. `union`, `memo_union`,
  and `pipe` run the array in their `def` on every parse, with the closure
  chosen when they were made and a union's `expected` text kept from its
  first failure. The object schemas run the entries they were made with and
  ask their `def` whether a key is unknown, so an entry added later lets its
  key through unvalidated, and a copy leaves it out. A `literals` matches the values it was made with and
  names those in its `def` at its first failure. Every other kind holds what
  it was given in its closure.
- **A `literals` holds a `Set` of its values**, built when it is made and kept
  in its closure, so `def` stays the array it was given. A value is checked
  against the first of the list by `===`, then by `has`, which matches as
  `includes` does, `NaN` among them, without a walk of the list. The `Set` is
  heap every `literals` keeps for as long as it lives.
- **A `def` is as close to plain JSON as its kind allows.** What isn't is the
  kind's own: a function, a `RegExp`, a `bigint` or `undefined` literal.
- **`is_schema` is the structural guard**: an object with a string `kind`, a
  `def`, and a `run` function. It doesn't check that the kind is a known one
  or that `def` is what the kind holds, and it ignores other keys.
- A kind defined outside the library joins the contract by declaration
  merging on `SchemaDefs`.

## Running

`run(value, ctx)` returns the output. Failure is reported through `fail`.

- **Failures are counted** in `ctx.fails`. A container knows a child failed
  when the count grew across the call.
- **Paths are built on unwind.** A container adds its key to the issues its
  child added. Valid input never touches a path.
- **A key is pushed**, so a path is built innermost first, and `parse` and
  `parse_or_throw` reverse each once as they return it. The first key is an
  array of one, since a push onto an empty array grows it to hold many. A prefix
  that copies the path, or `unshift`, moves every key already there at every
  level, which is time in the square of the input's depth, see
  [declined.md](declined.md#issue-paths). A
  `run` written outside the library that reads `ctx.issues` sees paths
  innermost first, and one that adds a key to them pushes it.
- **A child is run by a call**, so the input's depth is the engine's stack:
  `parse`, `parse_or_throw`, `is`, and a Standard Schema's `validate` throw a
  `RangeError` on input nested past it. On Node 26.13's default stack a plain
  recursive object schema threw from a depth in the low thousands, and from
  deeper once the engine had optimized it, figures that move with the schema,
  the version of Node, and the machine. `JSON.parse` reads input far deeper.
  A throw accepts nothing: if you take untrusted JSON nested without bound,
  catch it or bound the depth first.
- **Probe mode** (`ctx.probe`): `fail` only counts, and containers return at
  their first failed child. `union` probes its options; `is` runs entirely in it.
- **`ctx.issues` is `undefined` while `ctx.fails` is `0`** outside probe
  mode, so a parse that finds nothing allocates no array for them. The first
  issue is written as the array's one element, where a push onto an empty
  array would grow it to hold many. From then on, outside probe mode,
  `ctx.issues.length` is `Math.min(ctx.fails, 100)`, the cap of
  [Issues](#issues), and containers use the count as an index into `issues`:
  one taken past the cap is past every issue, so a prefix or a `message` from
  it reaches none. A `run` written outside the library that reads
  `ctx.issues[count]` finds an issue only below the cap.

## Copy-on-write output

A container returns its input when no child changed and nothing had to be
dropped. A change copies only the path to it; unchanged siblings stay shared
with the input.

A child changed when its output is not its input by `Object.is`. So a
transform between `0` and `-0` is a change, which `===` would lose, and a
`NaN` that passes is none, which `===` would copy for.

Given up:

- Output may alias input. Mutating one mutates the other.
- Validation is not a snapshot: a getter, a proxy, or an object someone else
  holds can pass and then differ. Parsed JSON can't.
- A copy is not one either. It is made after entries have run and reads
  keys from the input again, see [Object schemas](#object-schemas): every
  key when `strip_object` copies to drop one, and the keys before the first
  entry that changed when one did. A key whose value differs on the second
  read is in the output as it was read then, and no schema was given it.
  For a snapshot, parse a clone, `parse(schema, structuredClone(input))`:
  the two ways to a copy that reads nothing twice were declined, see
  [declined.md](declined.md#the-copys-second-read). The clone reads each
  getter once, throws a `DataCloneError` on a `Proxy` or a function rather
  than returning issues, and drops prototypes, so a class instance arrives as
  a plain object.
- A revoked `Proxy` makes `parse` throw a `TypeError` rather than return
  issues, and `is` too on a schema of objects or arrays, see
  [declined.md](declined.md#a-guard-for-a-revoked-proxy-in-fail).
- A class instance that matches and needs no change comes back as that
  instance, and a copy of one is a plain object. An input that comes back
  keeps its prototype, whatever that is.
- Non-enumerable and symbol keys survive, and the keys are in the input's
  order, not the schema's. A copy has the schema's keys first, in its order,
  so two inputs that are equal as data can parse to outputs `JSON.stringify`
  writes differently.
- Entries are read through the prototype, which is what lets a class instance
  match. An entry named like a member of `Object.prototype`, such as
  `toString` or `constructor`, therefore sees that member when the input
  lacks the key: the input is rejected unless the entry accepts a function,
  and a copy carries the member as an own key. Inputs with no prototype are
  unaffected.
- A key read through the prototype stays inherited in an input that comes
  back, where a copy has it as an own key.
- An enumerable key the input inherits is still read through an input that
  comes back: one a `record`, a `keyed_record`, or an `object_with_rest` never
  validated, as they run own keys only, and one a `loose_object` doesn't name. A copy has
  neither.
- An array that comes back is the input as it is, as an object is: a hole
  stays a hole, and its own keys that are not items stay. A copy of one is a
  `slice` with the changed items written to it: it has none of those keys, a
  hole before the first item that changed stays a hole in it, and it is an
  instance of the input's `Array` subclass.

Kept:

- `strip_object` drops unknown keys, copying when there are any.
- `object` never accepts them.
- `record` validates the value of an own `__proto__` key as any other's, then
  drops the key. `keyed_record` runs its key schema on the key too, and drops
  a key its key schema gives as `__proto__`. A copy `loose_object` makes drops one the schema doesn't name,
  unread. `object_with_rest` drops one unread, and copies to drop it. A schema
  entry named `__proto__` is not guarded in any object schema: a copy writes it,
  which sets the copy's prototype from the input, and an input that comes back
  keeps its own `__proto__` key.
- The input is never mutated.

Zod and Valibot build every output. Each difference from them this makes is
declared [below](#behavior-that-differs-from-valibot-and-zod).

## Object schemas

The object schemas differ only in what they do with keys the schema doesn't name:

| | Unknown keys | Cost on valid input |
|---|---|---|
| `object` | an error | one pass over the input's keys |
| `loose_object` | kept | none; they are looked at only to copy them |
| `strip_object` | dropped | one pass, then a copy when there are any |
| `object_with_rest` | validated by `rest`, and kept | one pass, `rest` run on each |

An array is not an object: each of them rejects one, as do `record`,
`keyed_record`, and `tagged_union`, with the one issue any non-object gets.

`object` is the default name because rejecting is the safe default.
`loose_object` is the cheapest on input that comes back as it is, and
`strip_object` pays for a copy whenever the input has a key to drop.

`object` and `strip_object` share a loop over the entries:

- **Entries run first, then the input's keys are checked.** Whether the output
  can be the input itself is decided last, so nothing that runs in between can
  slip a key in.
- **A key in the schema's order is known by its position.** Any other key is
  looked up in the entries, so order never changes the result, only the cost.
  The position doesn't resync: after an absent optional key, every later key
  is looked up, see
  [declined.md](declined.md#a-one-key-lookahead-for-the-position-check) and
  [the position found by `indexOf`](declined.md#the-position-found-by-indexof).
- **A copy has the schema's keys, in the schema's order.** They are read
  through the prototype and written as own keys. A key the input lacks stays
  out unless its entry gives a value for it, and one that is `undefined`
  stays in.
- **A copy reads its unchanged keys a second time**, and finding a key to
  drop means enumerating the input's keys. That is what a key to drop, or a
  change late in a wide object, costs over building every output.
  [declined.md](declined.md#dropping-keys) has the ways tried to fill the copy
  as the entries run, and for a default,
  [the copy filled from the start](declined.md#a-copy-filled-from-the-start-when-an-entry-has-a-default).

`loose_object` has a loop of its own, which copies the schema's keys by the
same rule and never looks at the input's keys unless it made a copy:

- **A copy then takes the unknown keys**: the input's own enumerable string
  keys the schema doesn't name, in the input's order, after the schema's.
  So the object schemas copy the schema's keys alike, and a loose copy is a
  stripped one with the unknown keys after it.
- **Of the unknown keys, a symbol key, an inherited key, and a non-enumerable
  key are left out**, and so is a `__proto__` key, which would set the
  prototype if assigned. The input returned as it is keeps them all.
- **The loop is not the shared one**, though it repeats it: a bundle without
  `loose_object` carries none of this, and a call to the shared one measured
  slower, see
  [declined.md](declined.md#loose_object-through-the-shared-loop).
- **Every key of a copy is a keyed write.** A change in a wide loose object
  costs in proportion to its width: a copy of a parsed input of 20 keys, 14
  of them unknown, measured 7.7x the time of a spread of it.

`object_with_rest(entries, rest)` runs the shared loop over its entries, then
a loop of its own over the input's keys, as `loose_object` has one:

- **Every other own enumerable string key is validated by `rest`**, in the
  input's order, with the value alone, as a `record` runs its values. A key
  named `constructor` or `prototype` is one of them. An inherited key, a
  symbol key, and a non-enumerable key are not looked at.
- **The entries are reported first**, then the other keys in the input's
  order, as Zod and Valibot report them: an entry that fails outside probe
  mode leaves an output, and the loop goes on to the other keys.
- **A `__proto__` key is dropped unread**, as both do, since assigning it
  would set the prototype, and it makes a copy, so an output that is the
  input never carries an own key `rest` didn't validate.
- **A copy has the schema's keys first**, as the shared loop copies them,
  then the other own keys in the input's order. One begun at a key `rest`
  changed takes the keys before it from the input.
- **`tagged_union` takes no `object_with_rest` option.** Its options' `def` is
  their entries, and this one's is `{entries, rest}`: the types refuse it,
  and one forced through by a cast has its discriminator looked up in that
  `def`, so `tagged_union` throws when it is made, or is made and takes the
  discriminator's values from that `def`, not from the entries.
- **The loop is its own**, so validating other keys costs a bundle without
  `object_with_rest` nothing.

### Records

`record(value)` checks the value of every own enumerable string key, and
`keyed_record(key, value)` checks the key too, with `key`, a schema of
strings, in a loop of its own, so a bundle with `record` carries none of it:

- **What `key` gives is the output's key.** A key that gives itself, by
  `===`, is the input's, and one that gives another starts a copy, as a value
  that changes does. When two keys give the same key, the output has the
  last one's value in the first one's place, and a key that gives
  `__proto__` is left out of the copy.
- **No key is needed.** `key` is run on the keys the input has, so a finite
  key set, like a `literals` or a `literal`, types each key as optional, and
  `{}` matches.
- **A literal key loses its brand or flavor in the type**, since a property
  name can't carry one: `keyed_record(brand(literals(['a', 'b']), 'L'), number)`
  outputs `{a?: number; b?: number}`. A key of every string keeps it:
  `keyed_record(Uuid, number)` outputs `Record<Uuid, number>`.
- **A key that fails is an `invalid_key` issue**, and `value` is not run on
  its value: see [Issues](#issues).
- **An own `__proto__` key is run through both schemas**, and a failure of
  either reported, as `record` does with its value. What `key` gives is its
  key in the output, as for any key: it is left out when that is
  `__proto__`.
- **Not an overload of `record`.** `record`'s `def` is the schema of its
  values, which every walk of a schema reads as one, and a `record` that
  branched on its arguments would carry the key loop into every bundle with a
  `record`.

### Composing

Extend, merge, omit, pick, partial, and a change of strictness are a spread
of `def` into a factory, see the README. A schema is three fields, so there
are no methods to chain, and the helpers that were built each lost to the
spread: one that returns an `object` tightens a loose object to strict
without saying so, and one that keeps the kind dispatches to all four
factories and pulls them into every bundle that uses it, see
[declined.md](declined.md#object-operations). The spread costs the library
nothing, and its result is an ordinary object schema: one hidden class, the
same parse, introspection, and `to_schema_json`.

- **An unused schema made from another's `def` stays in the bundle.** The
  bundler can't tell that reading `def` has no side effect, so
  `object({...A.def, b})` keeps `object` and its loop even when nothing uses
  it, and so does a rest destructuring of `def` or a pick, `A.def.a`. A
  schema that reads no `def` is dropped when unused.
- **A later key wins in the earlier one's position**, as in Zod's `extend`.
- **Rest destructuring for omit, naming the entries for pick.** Both build a
  fast-mode object. A `delete` leaves the entries in dictionary mode, where
  the unknown-key lookup of `object` reads them, and assigning keys one by
  one would set the prototype for a `__proto__` key.
- **Partial leaves an `optional`, `with_default`, or `with_default_fn` entry
  as it is.** `optional` around a default returns `undefined` before the
  default runs, which is Valibot's `partial`; Zod's keeps the default.
- **`object_with_rest` spreads `def.entries`** and restates `rest`.
- **A refined base is a `pipe`**, whose `def` is its steps, so the spread is
  a type error. The bare object is extended, then piped. Zod throws on
  `pick`, `omit`, `partial`, `merge`, and an overriding `extend` of a refined
  object, and Valibot refuses by
  type.
- **A `message`, `brand`, or `meta` on the base is not carried over**, as
  Zod's `extend` drops `.meta()`.
- **A generic spread types as `T & U`**, so a key both have collapses, to
  `undefined` or `never` in the output, unless the two are the same schema
  type. In a generic function that overrides a key, type the entries as
  `Omit<T, keyof U> & U`.

## Missing keys

A key the input lacks reads as `undefined`, and its entry decides. The loops
don't look for the key: they hand the entry the object and the key, which is
all a missing key costs an object that has no schema asking.

- **An entry's `run` gets three more arguments**: the object schemas call
  `run(value, ctx, parent, key, 1)`, with the object being read, the entry's
  key, and `1`, which says the schema is the entry itself. All three are
  optional in `Schema.run`'s type, so a `run` of two parameters is an entry
  like any other. `unknown` reads the object and the key, and so do
  `literal(undefined)` and a `literals` with `undefined` among its values. The
  `1` is read by a `pipe` that starts with an `optional` alone, and passed on
  by `message` alone, see below.
- **`nullable`, `union`, `pipe`, and `message` pass them on to a `run` that
  takes them**, which each tells once, when it is made, by the `length` of
  that `run` or by the kind `'lazy'`, a test written out at each, since
  [one function for all four](declined.md#one-function-for-whether-a-schema-takes-the-key)
  was larger in the bundle of each alone: `nullable`
  and `message` by the schema they hold, `union` by any of its options, and `pipe` by its first schema,
  the only step it hands them to. So a schema that reads the object and the key declares them as
  plain parameters, with no default and not as a rest. Around anything else
  each has a `run` of two parameters and calls with two, as `optional`,
  `with_default`, `with_default_fn`, `array`, `record`, `keyed_record`, and
  `tagged_union` always do. `message` passes
  the `1` on with them, since what it holds is the entry wherever it is, and the
  other three don't. A `pipe` that starts with an `optional` is the exception,
  below.
- **`literal` and `literals` are two closures too**, chosen when the schema is
  made by whether `undefined` is what it matches. The one that is reads the
  object and the key, and has four parameters. Every other literal and
  `literals` has the `run` of two it would have without it, so what looking for
  the key costs them is bytes, in the bundles that have the kind.
- **`nullable`, `union`, `pipe`, and `message` each have two closures** that
  differ only in what they pass on, and a `pipe` a third, below. One `run` of
  four parameters is fewer bytes, and measured slower on valid input for
  `pipe` and for `nullable`: it hands two arguments to a `run` that doesn't
  take them. So what passing them
  on costs is bytes, in the bundles that have the kind. See
  [declined.md](declined.md#passing-the-object-and-the-key-on).
- **A `pipe` has a third closure**, for one that starts with an `optional`,
  through every pipe it starts with: it reads the kind of that schema when it
  is made. This closure looks for the key when it is handed the `1`, see
  below, so it has five parameters though an
  `optional` takes two. Past that it runs the steps in a loop of its own, as
  the closure of two does, so a pipe it starts with is handed neither the
  object nor the key. A call to the closure of two there was fewer bytes and
  slower with the key there, see
  [declined.md](declined.md#a-pipe-that-starts-with-an-optional-calling-the-closure-of-two).
  The closure that passes them on to an `unknown` or a `lazy` looks for no
  key: [declined.md](declined.md#a-pipe-that-looks-for-the-key-wherever-it-has-the-object)
  has the forms that had one closure for both.
- **A `lazy` passes on the object and the key it is given**, which it tells
  on each call by the length of its `arguments`, and not the `1`: what it
  defers to is not the entry itself. Its schema isn't known
  when it is made, so it can't choose a closure then, and a `run` of four
  parameters costs every caller that passes two. So its `run` declares two,
  and the four tell a lazy by its `kind` when its `length` can't say: around
  one they pass the object and the key on, whatever it defers to.
  [declined.md](declined.md#lazy) has the other forms of a lazy.
- **A schema that refuses `undefined` refuses a missing key**, with its own
  issue, the one it reports for `undefined`.
- **`optional`, `with_default`, and `with_default_fn` accept one**, and so make
  a key optional.
- **`unknown` accepts `undefined` and needs its key.** When its value is
  `undefined` and it was handed an object, it looks for the key with `in`,
  so an inherited or non-enumerable key is there, and fails as a
  `missing_key` without it. `{}` doesn't match `object({a: unknown})` and
  `{a: undefined}` does.
- **`literal(undefined)` and a `literals` with `undefined` need their key the
  same way**, and fail as the same `missing_key` without it: `{}` doesn't
  match `object({a: literal(undefined)})` and `{a: undefined}` does. These
  are the schemas that need a key, and what follows of `unknown` holds for
  each. A `literals` reads its values once, when it is made, `undefined` among
  them.
- **`void` is the `literal` of `undefined`** to everything but the types,
  which infer `void` from it, so it needs its key as that literal does.
- **`unknown` is handed the object wherever its entry reaches it**: as the entry
  itself, through `flavor`, `brand`, and `meta`, which keep its `run`, and
  through `message`, `nullable`, `lazy`, an option of a `union`, and the first
  schema of a `pipe`, which pass the object on. So `nullable(unknown)`,
  `lazy(() => unknown)`, and `pipe(unknown, ...)` fail a missing key as a
  `missing_key`, and the pipe runs no step after it.
- **A `tagged_union` finds its option by the value at the discriminator**, which a
  missing key reads as `undefined`, so an input without the key selects an
  option whose discriminator is `literal(undefined)`. That option's entry
  then fails it as a `missing_key`, at the discriminator.
- **An `optional`, a `with_default`, or a `with_default_fn` on the way takes
  the `undefined` first**, so `nullable(optional(unknown))` lets its key be
  missing.
- **A `pipe` that starts with an `optional` runs no step for a missing
  key**, as the entry itself, and the key stays out of the output. `{}`
  matches `object({a: pipe(optional(string), check(...))})` whatever the
  check says, and a `transform` there writes no key. With the key there every
  step runs, on `undefined` too.
- **A `pipe` starts with an `optional` by that schema's kind**, which `message`,
  `flavor`, `brand`, and `meta` keep, and through every pipe it starts with:
  `pipe(pipe(optional(string), a), b)` runs neither `a` nor `b`. The pipe looks
  for the key when it is handed the `1`: as the entry itself, and under a
  `message`, which passes the `1` on. A key that isn't in the object is missing,
  and the pipe gives `undefined` for it, not the value it was handed. A
  `Proxy` that says the key is missing and gives a value for it puts nothing
  of that value in the output: in a copy started before the entry the key
  stays out, and when the entry's `undefined` is what starts the copy, since
  that value differs from it, the copy holds the key as `undefined`.
- **Under a `nullable`, a `lazy`, or a `union` its steps run**, on the
  `undefined` a missing key reads as. Those hand it the object and the key,
  and not the `1`: it is then a step of the schema that is the entry, and
  does what it does there.
- **After any other first schema the steps run**, on the `undefined` a
  missing key reads as: after a `nullable`, a `lazy`, or a `union` that
  reaches an `optional`, after a `with_default` whose value is `undefined`,
  and after a `check` or a `transform`. After any other `with_default` they
  run on its value.
- **A missing key whose entry gives `undefined` stays out of the output**,
  whatever gave it: a `pipe` that starts with a `with_default` and whose
  steps make `undefined` of the default writes no key, where Zod and Valibot
  write it, see [below](#behavior-that-differs-from-valibot-and-zod).
- **A `union` hands the object to every option**, and a missing key matches
  only when an option lets its key be missing. With none it fails as it does
  on any value, with its own issue: `union([string, unknown])` without its key
  reports a `union` that received `undefined`, and no `missing_key`.
- **The first option that matches is the union's**, and a missing key it
  leaves `undefined`, as an `optional` does, stays out:
  `union([unknown, optional(string)])` accepts a missing key with the
  `optional`, and no option is tried again.
- **An option that fills a missing key in makes it optional**, when the
  first that matches gives anything but `undefined`, like a `with_default` or a
  `with_default_fn`, and the key is then the `undefined` it reads as to every option
  before it. So those before it that take the object and the key, which are
  the only ones that can have failed for the key, are run again without
  them, and the first of them that matches is the union's.
  `union([unknown, with_default(string, 'D')])` matches a missing key with
  the `unknown` and fills no default in, and leaves the key out, where Zod
  writes it: a missing key whose entry gives `undefined` stays out.
- **An option is run a second time only there**: one that takes the object
  and the key runs twice in one parse, and a `transform` in it that the
  first run reached with it, once more for each enclosing union that tries
  it again, which only a `transform`, a `check`, or a `with_default_fn`'s
  `make` with a side effect can tell. One that doesn't take the object, and
  the option that matched, are run once, so a `with_default_fn` that matched
  has had its `make` called once, and what it made is dropped when an option
  before it matches.
- **Anywhere else `unknown` is told nothing of a key**, and accepts
  `undefined`: at the top level, as an array's item, as a record's value, and
  as a step of a `pipe` after the first.
- **The other kinds that accept `undefined` don't look for the key**: a
  `check` or a `transform` that is the entry itself takes a missing key as
  the `undefined` it reads as. Why is
  [below](#behavior-that-differs-from-valibot-and-zod).
- **The inferred types follow this through the wrappers.** A key is
  optional in the input type when an `optional`, a `with_default`, or a
  `with_default_fn` takes it missing: as the entry, under a `nullable`, a
  `lazy`, a `message`, a `meta`, a `flavor`, or a `brand`, at the start of a
  `pipe`, and as an option of a `union`. It is optional in the output type
  when it can stay out: an `optional` reached the same way, a `pipe` that
  starts with one when it is the entry, as itself or under a `message`, a
  `meta`, a `flavor`, or a `brand`, and any other `pipe` or `union` that takes
  it missing and can give `undefined`, like such a `pipe`, whose steps run,
  under a `nullable` or a `lazy`. On the input side a `check` or a `transform`
  that is the entry types its key as needed, which the parse can do without.
  On the output side a default of `undefined` types as present a key the
  parse leaves out, a known gap. The types are `SchemaEntryTakesMissing` and
  `SchemaEntryLeavesMissingOut`, and `src/test/schema.inference.test.ts` pins a key
  of every wrapper.
- **An object schema with no entries types as what it matches.** `{}` is
  any value but `null` and `undefined`, so `object({})` types as
  `Record<string, never>` in and out, and `strip_object({})` outputs one
  and takes a `Record<string, unknown>`, since it drops every key. A
  `loose_object` and an `object_with_rest` keep their index signature. The
  types are `SchemaObjectOutput`, `SchemaObjectInput`, and
  `SchemaStripObjectInput`.
- **Each key's type is its own entry's, and no key is `readonly`.** A known
  key beside an index signature is optional by its own entry and not by the
  signature's, so `{error: S} & Record<string, OptionalSchema<…>>` keeps
  `error` required, and `{error: OptionalSchema<…>} & Record<string, S>`
  keeps it optional. Entries typed `readonly`, by `as const` or a `const`
  type parameter, give properties that aren't: the `readonly` is of the
  entries object, not of the value parsed. A union of entries gives a union
  of outputs, one for each, under every object schema, `loose_object` and
  `object_with_rest` with their index signature on each. The types are
  `SchemaEntriesOutput` and `SchemaEntriesInput`, and
  `src/test/schema.inference.test.ts` pins each.

## Defaults

`with_default` and `with_default_fn` fill in `undefined`, a missing key's
included. Neither validates what it fills in, as in Zod, where Valibot runs it
through the schema the default is of.

- **`with_default` fills in the value it was given**, as it is. Every parse
  that fills it in gives that one value, so an array or an object it gives is
  shared by every output it was filled into, and changing it in one changes
  it in all. Filling it in allocates nothing.
- **`with_default_fn` fills in what its `make` returns**, called with no
  arguments once for each value it fills in, and never to read a schema.
  `with_default_fn(s.array(s.string), () => [])` gives a new array on every
  parse, and is the way to a mutable default. It is a kind of its own, an
  opt-in export: a branch in `with_default` for a function costs every
  consumer of `with_default`, and makes a function impossible to give as a
  value.
- **A missing key whose default is `undefined` stays out**, whichever gives
  it, see [Missing keys](#missing-keys).
- **The output excludes the `undefined` of an `optional` it holds**: the
  schema a default holds is never given `undefined`, so
  `with_default(optional(string), 'd')` outputs a `string`, and
  `with_default(nullable(optional(string)), 'd')` a `string` or `null`. A
  `brand` or a `flavor` of the `optional` is kept, so a default of a branded
  `optional` is of the branded type, and so is any `undefined` the schema
  inside the `optional` can give. Any
  other schema keeps its output, since one can give `undefined` for a value
  that isn't, like a `transform`. A default typed to maybe be `undefined`,
  like one of a generic schema's output, keeps it.

## Unions and recursion

What a `union` costs on recursive input, and the ways to bound it.

- **A recursive `union` can take time exponential in the depth of its input.**
  An option that walks a node's children before the entry that rules it out
  fails only after the walk, and the next option walks them again, at every
  level: `lazy(() => union([object({args: array(Node), op: literal('a')}),
  ...]))`. With two such options the time doubles with each level, and on
  untrusted input of that shape one of the ways out below is needed. Valibot
  does the same, and so does `zod/mini` unless Zod's memoizer is configured
  when its schema is made, by the consumer or by `zod`, which configures it for
  the process as it makes a container such as an object or an array. `zod` is
  linear on it, through a memo its object and array schemas keep in a recursive
  schema, as the Rust crate is through the verdicts such a union keeps, see
  [rust.md](rust.md#two-evaluators). There are ways out:
  - `tagged_union`, when the options have a `literal` discriminator, finds the
    option in constant time, so the children are walked once.
  - Otherwise each option puts the entries that rule it out cheaply first,
    like a `literal`, and a probed option fails before it walks.
  - When neither fits, `memo_union`, below.

  A cycle closes through a `lazy` unless a schema of one's own closes it, or
  a `def` changed after it was made, and a union in a cycle closed any of
  those ways takes the same time.
  A `parse` or `is` of a `lazy` whose `pipe` runs two containers over the same
  subtree, like `lazy(() => pipe(object({c: array(L)}), loose_object({c:
  array(L)})))`, is exponential in depth with no union at all, as in Valibot
  and Zod: `tagged_union` can't hold the `pipe`, and a `memo_union` of the `pipe`
  alone makes it linear.
- **`memo_union` is a `union` that keeps what it gave while probing.** Its
  `kind` and `def` are `union`'s, so a reader of a schema's data takes it as
  one, and one that must tell it apart asks `is_memo_union`, below. Its `run`
  wraps the union's, one closure of two parameters or of four as the union's is.
  Probed with an object or an array, it looks the value up in a `WeakMap` of the
  parse, which a `WeakMap` it holds keeps by the context and drops with it, and
  gives back the output, or for a failure counts one in `fails` and returns, as
  `fail` does in probe mode. A value it hasn't seen is run, and kept. Unprobed,
  in a `parse` with no `union` above it, it runs as the union does, and its
  options are probed. So nothing is written to the schema or the context, and no
  parse reaches another's memo: a parse inside a `check` has a context of its
  own. A context is one parse: a context run again keeps its memo. The object
  and the key it is handed matter only to a missing key, which is `undefined`
  and never kept, so the verdict on an object is the object's alone, which a
  getter, a `Proxy`, or a `check` with state can break. When one does, `is` and
  `parse` can differ, since only probing reads the memo: `is` probes everything,
  and `parse` only what a union holds. What comes back from the memo differs,
  see [below](#behavior-that-differs-from-valibot-and-zod): a `transform` under
  it is not run again for an object it is probed with again, and an object the
  input holds twice gets one output object in both places. Issues are the
  union's, and a cyclic input still runs out of stack. The memo is in the union
  asked again, so on a chain of such unions each link is one, and so is a union
  another option reads into, like the `M` of the form in
  [rust.md](rust.md#two-evaluators). It is an export of its own, since the memo
  inside `lazy` cost every `lazy`, see
  [declined.md](declined.md#a-recursive-union).

- **`is_memo_union` tells one by its `def`.** `memo_union` records its
  options array in a registry beside the schemas, a `WeakSet` on `globalThis`
  under `Symbol.for('@fuzdev/fuz_schema/memo_union')`, one for the realm as
  the [metadata](#metadata) registry is, so the schema stays its three fields
  and two copies of the module agree. Its shape is a contract between
  versions, and a change to it takes a new key. A `flavor`, a `brand`, a
  `meta`, and a `message` of a `memo_union` hold that array as their `def`
  and are one, at no byte in any of them. The mark is of the array, so a
  `union` made from a `memo_union`'s own `def`, or from an array a
  `memo_union` is made from, is told as one: a reader then keeps a memo for a
  `union`, the same verdicts and outputs, and `union([...options])` tells
  them apart. The mark is for [the compiler](#compiling), which runs a schema
  by other code than its `run`. What a `memo_union` holds for it is the entry
  of the set, see [declined.md](declined.md#a-memo_union-told-by-its-run) for the keys
  not taken.

## Issues

An issue is `{kind, expected, received, path, message}`, built in one place,
`fail`, so every issue is the same five fields in the same order. `format_issue`
derives text and is only bundled when used. There is no message registry.

- **Issues are built in the walk that gives the verdict**, whether or not
  they are read, so the verdict and the issues always agree, a caller that
  reads them pays for one walk, and a failed result holds nothing of the
  input. `is` builds none. Working them out when they are read, as ArkType
  and Valita do, was declined, see
  [declined.md](declined.md#when-issues-are-built).
- **An issue holds no value.** `received` is the type of the value that failed:
  `'null'`, `'array'`, or its `typeof`, but a number that isn't finite is
  `'NaN'`, `'Infinity'`, or `'-Infinity'`. Nothing reachable from an issue, a
  failed result, or a `SchemaError` is the input or part of it, but the keys in
  `path` and what a `message` function writes into its text, so issues can be
  serialized and kept. `fail` is passed the value and
  names its type.
- **A number that isn't finite is received as `String` writes it**,
  wherever it fails: `number` refuses `NaN` as `{kind: 'number', expected:
  'number', received: 'NaN'}`, which `format_issue` writes `expected number,
  received NaN`, as Zod does, and a `string` given `-Infinity` reads
  `expected string, received -Infinity`. `fail` tells it apart, a test of a
  number in every bundle that can fail, so the text says why `number` refused a number.
- **A failed `union` names its options as `received` names values**, each
  part once, by its text, where it first appears:
  - a `union` among them adds its own options, at any depth, and a `pipe`
    its first schema's
  - a `nullable` adds its schema's and then `null`, and an `optional`, a
    `with_default`, or a `with_default_fn` its schema's
  - a `literal` or a `literals` adds each of its values as it writes them
    standalone, with no cap on how many
  - any object schema, `record`, `keyed_record`, and `tagged_union` included, is
    `object`
  - a schema of another kind that holds a schema under `def.schema` reads as
    that schema
  - any other schema is its kind, `lazy` included, so a recursive union is
    never followed back to itself

  `union([nullable(string), literal(null), literals(['a', 'b']),
  loose_object({...})])` expects `string | null | "a" | "b" | object`, and a
  union with nothing to name, like `union([])`, expects `''`. A kind defined
  outside the library whose name holds `object`, `record`, or `tagged`, like
  `object_id` or `untagged`, is `object` too, since one test of the kind
  names the object schemas. The object schemas are told apart by kind
  before the wrappers by `def.schema`, which an `object` can have as an
  entry. The text is built on the union's first failure and kept, by code
  only `union` reaches.
- **A parse reports at most a hundred issues.** Past them a failure is
  counted, so the verdict is the same, and builds no issue. The cap is fixed,
  with nothing on `parse`'s result to say it was reached, so a result with a
  hundred issues may come from an input that failed more often. `parse_or_throw`
  gives the count to the `SchemaError` it throws. A path is as
  long as the failing value is deep, so without the cap a deep input with many
  failures at the bottom holds memory in the product of the two: 206 KB of
  JSON a thousand deep held 1075 MB, and holds 1.1 MB under it. The Rust
  crate's `validate_json` keeps the same hundred.
- **A `SchemaError`'s message is its first ten issues**, a line each, and a
  line `and N more` when there were more failures. A long key many issues
  share is then in ten lines, not in one for every issue: a 100 KB key over a
  thousand failing items made a message of 100 MB with every issue a line,
  10 MB at a hundred issues, and 1 MB in ten. Its issues, the hundred a
  parse reports at most, are on `error.issues`. The count is its
  constructor's second argument, which `parse_or_throw` gives as the parse's
  count of failures, so the line counts those past the hundred too. Made
  from a failed `parse`'s issues alone, it counts them, since the result
  carries no count. A count given is taken as it is: one below the issues
  is malformed use, and not guarded against. The error gains no field for
  it.
- **A `SchemaError` is told by its `name` across copies of the library.**
  It is a class, so `instanceof` holds only for the copy that threw it. An
  error from another installed copy has the same `name`, `'SchemaError'`,
  and the same `issues`, which are plain data.
- **`path` is the input's.** An unknown key and a record's key are whatever
  the input named them. An `unknown_key` issue's last path element is the
  key, and so is an `invalid_key` issue's unless the key schema added to the
  path, with a `check_at`.
- **`path` is each issue's own array**, shared with no other issue. While the
  parse unwinds it is innermost first and grows, so a `message` function is
  handed a copy of the issue whose path is the one below the schema it wraps,
  outermost first, and one that keeps that array keeps it without the keys
  above.
- **A `check_at` reports below the value it checks.** It fails as a `check`
  does and then adds its path's keys to its issue, innermost first, as a
  container adds its key, so the path is from the root, the keys above the
  value and then its own. Its `received` is the type of the value at the
  path, read as an object schema reads an entry, so `get_issue_value` finds
  it when the path is of own keys. When no issue is built, in probe mode
  and past the cap, it reads nothing past `fn`, so no getter on the path runs.
- **A `check_at`'s path is typed by the value it checks**, a key or a tuple
  of keys each of what the one before leads into, from the step before in a
  `pipe`, and never types that value: a typo fails to compile. A key of a
  `union` is one of every option's, of a `record` any string, of an array
  any number, and of `unknown` anything. Of a generic value a tuple of keys
  waits on the type, and is refused unless `fn` names its parameter's type.
- **A `missing_key` issue is the entry's**, where an `unknown_key` is the
  object's: it is reported by the `unknown`, the `literal(undefined)`, or the
  `literals` that needs the key. It is `{kind: 'missing_key', expected: 'a
  required key', received: 'undefined'}` with the key as its last path
  element, at the entry's place in the order. A `message` around that
  schema labels it, and so does one around anything that holds it, the
  object included. A `union` reports its own issue in its place.
- **An `invalid_key` issue is a key a `keyed_record`'s key schema refused**:
  the issue that schema reported, its kind made `invalid_key`, with its
  `expected` and `received`, `'string'` unless a step of the key schema
  changed the type, and the key last in its path unless the key schema added
  to it with a `check_at`, in the input's order among the values' issues.
  `value` is not run on the value under the key, so a key and its value are
  never two issues at one path. A `message`
  on the key schema labels it, and its function is handed the key and the
  issue as the key schema reported it, of the key schema's kind. When the key
  schema reports more than one issue, the first is made `invalid_key`.
- **`format_issue` quotes a key that isn't only word characters**, as JSON.
  A key with a `.` can't read as two keys, and one with a newline can't add
  a line to a `SchemaError`'s message, which is one issue per line.
  Text set by `message` is not escaped.
- **`to_standard_schema` writes the same text without the path**, which is
  its own field there, and so doesn't reach the path formatting.

`message(schema, text)` wraps a schema and labels every issue it reports
that has no message yet, at any path: an object's `unknown_key`, a
`tagged_union`'s discriminator, and every child's issues, as Valibot's
`v.message` does. The innermost `message` wins, since it labels first and an
outer one leaves a labeled issue alone. A failed `union` is one issue, its
own, since its options are only probed, and in probe mode nothing is labeled.
It copies `kind` and `def`, so it's invisible to introspection.
A function given as the text is called with the issue and the value the
wrapped schema's `run` was given:

- around an action, the output of the steps before it
- around a whole `pipe`, the pipe's input
- for a child's issue, still the wrapped schema's input, not the child's

The issue's path is then relative to that value, so `get_issue_value(issue, value)` finds the child's,
in code only a caller who wants it bundles.

`get_issue_value(issue, input)` recovers the value by following `issue.path`
through the input, and refuses instead of guessing:

- It stops at anything that isn't an object or array.
- It reads own keys only. The object schemas read through the prototype, so
  when one read an inherited value that isn't `undefined` the types differ
  and it refuses. A missing key reads as `undefined`, as it did to the schema.
- It checks that the type of what it found is `issue.received`.
- **An `invalid_key` issue is about its key**, the last of its path, which it
  returns without reading the input: the key, unless the key schema added a
  key of its own to the path with a `check_at`, which it returns instead.
- **It can't see a change that kept the type.** After a `transform`, or a
  container in a `pipe` that applied a default or dropped a key, the issue
  is about the new value and the walk returns the input's.

`format_issue_with_value(issue, input)` is `format_issue` with the value that
walk finds in place of `received`, for a string, a number, or a boolean, an
opt-in export so the text that holds input is built only by a caller that
asks for it, and never held by an issue or a `SchemaError`:

- **A string is quoted as JSON**, so a `\n` or `\r` can't add a line, and
  cut at 32 code units with `…` outside the quotes. JSON escapes a lone
  surrogate, like one a cut through a pair leaves, as six characters, so the
  text stays one line, of at most six characters for each of the 32. U+2028,
  U+2029, and U+0085 are written unescaped, as they are in a quoted key.
- **A number is written as `String` writes it**, which `received` already is
  for one that isn't finite, but `-0` as `-0`.
- **A key's issue has no value**: an `unknown_key` or a `missing_key` is
  `format_issue`'s line, and the input isn't read for it. What failed is
  whether the key is there, and an unknown key's value is the field most
  likely sent by mistake, like `"pass word"`. An `invalid_key` is written with
  its key, which is what failed, `A: expected /^[a-z]+$/, received "A"`, or
  with the last key of its path when the key schema added to it with a
  `check_at`.
- **It throws when `get_issue_value` does**: a revoked `Proxy` on the path,
  or a trap or a getter there that throws.
- **Anything else is `format_issue`'s line**: an object, an array, a
  `bigint`, a value the walk refuses, and an issue with a `message`, whose
  text replaces the whole `expected X, received Y`.

## Actions in a pipe

A `pipe` takes its schema and one to four steps, an overload each, which is what its
types can follow step by step. For more, start with a pipe of four,
`pipe(pipe(schema, a, b, c, d), e)`, which runs as one.

Every action is typed as a `SchemaAction`, which adds a type-only `~accepts`,
a function of the action's input, compared as a parameter is, and an `action`
marker in its `~types`. A `pipe` step with the marker is checked by its
`~accepts` alone, against the output of the step before, so an action that
takes less than it is given is refused: `pipe(nullable(number), min_value(0))`
and `pipe(optional(string), min_length(1))` don't compile, where `null` would
pass the first and `undefined` throw in the second. The pipe goes inside,
`nullable(pipe(number, min_value(0)))`. One that takes more is taken, like
`check((v: unknown) => ...)` after `string`. `message` and `meta` give an
action back for an action, so one inside a `pipe` is still typed from the step
before it, and so do `brand` and `flavor`.

A step without the marker, a plain `Schema` or one that holds an action, is
checked by its input alone, which must be assignable to the output of the
step before: `pipe(string, number)` doesn't compile, and neither does
`pipe(string, union([string, number]))`, though it would match. A `lazy` or a
`union` keeps the input of an action it holds and not its `~accepts`, and so
does a `pipe` used as a step that starts with one, so one narrower than what
it is given is taken:
`pipe(nullable(string), union([regex(/n/)]))` compiles, and matches `null`,
which `regex` reads as `'null'`.

Every action but `transform`, `to_lower_case`, and `to_integer` is a `SchemaRefinement` too, whose type-only
`~refines` is `true`, where `Schema` declares it a `boolean`: its `run` returns
the value it is given, so a `pipe` outputs the type of the step before it
there. `pipe(literals([1, 2]), integer)` outputs `1 | 2`, where `integer` is
a constant typed `number`, and a brand or a literal before `regex` is kept. A
step that may be a refinement or not, like `flag ? integer : transform(...)`, is
typed by its own output, and a `transform` is not assignable to a
`SchemaRefinement`. `message` and `meta` give a refinement back for one, so
`pipe(literals([1, 2]), message(integer, 'm'))` outputs `1 | 2` too, where
`brand` and `flavor` give an action back, typed by its branded or flavored
output. The fold is of the pipe's output only: each step is given
the declared output of the step before it, so a `check` after that `integer`
is given a `number`. `to_lower_case` returns a new string, and outputs a
`string`: a literal or a brand before it is not kept, since the output is a
new string, so a brand or a flavor goes outside it, around the `pipe`, as in
`brand(pipe(string, uuid, to_lower_case), 'Uuid')`. A step
after it is given the lowercase, which can be longer than the input, like a
dotted capital I's. The keys are never set, so an action keeps the one
shape.

`to_integer` takes a string and outputs a `number`, a `SchemaAction<number,
string>`, so a `pipe` refuses it after a step that isn't a string, like
`pipe(number, to_integer())` and `pipe(optional(string), to_integer())`,
and refuses a string's action after it. The bounds after it are of the
integer: `pipe(string, to_integer(), min_value(1), max_value(1000))`. It
fails with one issue, of kind `to_integer`, whether the grammar or the range
failed, received the type of what it was given.
[formats.md](formats.md#integers) has its grammar, and why it is Rust's and
not `Number`'s. It reads the string with one of four `RegExp`s of the
module, one for each pair of options, so a schema compiles and holds none of
its own, and then `+value`, which reads every white space the grammar takes
but U+0085: when it gives `NaN`, only with `trim`, the string is read again without U+0085, which
allocates the string. Measured against `pipe(string, regex(/^[+-]?\d+$/),
transform(Number))` and `safe_integer` after it, a valid parse allocated the
same bytes on each positive integer measured, a process each, nothing past
the parse's own up to `2 ** 31 - 1` and 32 bytes past it, on Node 26.13.

## Actions outside a pipe

An action's `run` assumes the type a `pipe` gives it, from the schema before
it. Used as a schema itself, at the top level, as an object entry, or as an
option, it is handed the input unchecked:

- `min_length` and `max_length` read `length`, so `parse` and `is` throw a
  `TypeError` on `null` or `undefined`, a missing key included:
  `parse(object({a: min_length(1)}), {})` throws.
- `regex` calls `RegExp.prototype.test`, which converts to a string, so
  `regex(/5/)` accepts the number `5`, and `min_value(1)` compares, so it
  accepts the string `'5'`.

The types don't catch these: an action's type is the type it assumes, so as
an entry `regex(/5/)` types as a `string` and gives the number `5`. A `pipe`'s
output is inferred from its steps and never from the schema around it, so a
`pipe` infers the same anywhere. An action as an entry or an option has
nothing to infer its own type from but that position, which takes a schema
of `unknown` output, so it is typed by what it reads: a `check` or
`transform` with an unannotated parameter is given `unknown`, so
`object({a: check((v) => v.foo)})` doesn't compile, a length action takes `{length: number}`, and a value action
`number | bigint`. Put an action in a `pipe`, or annotate the parameter of a
`check` or `transform`. `src/test/schema.inference.test.ts` asserts what
every schema and action infers in each position, and the
`src/test/schema.*.test.ts` files pin the runtime behavior above.

`uuid`, `iso_datetime`, and `to_integer` differ: each asks `typeof` first, so
alone they refuse any value that isn't a string, an array holding a UUID
or the number `5` included, where a test of their grammar alone would convert it.
`to_lower_case` doesn't: alone it calls `toLowerCase` on what it is given,
and throws on `undefined`, a missing key included, and on any value that has
no such method.

## The types of the schemas

Every schema the library makes but a `pipe` is typed by an interface named
for its factory, `ObjectSchema<T>`, `ArraySchema<T>`, `StringSchema`, whose
type arguments are only what the factory was given. Each extends `Schema` with the
output and input it computes and adds nothing, but for `BrandSchema` and
`FlavorSchema`, which keep the first schema of a `pipe` they mark, for an
object schema to read. `memo_union` has `union`'s, `message` and `meta` keep
the type of what they wrap, and a `pipe`'s `def` is `SchemaPipeDef`. An action is a `SchemaRefinement` or a
`SchemaAction`, typed by what it takes and gives.

- **A declaration names them.** One emitted for an exported schema writes
  each schema it holds as its name and arguments. A plain instantiation of
  `Schema` would be written with its computed output and input, and a schema
  holding it would write them again, at every level, and a `pipe`'s `def` as
  the union of every kind. What a declaration still writes out is the entries
  of an object schema, so a library names each exported one by extending
  `ObjectSchema` with them.
- **A `pipe` is `PipeSchema<TOutput, T>`**, a type of the output and the
  first schema, and its output is what its steps compute, not what it was
  given: a declaration writes it out wherever the pipe is held, unless you
  name it, `interface StampedSchema extends PipeSchema<Stamped,
  UserSchema> {}`. Of a pipe that keeps its first schema's output, that is
  the output's type, `PipeSchema<string, StringSchema>`.
- **`with_default` and `with_default_fn` have one for each overload**, since
  TypeScript writes a type's default type arguments out: the second, for a
  value that may be `undefined`, is `WithUndefinedDefaultSchema`, and
  `WithUndefinedDefaultFnSchema` for a function.
- `src/test/schema.emit.test.ts` emits a module of nested exported schemas
  and fails on an output or an input written out as `Schema`'s type
  arguments, or on a factory's type not written by its name, and pins the
  output a `pipe` writes out. It also asks the checker for the declared
  type of every export of `schema.ts` and `meta.ts` that is or makes a
  schema.

## Nominal types

`flavor` and `brand` change only the output type and return the schema object
itself. They add no wrapper and no second shape, so `kind` and `def` are the
wrapped schema's and nothing is stored at runtime.

- **`Flavored` and `Branded` leave `null` and `undefined` unmarked.** The
  marker is an intersection with an object type, which `null` and `undefined`
  don't survive, so each is a member of the result as it was:
  `flavor(nullable(string), 'N')` is the flavored string or `null`, the type
  `nullable(flavor(string, 'N'))` has. A plain `null` is therefore assignable
  to a branded type that has one.
- **Every other type is marked as an intersection**, `TValue & Flavor<TName>`,
  and prints by the name `Flavored` or `Branded`.
- **Marks compose.** A marker holds its names as the keys of an object,
  `{[BrandedSymbol]: {N: 'N'}}`, so a brand of a branded type intersects to
  an object with both keys: `Branded<Branded<string, 'A'>, 'B'>` assigns to
  `Branded<string, 'A'>` and not the reverse, as zod's brands do. A flavor of
  a flavored type is the same refinement, which a plain value still assigns
  to, and a brand and a flavor compose either way. A union of names marks with
  every one. Each key holds its own name, so a wide name (`string`) is an
  index signature that no specific brand satisfies.
- **`unknown` takes a brand and no flavor.** `Branded<unknown, 'N'>` is
  `Brand<'N'> | null | undefined`, since `brand(unknown, 'N')` passes both
  through unmarked. `Flavored<unknown, 'N'>` is `unknown`: a flavored type
  takes any plain value of its base, and `unknown` alone takes every value.
- **A brand of a type parameter is read by the parameter's constraint.**
  `Branded<T, 'N'>` with `T extends string` assigns to `Branded<string, 'N'>`,
  and one with an unconstrained `T` is possibly `null`. A flavor is not:
  `Flavored<T, 'N'>` with `T extends string` doesn't assign to
  `Flavored<string, 'N'>`, and two flavors of a `T` constrained to rule out
  `null` and `undefined` assign to each other, where two brands don't.
  Flavoring the constraint keeps them apart: `T & Flavored<string, 'N'>`.
- **They go outside a step that changes the value**, like
  `brand(pipe(string, uuid, to_lower_case), 'Uuid')`: a `to_lower_case`
  outputs a new string, so a brand or a flavor of a step before it is dropped
  from the type.

## Metadata

`meta(schema, data)` is in `src/lib/meta.ts`, a module of its own that holds a
`WeakMap` from schema object to metadata. A fourth field would give schemas a
second hidden class and put bytes in every bundle. A registry costs a bundle
nothing until it calls `meta` or `get_meta`, except for a bundle with `message`,
which carries metadata over and so holds its read of the registry.

- **`meta` copies the schema.** One with no options is a shared constant, so
  the copy, not the original, is what gets registered. The copy is
  `{kind, def, run}` in that order, with the original's values.
- **Metadata belongs to one object.** `flavor` and `brand` return that object.
  `message` builds a new one and registers it with the same metadata object,
  since it keeps the `kind` and `def` and holds what it was given only in its
  `run`, where no walk reaches. The wrappers and the containers build a new
  one, which has none, and hold their schema in `def`, so a walk reaches it.
- **Attaching again merges**, key by key, onto a new copy.
- **`SchemaMeta` is an interface**, with `description`, that you extend by
  declaration merging. The library names no application's keys.
- The registry holds its keys weakly: metadata lives as long as its schema.
- **The registry is shared by every copy of the module**, on `globalThis` under
  `Symbol.for('@fuzdev/fuz_schema/meta')`, as Zod 4 keeps its global registry on
  `globalThis`. A second install, a bundler's duplicate, or another version that
  keeps it there reads what any other attached, where a registry of each copy's
  own drops it silently. So its shape is a contract between versions: a
  `WeakMap` from schema to metadata object, which attaching replaces with a
  merged copy and never mutates. A change to it takes a new key. `message` reads
  it by that key in `schema.ts`, where importing `meta.ts` would need an export
  for the read alone, and makes none when no copy of `meta.ts` has run, since
  then there is no metadata to carry. The registry is made in a call marked pure, so
  a bundle of the source that never calls `meta` or `get_meta` drops it. One
  whose only call of `meta` is unused keeps it, while the schema it was given is
  dropped. A minifier that inlines the call drops the mark, so a library that
  ships `meta.ts` in a minified bundle writes the registry for its consumers
  whether they call it or not.

## Reading a schema

`src/lib/introspect.ts` reads a schema as data, through the `def` fields
`SchemaDefs` declares. It makes no schema and writes to none.

- **A layer is a schema a walk passes through** to reach what the value is:
  `optional`, `nullable`, `with_default`, and `with_default_fn` lead to their `def.schema`, a
  `pipe` to its first schema, and a `lazy` to what its function returns.
  `message`, `flavor`, and `brand` are no layer, since what they return has the
  `kind` and `def` they were given.
- **Metadata is read from the outermost layer that has the key**, since `meta`
  attaches it to one object, and a layer that has the key as `undefined` has
  cleared it for the layers under it, as `to_json_schema` reads it too.
  `collect_schema_meta` reads every schema a value
  can reach instead: every step of a `pipe`, every option, and
  with `structural` what a container holds, but the layers under one that
  cleared the key. Both find metadata attached to
  the schema given to `message`, which carries it over.
- **A default is the outermost `with_default`'s or `with_default_fn`'s**,
  unless an `optional` is outside it, which answers `undefined` before the
  default is asked. A `union` is not looked into. One of a `with_default_fn`
  is `default_computed`, and has no `default` to read.
- **The entries of an `object_with_rest` are its `def.entries`**, which
  `get_schema_entries` and `get_schema_fields` read as any object schema's.
  Its `rest` is no entry, and `format_schema_type` renders it as the index
  signature, `{a: string; [key: string]: number}`.
- **Nothing is called but a `lazy`'s function.** A `check` or a `transform`
  is read as its kind, and never run, and a `with_default_fn`'s `make` is
  never called.
- **A schema whose layers come back to one of them is refused**, like
  `const L = lazy(() => optional(L))`, which has no innermost layer.
  `collect_schema_meta` reads it, and `format_schema_type` renders it as
  `... | undefined`, refusing it only as an object's entry. It also refuses a
  `lazy` that leads only to `lazy`, which has nothing to render.
- **A new kind is a row** in each kind table of `src/test/introspect.test.ts`,
  typed over `SchemaKind`, so the test doesn't typecheck until the kind says
  how it renders, whether `unwrap_schema` walks through it, and whether
  `collect_schema_meta` reads what it holds.

## JSON Schema

`src/lib/json_schema.ts` writes a schema as JSON Schema draft 2020-12 with
`to_json_schema`. It has its own walk, imports from `schema_json.ts` only
`SCHEMA_JSON_REFUSED_KEYS`, and calls nothing but a `lazy`'s function, once
each.

- **The shapes are zod's.** When zod's `toJSONSchema` writes a schema this
  library also expresses, the document is the same, deep equal:
  `src/test/json_schema.conformance.test.ts` writes every case of the
  conformance matrix from both, on both sides and in both modes, and fails on
  a difference not declared below and on a declared one no longer needed.
  `object` is closed with `additionalProperties: false`, `strip_object` on
  the output side only, `loose_object` takes `{}` and `object_with_rest` its
  `rest`; a `record` is `propertyNames` of a string and `additionalProperties`
  of its schema, and a `keyed_record` the same with its key schema's node,
  of the side written, as `propertyNames`, as zod's `partialRecord` is; a `nullable` and a `union` are `anyOf`, folded into a `type` array
  where each option is a bare `type`; a `tagged_union` is `oneOf` of the options
  it can pick, one whose discriminator a later option shares never picked;
  the actions of
  a `pipe` are keywords of its first schema's node, the tightest bound
  winning, but a `to_integer`, below; the metadata of every layer is copied into its node, the outer
  winning, over a `with_default`'s `default` too; a `lazy` is written in
  place unless it comes back to itself, when it is in `$defs`, or `#` at the
  root.
- **The verdict is the library's.** `src/test/json_schema.differential.test.ts`
  reads each document with a checker of the keywords it writes, over
  generated schemas and JSON inputs, and fails when the input side takes
  other than `is` or the output side refuses what `parse` returns, unless a
  sentence below says why.
- **`io` picks a side of a parse.** On the output side a default is required
  and a `transform` has nothing to write; on the input side a default is
  optional, a `transform` ends its `pipe`, and the `default`, and the
  `examples` and `default` metadata, of a schema that transforms are left
  out, as zod does.
- **A key is optional when the parse can do without it**: on the input
  side when a missing key passes, and on the output side when the parse
  can leave it out. It is read as the library runs the entry on a missing
  key: an `optional` leaves it out and a default fills it in, through a
  `nullable`, a `lazy`, a `pipe` and its steps, and a `union`'s options in
  the order it tries them, those before one that fills the key in tried
  again without the object and the key, so `union([unknown, with_default(..)])`
  leaves it out. `unknown` needs its key. When what a `check` says decides
  it, in a `pipe` or not, or what a kind defined outside the library does with
  the missing key, the key is optional, and a `transform` and a
  `with_default_fn` are taken to fill it in, as zod takes a `transform`.
- **Refuse, don't guess.** What JSON Schema can't say throws, naming the kind
  and the place in the document as a JSON Pointer, or with `unrepresentable:
  'any'` is `{}`, or a keyword left out of a `pipe`'s node:
  - a `bigint`, a `literal` of `undefined` or a `bigint`, and a `literal` or a
    `literals` value past the finite numbers
  - a `check`
  - a `transform` on the output side
  - a step after a `transform` on the input side, which reads what it gave
  - a step but a `uuid` after a `to_lower_case` on the input side and before
    one on the output side, which read another string than the document's
  - a step that asserts something of the string before a `to_integer` on the
    output side
  - an action outside a `pipe` or after a schema of another type
  - a `regex` with flags beyond `d` and `u`, or whose source is no pattern
    under the flag `u`, or means something else there
  - a bound that isn't finite or a length that isn't whole
  - a default that isn't JSON
  - a `tagged_union` option whose discriminator is no `literal` entry, since the
    tagged union picks it by a value its node doesn't say
  - a kind defined outside the library

  Refused in both modes, as mistakes of the schema's author:
  - an entry named like a member of `Object.prototype`
  - a schema that comes back to itself without reading into the value, which
    a validator would follow forever, as `to_schema_json` refuses it
  - metadata that isn't JSON
  - a metadata key that is a keyword of JSON Schema: one that asserts,
    applies a subschema, or is the document's structure, from `type` and
    `pattern` to `$ref`, `$defs`, and `$schema`, and those of older drafts
    and OpenAPI's `nullable` that some validators still apply in a 2020-12
    document, since each changes what the document accepts

  An annotation (`title`, `description`, `examples`, `default`,
  `deprecated`, `readOnly`, `writeOnly`, `$comment`, `contentMediaType`,
  `contentEncoding`) and every key of no keyword are copied.
- **The output side can refuse real output.** A `with_default` and a
  `with_default_fn` fill in their value as it is, so when the value doesn't
  match its schema the document refuses what the parse returns, and a
  `with_default_fn` whose `make` returns `undefined` leaves out a key the
  document requires. With `'any'`, so does an entry whose `transform` gives
  `undefined`, given its key or not, since the emitter takes a `transform` to
  give a value, as zod does. So does an entry the document requires, such as
  `pipe(string, own)` or `pipe(with_default(string, 'd'), own)`, when a kind
  defined outside the library gives `undefined` for a value it is handed.
- **`object_with_rest` drops an own `__proto__` key unread**, where the
  document's `additionalProperties` reads it, so an input whose `__proto__`
  `rest` refuses is taken by the parse and refused by the document.
- **The keywords of a `pipe` are of the one string**, so a step that reads
  another string than the document's is refused, or left out with `'any'`:
  after a `to_lower_case` on the input side, given the lowercase, as an
  `iso_datetime` there refuses every input's `T` and a `min_length(2)` takes
  `İ`, whose lowercase is two code units, and before one on the output side,
  given what the output is the lowercase of, as the `pattern` of
  `pipe(string, iso_datetime, to_lower_case)` would refuse its output. A
  `uuid` is written on both sides, its grammar taking both cases and the
  lowercase of what isn't one being none, so
  `brand(pipe(string, uuid, to_lower_case), 'Uuid')` is the document of a
  `uuid`.
- **A `to_integer` reads one string and gives another type.** On the output
  side it is an `integer` within the bounds after it, the least `0` with
  `unsigned`, as zod writes `z.coerce.number().int()`, with nothing of the
  string, its metadata included, and a step before it
  that asserts something of the string is refused, since it narrows the output
  in a way the document can't say, or left out with `'any'`: a `transform`
  or a `to_lower_case` there says nothing. On the input side the string's
  steps before it are written as for any string, and then one `pattern` of
  exactly the strings it reads within the bounds after it, folded in, as
  alternatives of digits a length at a time, after `\+?0*` and `-0*`, the
  `-` taking `0` when the range has it, since a `-0` reads as `0`, or `not: {}`
  when no integer is in the range. A bound with a fraction is the integer
  past it, and `integer` and `safe_integer` after it are no keyword. Its
  white space is the class of [formats.md](formats.md#integers) written out,
  not `\s`, so a validator of another engine reads the same set. No
  character lowercases into or out of what it reads, so a `to_lower_case`
  before it is written as if it weren't, which
  `src/test/json_schema.test.ts` holds over every code point. After it, a
  string's action is refused on both sides, as after any number, and a
  `check` as everywhere. On the input side a `transform` after it ends the
  pipe, as after any step, and the metadata of the steps after it, which are
  of the integer, is not copied there, nor its own `examples` and `default`,
  as for a `transform`.
- **`minLength` and `maxLength` count code points** in JSON Schema, where
  `min_length` and `max_length` count UTF-16 code units, so a validator
  reading the document takes a string of surrogate pairs this library
  refuses as too long, and refuses one it takes as too short. The keywords
  are written as zod writes them, whose own checks count code points.
- **A `pattern` is read under `u`** by a validator, where a `regex` without
  the flag reads its source by UTF-16 code units: `.` and a negated class
  match one astral character there and half of one here, so `/^.$/`, written
  as `^.$`, is taken by a validator for a character this library refuses. A
  source that is no pattern under `u`, such as `^\-$`, is refused, and so is
  one that is but matches other strings there than those astral ones: a
  `\u{`, `\p{`, or `\P{`, which without `u` is letters and braces or a
  quantifier, an `(?i:` group, which under `u` folds case by Unicode's
  tables, so `^(?i:k)$` matches the Kelvin sign there, and a surrogate,
  written or escaped, or an astral character, which under `u` a quantifier or
  a range takes whole: `^a😀?$` takes `a` under `u`, and without it `a`
  followed by the emoji's high surrogate. A plain `^😀$` is refused too.
- **A number too large for a double is a `number` to the document**, where
  `number` refuses it: `JSON.parse` reads `1e999` as `Infinity`, which JSON
  Schema has no word for, so a validator of the text takes what `is` refuses
  of the value parsed. Zod writes the same document and refuses the same
  value. The differential's inputs are JSON values, which hold no `Infinity`,
  so a case of its own pins this.

Where zod writes something else, this library:

- `uuid` and `iso_datetime` write this library's grammars as their `pattern`,
  see [formats.md](formats.md).
- a `with_default_fn` writes no `default`, since calling `make` to read one
  could do anything, and drops one the schema it holds wrote in the same node,
  which `make` replaces.
- `integer` writes `type: 'integer'`, where the nearest zod schema is a
  refined number, which zod writes as a `number`.
- a `pipe` that is the entry and starts with an `optional` leaves its key
  optional on the output side, since no step runs for a missing key, where zod
  requires what a `transform` after it gives.
- a `literal` or a `literals` value past the finite numbers is refused, or
  dropped with `'any'`, where zod writes `null`; a `bigint` value is dropped
  with `'any'`, where zod writes it as a number this library refuses.
- a `check` is refused, where zod leaves out a refinement.
- a `check` leaves its key optional with `'any'`, since it can take a missing
  key, where zod requires it.
- a `tagged_union` whose discriminator is written as other than a `const` is
  `anyOf`, since with `'any'` a `literal` of `undefined` is `{}`, and an option
  whose discriminator is no `literal` entry is kept, either of which more than
  one option can match, where zod writes `oneOf`, which refuses a value two
  options match.
- a `tagged_union` option whose discriminator is no `literal` entry is refused,
  since the tagged union never picks it, where zod, which does, writes it.
- an entry named like a member of `Object.prototype` is refused, since the
  library reads that entry through the prototype when the key is missing.
- a `with_default` of `undefined` writes no `default`, and leaves its key
  optional, where zod throws.
- a `union` entry that holds a default or a transform has its key required
  on the output side where its run gives a value for a missing key, and
  optional where it can leave the key out, where zod requires it by its
  options, and where zod's parse gives the key `undefined` or another
  option's value.
- a `regex` with flags other than `d` and `u` is refused, or dropped with
  `'any'`, where zod writes its source as though it had none.
- a bound that is not finite is refused, or dropped with `'any'`, where zod
  writes `null`.
- a `regex` whose source is no pattern under the flag `u`, or means
  something else there, is refused, or dropped with `'any'`, where zod writes
  it.
- a step after a `transform` is refused on the input side, or dropped with
  `'any'`, where zod drops it unsaid.
- a step but a `uuid` after a `to_lower_case` is refused on the input side,
  and one before it on the output side, or dropped with `'any'`, where zod
  writes its keyword of the one string.
- a metadata key that is a keyword of JSON Schema, but an annotation, is
  refused, where zod writes it over the keyword it writes there.
- an `id` of metadata is copied as any other key, where zod moves the node
  into `$defs` under that name and writes a `$ref` to it.
- a `keyed_record` of a finite key set writes no `required`, since it needs none
  of its keys, where zod's `record` of an enum or a literal requires every
  key, and its `partialRecord` writes what this library does.
- a `to_integer` writes on the input side the pattern of exactly the strings it
  reads within the bounds after it, where zod writes the string's node for a
  `z.coerce.number()` after a string and leaves the bounds out.
- a default of a `to_integer` is left out on the input side, since it is of the
  integer and not of the string read, as for a `transform`, where zod writes it
  on the string's node.
- a step that asserts something of the string before a `to_integer` is refused
  on the output side, or dropped with `'any'`, since the output can't be
  narrowed by it, where zod writes the integer alone.

## Compiling

`src/lib/compile.ts` compiles a schema to a function: `compile_guard` to what
`is` answers, `compile_parse` to what `parse` returns. It emits JavaScript
source and makes a function of it with `new Function`, so it is a module of
its own, by [rule 8](grading.md#rules). The interpreter is the oracle, and a
difference from it is a bug, but for what is declared
[at the end of this section](#what-may-differ-from-the-interpreter), where
they are listed in full.

- **It reads `kind` and `def`, once, at the compile.** A `lazy`'s function is
  called once. Nothing is written to a schema and nothing is kept on one: the
  caller holds the function. A schema held in more than one place, an
  object, an array, a record, a union, or a tagged union, is a function of its
  own, called from each, so the source grows with the schemas there are and
  not with the paths to them. A wrapper, a `pipe`, and an option of a
  `tagged_union` are written where they are held, so what one holds is held in
  each place that holds it.
- **Two modes.** A guard is straight-line tests that build no issue, and no
  context or output except where a subtree runs in place, a `memo_union` keeps
  its verdicts, or a step of a `pipe` makes the value the next step is given. A
  parse builds the output: the input itself where nothing under a schema can
  change a value, which is the guard's code for that subtree, and elsewhere a
  copy made only where a child's output differs by `Object.is`, as the
  library copies, see
  [Copy-on-write output](#copy-on-write-output).
- **Issues are never compiled.** A compiled parse of an input that fails calls
  `parse`, so the issues, their order, and the cap are the library's by
  construction, and no second copy of them can drift.
- **A copy is the library's.** An object's copy has the schema's keys in its
  order, a key the input lacks left out unless its entry gave a value, then
  for a `loose_object` the input's other own enumerable string keys, but
  `__proto__`. An array's is one `slice`. A `record`'s leaves an own `__proto__` key out. A
  `with_default` fills in its one value and a `with_default_fn` calls `make`.
  A copy is filled from the values its entries ran on, where the library
  reads the input a second time.
- **What it has no code for runs in place.** A schema of a kind defined
  outside the library, or of a library kind whose `def` is not what the kind
  holds, a schema wherever the kind holds one included, is run by its own
  `run`, and the code around it is compiled. It is handed the object and the
  key as the library hands them: always as the entry itself, and elsewhere
  when its `run` declares more than two parameters or it is reached through
  a `lazy`. A compiled parse does the same for a `keyed_record`, an
  `object_with_rest`, a `union` that may try an option again without its key,
  see [Missing keys](#missing-keys), and a `memo_union` that can change a
  value, so what it gives an object the input holds twice is the library's.
  The format tests and `to_integer` are reached by the action's own `run`
  too, so the module has no copy of a grammar.
- **A subtree run in place has a context.** When the schema holds a
  `memo_union`, or a schema of another kind, which could hold one, it is one
  context for a call, as a parse has one, since a `memo_union` keeps its memo
  by context, and it is probing where the library would be: everywhere in a
  guard, and in a parse inside a union's options. Any other schema runs its
  subtrees in one probing context of the module. The state of a call, that
  context and the verdicts kept, is the call's own: it is saved as the
  function is entered and put back as it is left, a throw included, so a
  compiled function called from a `check` it is running answers as `parse`
  does and leaves the outer call's state as it was. A schema with no such
  state has none of that code.
- **What the library walks in exponential time is refused.** A compiled
  parse of an input that fails is `parse`, and a subtree run in place is the
  library's `run`, so compiled code can't bound what the library doesn't, and
  the compiler doesn't look as though it did: it throws, naming the path, on
  - a `union` on a cycle, two or more options of which reach a cycle and
    could take the same array, or the same object unless a `literal` entry at
    one key, with a value of its own in each of those options, comes before
    every entry that reaches a cycle. That is the rule by which the Rust
    crate keeps a union's verdicts, `union_memoized` in `builder.rs`, see
    [rust.md](rust.md#two-evaluators), with the `literal` where it has it:
    the library runs an object's entries in their order and a probe stops at
    the first that fails, so at most one of those options gets past the key.
    Whether an option could take an array or an object is by its kind, looked
    through wrappers, a `lazy`, the first schema of a `pipe`, and the options
    of a `union`. The error says what to write instead: a `memo_union`, or,
    when each option is an object schema, a `tagged_union` or those `literal`
    entries first.
  - a `pipe` on a cycle, two or more steps of which reach a cycle, the hazard
    of [Unions and recursion](#unions-and-recursion) with no union. What to
    write instead: the `pipe` as the one option of a `memo_union`.

  A cycle is one a `lazy` closes, and one a `memo_union` is on is none: a
  `memo_union` is asked about a value once and then read back, so a walk doesn't
  come to it again and again, and an option that only reaches one reaches no
  cycle. So a `memo_union` is never refused, and neither is a `union` or a
  `pipe` that is on no cycle, which is asked about a value once whatever it
  reaches.
- **The rule refuses more than it must.** It reads kinds, and not what two
  options do with the same entry, so it refuses unions the library walks in
  good time: options that differ in what one entry holds, an array in one and
  an object in the other, when that entry comes before every entry that
  reaches a cycle, and options a `literal` first in each tells apart
  when an option is an object schema in a `pipe`, which no `literal` is
  looked for in. A `literal` is looked for in an `object`, a `loose_object`,
  and a `strip_object`, through a wrapper and a `lazy`, and nowhere else.
  Telling more apart is a second analysis of the schema, and a `memo_union`
  is one word.
- **What the compiler can't see is not refused.** A kind defined outside the
  library is run in place, and what it walks is its own. A function a `check`
  or a `transform` calls is the same. And a `union` given a `memo_union`'s own
  options array is told as one, see
  [Unions and recursion](#unions-and-recursion), so it is not refused, and
  its guard keeps verdicts. Its own `run` keeps nothing, and a compiled parse
  runs it wherever an option can change a value, on an input that matches or
  one that fails, and `parse` runs it for every input that fails: that is the
  library's walk, exponential in the depth when the options walk again. The
  bound below doesn't cover these three.
- **The bound of a schema that compiles**, as [rust.md](rust.md#two-evaluators)
  has the Rust side's: on an input that is a tree, the work is bounded by the
  size of the input times its depth, and a factor of the schema, in a guard,
  in a parse that matches, and in a parse that fails. It is never exponential
  in the depth. The depth is from what a `memo_union` doesn't keep: a
  recursive schema under no `memo_union`, read by an option of one, is walked
  again from every value the union is asked about, like the `M` of the form there.
  The factor of the schema grows with the unions and pipes on no cycle whose
  options or steps read the same value. On an input that holds one object in
  several places, a `union` walks it once for each place, as the library's
  does, and a `memo_union` has the library's bound: a walk for each object
  only when every recursive schema its options read is itself under a
  `memo_union`.
- **A `memo_union` keeps every verdict**, for the length of a call, from its
  first value, told by `is_memo_union`, see
  [Unions and recursion](#unions-and-recursion). The library's keeps them
  while it probes, so compiled code keeps a verdict the library computes
  again when a `memo_union` is not under a union. It costs a memo on each
  call of compiled code.
- **When compiled code runs out of stack the interpreter answers.** A schema
  that holds a `lazy`, a `memo_union`, a schema of a kind the compiler has no
  code for, or more than `COMPILE_MAX_DEPTH` schemas catches a `RangeError`,
  or Firefox's `InternalError`, at its root and calls `is` or `parse`, which
  throws its own when it runs out too. Where the interpreter only just fits in
  the stack that is left, `compile_guard` and `compile_parse` can still throw,
  as they call it from a frame of their own. The catch takes any error of
  those two, since the stack's can't be told from another, see
  [below](#what-may-differ-from-the-interpreter). Any other error is thrown
  as it is. A schema that holds none of those has no catch, and its compiled
  code throws when its frames don't fit in the stack that is left.
- **Emitted source is built only from safe parts.** A name the emitter
  makes is `_` and a counter, from one allocator, and a captured value is
  `c` and its index, so no two meet. A string of the schema's, a key or a
  literal, goes through `JSON.stringify`, with U+2028 and U+2029 escaped. A
  number or a bigint is printed once `typeof` says it is one. In compiled
  code a regex, a function, a default, and anything else is a captured value
  the code reads from an array, and never text.
- **When `new Function` throws an `EvalError`**, like under a content security
  policy without `unsafe-eval`, the functions returned call `is` and `parse`.
- **What else it refuses**: a value that is no schema where the compiler has
  to read one, the root and what a `lazy`'s function gives, and a schema
  past `COMPILE_MAX_DEPTH`, counted through every `lazy`, which is how a
  `lazy` with a new function at each level ends
  (`node = () => lazy(() => array(node()))`). The error names the path.

### A guard written as a module

`to_guard_source(schema, name)` returns the text of an ES module that exports
the guard, for a build to write to a file: the code `compile_guard` makes,
from the same emitter, with what that captures written out.

- **A captured value is written as text or refused.** A `regex` is
  `new RegExp` of its pattern and its flags, each a string through the rule a
  key goes through, so a pattern stays a pattern whatever it holds. The
  values of a long `literals` are a `Set` of literals. Anything else has no
  text, and the error names the kind and the path of the schema that holds
  it:
  - a function, which is a `check`, a `transform`, a `with_default_fn`, or a
    kind defined outside the library
  - a regex whose prototype isn't `RegExp.prototype` or with an own property
    past `lastIndex`, which can test as its pattern alone doesn't
  - a regex anywhere but a `regex`'s pattern
  - a default that is no primitive, when a later step of a `pipe` is given
    it, which the error says to write outside the `pipe`, like
    `with_default(pipe(schema, ...steps), value)`, whose guard reads no
    default
  - a schema a guard runs by its own `run`: a `keyed_record` or an
    `object_with_rest`, or a union handed its key or a `memo_union` that can
    change a value, when one is a step of a `pipe` or under one whose later
    step is given its output

  What `compile_guard` refuses is refused in the same words. A value is written
  once, where it is first met: so a regex that is a `regex`'s pattern and,
  later in the schema, a value of a `literal` or a `literals` is not refused
  there but read as the module's own regex, which no input is, and the guard
  refuses the regex `is` accepts.
- **The format actions are imported.** `uuid`, `iso_datetime`, and
  `to_integer` are grammars [formats.md](formats.md) holds to one copy, so a
  written module imports them from the library and calls their `run` with a
  probing context of its own, as compiled code does. The specifier is
  `@fuzdev/fuz_schema/schema.js` unless the caller gives another, and a
  module that uses none of the three imports nothing. They are written by
  `kind` and `def`: a schema that takes one of those names and a `run` of its
  own is written as the library's, where `compile_guard` runs the schema's.
  A regex is read through its own `source` and `flags`, so a `Proxy` of one
  that lies about them is written as it lies, where `is` tests the pattern
  behind it: a degenerate schema, see
  [declined.md](declined.md#degenerate-schemas).
- **The name is only what the guard is exported as.** It is an identifier of
  ASCII letters, digits, `_`, and `$`, and anything else is refused, and so
  is `then`, which makes a module a thenable that a dynamic `import` never
  settles. The function is named `_`, no name the emitter makes, and is
  exported under the one given, so a name the module uses, or a reserved word, shadows
  nothing, and `default` makes it the default export.
- **The text is JavaScript**, and starts with `// @ts-nocheck` and an
  `eslint-disable` comment, so a build can write it to a TypeScript file as
  it is. The guard takes any value and returns a boolean. A type predicate
  needs the schema's type, which the text can't name: cast the guard where
  you import it, to the input type `is` narrows to.
- **It has no interpreter behind it.** There is no catch at its root, so a
  written guard that runs out of stack throws the engine's error, and a
  `RangeError` a getter throws is thrown. Its frames hold a variable for each
  entry of an object, so when a recursive schema has an object of many
  entries it runs out of stack at a depth where `is` answers. A `memo_union`
  keeps its verdicts for the length of a call, as in compiled code. A regex
  is the module's own object: `regex` refuses a pattern with a `g` or `y`
  flag, and a schema of its kind written by hand that holds one keeps a
  `lastIndex` of the module's own.

### What may differ from the interpreter

- **How often a user's function runs.** A compiled parse of an input that
  fails has run the `check`s, `transform`s, and `make`s it reached before the
  failure, and `parse` runs them again, as `is` or `parse` does for a call
  that ran out of stack. A `RangeError`, or in Firefox an `InternalError`,
  thrown under a schema that has the catch, by a `check`, a `transform`, a
  `make`, or a getter, is taken for the stack's: the interpreter is asked,
  which runs the function again, so one
  that throws once and not again gets an answer from compiled code where
  `is` and `parse` throw. A compiled `memo_union` keeps its verdicts from
  its first value, where the library's keeps them only while it probes, so a
  `check` under one can run fewer times. A guard, compiled or written, tries
  no option of a `union` again: when a later option fills a missing key in,
  `is` runs each option before it that takes the object and the key once
  more, with neither, and a guard has its answer already. The verdict is the
  same, so only a function of such an option can tell, by how often it ran,
  or by throwing on the `undefined` it is run on there, where `is` throws and
  the guard answers. A compiled parse hands such a union to the library.
- **What is read of the input.** A parse that matches first reads each value
  of the input in the library's order: an object's entries in the schema's
  order, and a union's options in theirs. It reads less often. A copy is
  filled from the values its entries ran on, where the library reads the
  input a second time. Whether a key is present is asked only when the
  answer can change the result, and a copy asks it after the entries have
  run, where the library asks as it copies each key. A guard makes no copy, so it reads nothing only a
  copy reads: the keys of the input under a `strip_object` or a
  `loose_object`, and the items a `slice` reads. A parse that fails reads the
  input again, in `parse`. A getter or a `Proxy` can tell: one that gives
  another value at the second read can have a compiled parse accept what one
  `parse` refuses, and a `Proxy` that says a key is missing and gives a value
  for it has that key left out of a compiled copy, where the library's copy
  of a `pipe` that starts with an `optional` holds it as `undefined`, see
  [Missing keys](#missing-keys).
- **A `to_lower_case` whose output nothing reads.** A guard, compiled or
  written, leaves out a `to_lower_case` that ends a `pipe` after a `string`,
  where `is` runs it: on a string whose lowercase is longer than the engine's
  longest string, `is` throws a `RangeError` and the guard answers. A
  compiled parse runs it.
- **A schema that takes a library kind's name and a `run` of its own** is
  compiled as the library's kind, by its `kind` and `def`, as the Rust crate
  reads one, see [rust.md](rust.md#the-interchange-form). But a `uuid`, an
  `iso_datetime`, and a `to_integer` are run by the schema's `run`, which is
  handed the one probing context every compiled function shares: a `run` of
  one's own that writes to its context writes to that one.
- **When a `def` is read.** The library's `run`s hold what a factory was
  given as the schema was made, and compiled code reads the `def` as it is
  when the schema is compiled, so the values array of a `literals` added to in
  between is one set to `is` and another to the guard. Nothing writes to a
  schema after it is made, and a `def` written to is not guarded.
- **The depth at which an input runs the stack out.** Compiled code can
  answer an input so deep that the interpreter runs out of stack, since its
  frames are not the interpreter's. Where it runs out first, `compile_guard` and
  `compile_parse` ask the interpreter, and a written guard throws, see
  [A guard written as a module](#a-guard-written-as-a-module).

## Behavior that differs from Valibot and Zod

When Zod 4 and Valibot 1 agree on what a schema does with an input, this
library does the same, unless the difference is one of these. The rule is
held by `src/test/schema.conformance.test.ts`: it runs a matrix of schemas
and inputs through the three and fails on a difference that its table, in
`src/test/conformance_tables.ts`, doesn't declare, and on a declared one that
is no longer there. When the two disagree, the table records which this
library goes with. This list is that table in words: the test holds each
declared difference to its words here, and the bold leads of the list of
where the two disagree, below, to `SIDES_LEADS` in that file, both ways and
in order; what each says of the table's rows is written by hand. The differential,
`src/test/schema.differential.test.ts`, holds generated schemas and inputs to
the same table, see [testing.md](testing.md#the-differential).

Each entry that has a reason on record says it, as one of these:

- **by design**: what this library does is judged the better behavior, for
  what it buys
- **cost declined**: conforming would cost bytes or time, and where
- **not guarded**: the schema is a malformed one, which is not paid for

What the test compares is the verdict, the output, and the paths of the
issues. These it holds:

- Output is copy-on-write, where both always copy. By design: a value that
  matches and that nothing changes comes back as it is, so its parse
  allocates nothing beyond a fixed cost per parse, except for a new value a
  step makes, like `to_lower_case`'s, and what a `memo_union` keeps while
  probing. [Copy-on-write output](#copy-on-write-output) has what an input
  that comes back keeps, and what a copy is. The rows of it:
  - a key read through the prototype, which stays inherited
  - an enumerable key a `record` or `keyed_record` input inherits, which is
    still read through it
  - an own `__proto__` key, of a `loose_object` input and of an entry named so
  - an input that comes back still inherits an enumerable `__proto__` key,
    which both copies drop, of a `loose_object` and an `object_with_rest`. It
    follows from returning the input: `for..in` over the output sees it, and
    `Object.keys`, a spread, and `JSON.stringify` don't
  - an array's holes, and its own keys that are not items
  - an array copy's hole before the first item that changed, and its subclass:
    the copy is one `slice` of the whole length, where building it an item at
    a time regrows it
- `record` validates the value of an own `__proto__` key, and fails where it
  is refused, where both drop the key unread and pass, and a `union` with the
  record as an option goes on to the next, which keeps the key where it
  returns the input as it is. `keyed_record` runs its key schema on the key
  too, and fails where it is refused, so a `union` with it as an option goes
  on to the next, whose copy leaves the key out where both take the first. By design: every own
  key's value is validated, which is the stricter answer, and is what the
  Rust crate does, and every own key of a `keyed_record` is checked.
- Valibot and Zod need the key of every entry that isn't optional. Here a key
  is needed by an entry that refuses `undefined`, and by one that reaches an
  `unknown`, a `literal(undefined)`, or a `literals` with `undefined` among its
  values, see [Missing keys](#missing-keys). For the one other entry that
  accepts `undefined` a missing key is the `undefined` it reads as: a `check`
  that is the entry itself, or that another schema holds in one of those
  places, under a `nullable`, a `lazy`, or a `message`, as an option of a
  `union`, or at the start of a `pipe`.

  Cost declined: looking for the key takes a `run` of four parameters, on a
  kind whose `run` is called with two nearly everywhere, which measured
  slower on valid input for
  [`literal`](declined.md#literal-with-four-parameters) and for
  [`lazy`](declined.md#a-lazy-of-four-parameters-or-of-a-rest-parameter),
  and was not measured for `check`. A `check` can't choose its closure when
  it is made, as a `literal` does: what its function accepts isn't known
  until it is called.

  When both refuse the missing key, their refusal can hide a disagreement
  of theirs that the key would bring out, so this library's result is a row
  of its own, that of the side it is on there, each beside a `check` entry
  whose key is missing:

  - a `loose_object` with an unknown key named `constructor` or `prototype`,
    or one it inherits, comes back, and so does an `object_with_rest` with an
    own key named `constructor` or `prototype`, or one it inherits
  - a `record` keeps its own key named `constructor`
  - a `with_default` under an `optional`, and a `with_default` of
    `undefined`, leave a missing key out, the second also beside one that
    doesn't match its schema, which is filled in
  - a `with_default` whose schema gives `undefined` fills its value in, and
    keeps the `undefined` for a value given
  - a `pipe` that starts with a `with_default` of `undefined` runs its steps
    for a missing key
  - a `loose_object` keeps an own key named `constructor` beside a
    `with_default` it fills in as it is, and beside a `with_default` of
    `undefined` whose missing key it leaves out
  - a `pipe` that starts with an `optional` runs no step for a missing key
  - a check after an `object` with an unknown key is not run, and neither is
    one after an object whose `unknown` then a check that fails has its key
    missing, or whose `pipe` that starts with a `transform` and then fails
    does, the object alone or in an array
  - a `union` matches an object of a bare `check` and a `transform` whose
    keys are missing, bare or under a `union`, a `nullable`, or a `lazy`, as
    Zod's `transform` lets its key be missing
- a `pipe` that starts with a `with_default` or a `with_default_fn` and whose
  steps give `undefined` leaves a missing key out, where both write the key as
  `undefined`: as the entry itself, under a `message`, and as the first schema
  of another pipe, and with the default under a `message`.

  Cost declined: the object loops leave out a missing key whose entry gives
  `undefined`, and telling them that this one is written took bytes in the
  loop every object schema's bundle carries, or a loop swapped in when such
  a pipe is made, which slowed every object parse of the program, see
  [declined.md](declined.md#a-default-whose-steps-give-undefined-written-for-a-missing-key).
- a `with_default_fn` whose `make` returns `undefined` leaves a missing key
  out, as a `with_default` of `undefined` does, where both write the key as
  `undefined`: Valibot writes it for a function and not for a value.

  Cost declined: the object loops leave out a missing key whose entry gives
  `undefined`, as above.
- a `with_default` fills in the value it was given, the same on every parse,
  where Zod fills in a shallow copy of it and Valibot what its schema makes of
  it, which for an array or an object is a new one. By design: filling it in
  allocates nothing, and `with_default_fn(s, () => [])` makes a new one on
  each parse, see [Defaults](#defaults).
- A failed `union` reports one issue, at its own path. When only one option has
  the input's type at every depth and fails only a check inside, both report
  that option's issues at their paths: an object option whose entry's check
  fails is reported at the entry by both, and at the union here. By design:
  options are only probed, so one that fails builds no issue.
- A failed `union` of one option reports one issue too, at its own path,
  where both run the option as itself and report its issues at their paths:
  `union([object({a: string})])` given `{a: 1}` is reported at `a` by both,
  and at the union here. By design: a union reports its own issue whatever
  its count of options, and an option written alone reports its own.
- A `pipe` stops at its first failing step. A check after an object, an
  array, or a record one of whose entries or items fails only a check is not
  run, where both run it and report it too, at the container's path. By
  design: a step runs only on a value every step before it accepted.
- An option of a `tagged_union` whose discriminator is no `literal` is never
  picked, a `literals` or an `optional` of a `literal` among them, and the
  types don't refuse it, where Valibot's `variant` and Zod's
  `discriminatedUnion` take both. By design: the option is found in constant
  time, by a map of the literals, and options told apart by another schema
  are a `union`'s.
- A parse reports its first hundred failures as issues and counts the rest,
  where both report every one. By design: an issue's path is as long as the
  failing value is deep, so issues without a bound hold memory in the product of the
  input's size and its depth, see [Issues](#issues).
- `to_integer` reads Rust's integer grammar, where both read `Number`'s, as
  Zod's `z.coerce.number()` and Valibot's `toNumber` do, before a check of a
  safe integer. It refuses `''` and a string of white space, which both read
  as `0`, white space without `trim`, U+FEFF with it, an exponent, hex,
  binary, and octal, a fraction even of `0`, and a trailing `.`, and with
  `unsigned` a `-0`. It takes U+0085 with `trim`, which `Number` doesn't. By
  design: it reads what a consumer's Rust twin reads, see
  [formats.md](formats.md#integers), and `''` is no integer.
- `to_integer` gives `0` for a `-0`, where both give `-0`. By design: as Rust
  reads an integer, and as JSON writes one.

When the two agree only because two of their disagreements below cancel,
this library, on one side of each, differs from both. These follow from the
sides it is on:

- a `max_length` after an array too long that holds an item Zod refuses and
  Valibot takes reports the item, where both report the length: Zod checks
  the length first, and Valibot takes the item. The item is an infinity, an
  array where an object or a record is, or one with an own key named
  `constructor` or `prototype` whose value is wrong, or is itself such a
  length check after an array too long whose item is wrong, which reports
  that item.
- an own key named `constructor` or `prototype` of an `object_with_rest` or
  `record` input fails where Valibot refuses its value and Zod takes it, where
  both pass it, as Valibot leaves the key out unread: a `max_length` its
  string passes counting a surrogate pair as one, or a `with_default` whose
  schema gives `undefined` for a value given, then a check.
- a `union` that both take, by different options, fails where this library
  refuses each option with the one of the two that refuses it: an array
  whose string is too long counted in UTF-16 code units, as Valibot counts
  it and Zod doesn't, and the same array as a `record`, which Valibot takes
  and Zod refuses.
- a class instance given to a `record`, and an `object_with_rest` input that
  inherits a key, are read by their own keys, where Zod refuses the class
  instance and reads the inherited key. So a `union` with such an option of a
  default that doesn't match its schema takes the input with an `undefined`
  value, as a copy with the default, where both refuse it, as Valibot refuses
  the default. A check after the record reports an own key named `prototype`
  whose value is wrong, which Valibot leaves out unread, and an infinity,
  which Valibot's `number` takes, and a `union` with
  an option of such a record beside a bare `transform` whose key is missing
  takes the class instance. And an input that a
  `union`'s option with a rest takes comes back, still inheriting the key,
  where Zod takes a later option and Valibot copies it.
- a symbol key of a `record` input is left unread, where Zod refuses it and
  Valibot takes it. So a `union` with an option of such a record of a
  default that doesn't match its schema takes the input with an `undefined`
  value, as a copy with the default, where both refuse it, as Valibot
  refuses the default.

Where the two disagree, this library goes with:

- **Zod on a default that doesn't match its schema.** What a `with_default`
  holds and what a `with_default_fn` makes are filled in as they are, as in
  Zod, where Valibot runs them through the schema and refuses one that
  doesn't match it. So a `with_default_fn`'s `make` gives the value it
  returned, where Valibot's array schema copies it. By design: the default
  is the consumer's, and running it through the schema costs every parse
  that fills it in. A value given, and not filled in, whose schema gives
  `undefined` stays `undefined`, as in Valibot, where Zod fills the default
  in. Beside a `with_default` of `undefined`, whose missing key it leaves
  out as Valibot does, it goes with neither.
- **Zod on an optional key under another schema.** An `optional`, a
  `with_default`, or a `with_default_fn` under a `nullable`, a `lazy`, or a
  `union` lets the key be missing, as in Zod and not in Valibot. A
  `transform` that is the entry itself, or under a `nullable`, a `lazy`, or
  a `union`, lets the key be missing too, as Zod's does, and so does a
  `pipe` that starts with one. By design: a missing key is the `undefined` it
  reads as to every schema but those that need their key, so the object
  schemas look for no key to reach a verdict.
  When a `pipe` that starts with a `with_default` under one of them gives
  `undefined`, the key stays out, where Zod writes it.
- **Zod or neither on the options of a `union` before one that fills the key
  in.** When the option that matches a missing key gives a value, like a
  `with_default` or a `with_default_fn`, an option before it that needs its key is tried on the
  `undefined`, as in Zod, where Valibot needs the key: what it gives is kept,
  as in Zod. When that is `undefined` the key is left out, where Zod writes
  it. When the option that matches leaves the key `undefined`, like an
  `optional`, none is tried again and the key stays out, as in Zod
  where no option fills the key in and nothing follows the union: Zod tries
  the options before on the `undefined` when any option is a `with_default`,
  or when a `transform` follows the union, and keeps what they give, where
  this library leaves the key out. A union that fills the key in, inside
  another, gives that one `undefined` when an option before its default
  matches, and the outer tries none again, unlike the same options in one
  union. By design: the key is optional, and a key the input lacks is left
  out unless what the entry gives fills it in.
- **Valibot on the steps after an `optional`.** A `pipe` that starts with an
  `optional` lets the key be missing, as in both, and a step that fails then
  is not reported, as in both where no step is a `transform`. As the entry
  itself and under a `message` it runs no step and leaves the key out, as
  Valibot does, where Zod runs them on the `undefined`, keeps what a
  `transform` gives, and reports a step that fails beside one. By design: a
  key the input lacks is left out, and `with_default` is what fills one in.
- **Zod or Valibot on the steps after another schema that let the key
  through.** After a `nullable`, a `lazy`, or a `union` that reaches an
  `optional`, the steps run on the `undefined`: what a `transform` gives is
  kept, as in Zod, and a step that fails is reported, where Zod drops it and
  Valibot refuses the missing key. After a `with_default` whose value is
  `undefined` they run too, as in Zod, where Valibot leaves the key out.
- **Zod or Valibot on a `pipe` that starts with an `optional` under a
  `nullable`, a `lazy`, or a `union`.** Its steps run on the `undefined`, as
  they do after one of those: what a `transform` gives is kept, as in Zod,
  and a step that fails is reported, as Valibot refuses the key under each of
  those, where Zod drops it. As an option of a `union` beside an `optional`,
  what a `transform` gives is kept where Zod leaves the key out, which goes
  with neither. By design: those three hand it the object and the key and not
  the `1`, so it is a step of the schema that is the entry.
- **Zod on the entries of a `tagged_union` option whose discriminator is missing.**
  An option whose discriminator is `literal(undefined)` is selected by an
  input without the key, and refused for it by both. Its other entries run
  too, as in Zod, where Valibot stops at the discriminator.
- **Valibot on a default under an `optional`.** `optional(with_default(...))`
  and `optional(with_default_fn(...))` leave `undefined` and a missing key as
  they are, where Zod fills the default in, and so does an `optional` of a
  default under a `nullable` or a `lazy`. And a `with_default` whose value is
  `undefined` leaves a missing key out, where Zod writes it, whatever its
  schema reaches, another default among them. By design: wrappers compose
  in the order written, the outer `optional` answering `undefined` before
  the default inside it is asked.
- **Zod on an own key named `constructor` or `prototype`**, in an
  `object_with_rest`: Zod validates it with the rest schema, and Valibot
  leaves it out unread. By design: it is an own key, as any other.
- **Valibot on a key the input inherits**, in an `object_with_rest` copy:
  Zod validates and copies an enumerable one, and Valibot does neither, as
  here. **Neither on that key in an input that comes back**, through which
  it is still read, unvalidated. By design: `rest` is the schema of the
  input's own keys, as a `record`'s schema is.
- **Valibot on an unknown key the input inherits**, in a `loose_object` copy:
  Zod copies an enumerable one and Valibot doesn't, and here it is left out.
  Beside an entry whose missing key Zod lets through and Valibot refuses, the
  copy is neither's: Zod's entry in Valibot's copy.
  The copy otherwise has the keys Valibot's and Zod's loose objects give, in
  their order. By design: of the keys the schema doesn't name a copy takes
  the input's own, so no unknown key on a prototype becomes an own key of the
  output.
- **Neither on that key in a `loose_object` input that comes back.** It is
  still read through the input, which Valibot's copy doesn't allow, and is
  not an own key, as it is in Zod's. By design: the input comes back with its
  unknown keys never looked at, which is what makes `loose_object` the
  cheapest of the object schemas.
- **Zod on an unknown key named `constructor` or `prototype`**, in a
  `loose_object`: Valibot drops it and Zod keeps it, and here it is kept. By
  design: a loose object keeps its unknown keys, and leaves out only
  `__proto__`, the one whose assignment would set the prototype.
- **Valibot on an entry named `__proto__`.** Zod leaves it out of the output
  and reads nothing for it. Valibot and this library read and write it as any
  other key, so it sees `Object.prototype` when the input lacks the key, and
  writing it sets the output's prototype. Not guarded.
- **Zod on an array.** Valibot's object, record, variant, and
  `objectWithRest` schemas take an array as an object. Zod's refuse it, as
  these do, `keyed_record` among them. By design: an array is not an object.
- **Valibot on what a `record` or a `keyed_record` is given.** Zod refuses a
  class instance and a symbol key. Valibot takes both, as this library does,
  and leaves the symbol key out of its copy. By design, for consistency with
  the object schemas, which take any object that isn't an array, as Zod's own
  `object` does. Refusing would also read the prototype on every parse.
- **Valibot on a length check after an array whose item fails.** Zod checks
  the length of an array too long before its items and reports only that,
  and of one too short after them and reports both. Valibot reports the
  item, as here, where a `pipe` stops at its first failing step. An infinity
  among the items is an item that fails here, as it is Zod's, and one Valibot
  takes, so beside another item that fails this library reports both, with
  neither.
- **Valibot on a check after an object with an unknown key.** Valibot stops
  at the unknown key, as here, where a `pipe` stops at its first failing
  step. Zod runs the check and reports it beside the key.
- **Valibot on a check after an object whose `unknown` then a check that
  fails has its key missing.** Valibot refuses the key and stops, as here,
  where a `pipe` stops at its first failing step. Zod runs the entry's check
  on the `undefined`, and the check after the object.
- **Valibot on the length of a string.** `min_length` and `max_length` read
  `length`, which counts a surrogate pair as two, as Valibot's do, where
  Zod's count it as one.
- **Zod on an own key of a `record` or a `keyed_record` named `constructor`
  or `prototype`.** Valibot leaves it out unread, and Zod validates it, as
  here: every own key's value is validated.
- **Zod on a key a `keyed_record` refuses.** Zod reports the key and
  validates nothing more of it, as here: its value is not validated, a check after the
  record is not run, and a `union` with the record as an option reports the
  union's issue. Valibot validates the value too, runs the check, and reports
  the key's issue where the record is the one option of the input's type. By
  design: one issue for a key, and none for a value under a key already
  refused, which the key would be the path of.
- **Valibot on a key outside the finite keys of a `keyed_record`.** Zod
  reports every key outside an enum or a literal as one unknown key of the
  object, and Valibot each as the key schema's issue at the key, as here, an
  `invalid_key`. When the value under such a key is wrong too, Valibot
  reports it beside the key, and here the value of a key that failed is not
  read, which goes with neither. One named `constructor` or `prototype`
  Valibot leaves out unread, and here it is refused as any other, which goes
  with neither too. By
  design: every issue has a path to what is wrong, and every own key is
  checked.
- **Zod on the infinities.** `number` refuses `Infinity` and `-Infinity`, as
  Zod's does, where Valibot's takes them. By design: a JSON text carries one
  through a plain `number` as a number too large for a double, which
  `JSON.parse` reads `1e999` as, and `JSON.stringify` writes it back as
  `null`. A `literal` or a `literals` of an infinity still matches it, as in
  both, and a bound may be one.
- **Zod on a UUID's version and variant.** `uuid` refuses a version outside
  1 to 8 and a variant outside the RFC's, as Zod's does, where Valibot's takes
  any hex digit there.
- **Valibot on the max UUID in uppercase.** `uuid` takes the max UUID in any
  case, as Valibot's does, where Zod's takes it in lowercase alone. By design:
  hex digits of either case are the same UUID.
- **Valibot on a fraction of a second past 9 digits.** `iso_datetime` refuses
  one, as Valibot's does, where Zod's takes any length.
- **Zod on an offset, a space for the `T`, and a day the month doesn't
  have.** `iso_datetime` refuses each, as Zod's default does, where Valibot's
  takes them, an offset with or without its colon or minutes and after a
  space or not. By design: the value is a UTC timestamp a consumer can parse
  as it is. [formats.md](formats.md) says what decides each of these.

These the test doesn't see, since they are in the count of the issues, in
the API, or in the names:

- An unknown key is one issue each, at the key. Zod reports every unknown
  key of an object in one issue at the object, and Valibot the first alone.
  By design: every issue is the same five fields with a path to what is
  wrong, where one issue for all of them needs a list of keys on the issue,
  and reporting the first hides the rest.
- A `keyed_record` of a finite key set, like a `literals` or a `literal`, needs
  none of its keys, as Valibot's `record` of a `picklist` and Zod's
  `partialRecord` do, where Zod's `record` of an enum or a literal needs every
  key. The test compares it with `partialRecord`, and only
  `src/test/json_schema.conformance.test.ts` holds it beside Zod's `record`
  of an enum, by the `required` that one writes. By design: a record whose
  every key is needed is an `object` whose entries hold one schema, which
  says so. A key it refuses is an issue of kind `invalid_key`, as Zod's code
  names it, where Valibot reports the key schema's issue with the key as the
  path's origin.
- `integer` takes an integer past the safe ones, as Valibot's `integer`
  does. Zod's `int` is `safe_integer`, and Zod has no built-in check of an
  integer of any size, so the test compares `integer` with Zod's `number`
  refined by `Number.isInteger`. By design: it is an integer, and
  `safe_integer` is the opt-in for the stricter claim.
- `object` rejects unknown keys, where Valibot's and Zod's `object` drop them.
  Dropping is `strip_object`, and keeping is `loose_object`. The test
  compares each with the other libraries' schema that does the same. By
  design: rejecting is the safe default, so it has the default name.
- `tagged_union` dispatches by map; its options need a `literal` discriminator.
  Of two options with one value the later is picked, where Zod throws on its
  first parse and Valibot tries both, which no case of the matrix has.
  What it does with an input is in the matrix: what both do, but Zod's on an
  array and on the entries of an option whose discriminator is missing, see
  above.
  By design: the option is found in constant time.
- `memo_union` gives back what it kept for an object it is probed with
  again, so a `transform` under it runs fewer times than under Valibot's
  `union`, or Zod's, which differ from each other in that count, and an
  object the input holds twice gets one output object in both places, where
  Valibot's gives two, and Zod's one only when the output is the copy of an
  object or array schema, which keep a memo in a recursive schema. Verdicts, outputs as values, and issues are the union's,
  which the matrix holds. By design: it is opt-in, for a recursive union
  that is otherwise exponential.
- A `message` function is handed a copy of the issue and the value the
  wrapped schema was given, with the issue's path relative to that value.
  Valibot's is handed the value that failed as `issue.input`, with no path
  yet. Zod's `error` is handed the value that failed as `input`, with the
  whole path, and is called for its own schema's issues and checks, not a
  child's. So for a child's issue Valibot hands the child and Zod's is not
  called, and for a step that fails both hand that step's input, where this
  library hands the wrapped value, from which `get_issue_value(issue, value)`
  finds the child's. By design: an issue holds no value.
- `parse` returns a result and does not throw; the throwing form is `parse_or_throw`.
  Code ported from Valibot or Zod that calls `parse` expecting a throw will get a result
  object instead, which TypeScript catches in typed code and nothing catches in untyped code.
- A check after a check that failed is not run, where Valibot and Zod run
  it and report it too: `pipe(string, min_length(5), regex(/x/))` given
  `'ab'` is one issue here and two in both. The test compares the issues'
  paths and not their count, so it holds only the case above, of a check
  after a container. By design: a step runs only on a value every step
  before it accepted.

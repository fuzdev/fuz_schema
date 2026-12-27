# fuz_schema

> performance-focused schema library for JS

fuz_schema (`@fuzdev/fuz_schema`, [schema.fuz.dev](https://schema.fuz.dev/))
is a schema validation library, pre-1.0, with an API that still changes. It
takes Valibot's strategy and pushes it on bundle size, startup, memory, and
speed with simpler internals. Its case is measured: the README's claims are
held by a test to the published benchmark run, `results/latest.json`.

The library is `src/lib/`. The rest of the repo is its benchmarks
(`src/benchmarks/`), a docs site (`src/routes/`), and a Rust workspace
(`crates/`) whose crates are the library's Rust side.

Conventions and standing rules: the
[fuz-stack skill](https://docs.fuz.dev/skills/fuz-stack).

```bash
gro check     # typecheck, test, format check (run before committing)
```

It doesn't cover:

- linting and the site's build, which CI adds with `--lint` and `--build`
- the Rust side, whose commands are in [Rust workspace](#rust-workspace)
- the differential and the generated JSON fixtures past their fixed seeds
  (`npm run differential`, `npm run fixtures:deep`), and the mutants
  (`npm run mutate`), see `docs/testing.md` and `docs/rust.md`

## What to read

- **Changing `src/lib/`**: `docs/design.md`, the internals and why: the one
  shape, the context and probe mode, copy-on-write and what it gives up,
  issues and messages, the types of the schemas, metadata, JSON Schema, the
  compiler
- **Before trying a trade of speed, size, or memory**: `docs/declined.md`,
  trades that were built, measured, and not taken: what each gave and cost,
  why it was declined, and what would reopen it
- **Keeping a change to `schema.ts`**: `docs/grading.md`, `npm run grade` and
  the rules a change is accepted by
- **Tests**: `docs/testing.md`, what holds the library to more than its own
  examples: conformance, the differential, the JSON fixtures, the compiler
  against the interpreter, and mutants
- **`uuid`, `iso_datetime`, `to_integer`, or a new format**:
  `docs/formats.md`, the grammars of the format tests and of `to_integer`,
  what decides one where zod and valibot disagree, and how a grammar is held
- **Benchmarks, or the site's page of them**: `docs/benchmarks.md`, what every
  benchmark measures and how, how far to trust each number, and how to extend
  them
- **Taking, publishing, or rendering a benchmark run**: `results/README.md`
- **`crates/`, `schema_json.ts`, or a JSON fixture**: `docs/rust.md`, the Rust
  side: the model, the interchange form, the two evaluators, the issues, the
  declared divergences, what is refused, the fixtures, and the wasm build
- **The API as a consumer sees it**: `README.md`

Keep them in step with the code. They describe what is, and stay short. The
README's comparative claims are rows of `src/test/readme_claims.ts`, each a
predicate over a results file, held to `results/latest.json`
(`results/README.md` § Publishing a run), and its blocks marked
`<!-- recipe: <name> -->` are held to `src/test/readme_recipes.test.ts`.

## Generated files

Committed, never hand-edited, and each with a test in `src/test/` that fails
when it is stale:

| File | Regenerate with | Test |
|---|---|---|
| `expected.json` of each group, `contract.json`, and `union_bounds.json`, in `src/test/fixtures/json/`, after changing a `fixture.ts`, a constant, or a shape | `gro task src/test/fixtures/json/update.task.ts` | `json.fixtures.test.ts` |
| `src/benchmarks/sizes.json` | `gro task src/benchmarks/update_sizes.task.ts` | `sizes.test.ts` |
| `src/test/differential_sides.json` | `gro task --allow-write=src/test src/test/update_differential_sides.task.ts` | `schema.differential.test.ts` |
| `src/test/fixtures/results/fixture_run.json` | `gro task src/test/fixtures/results/update.task.ts` | `results_schema.test.ts` |

## Invariants

Easy to break from a change elsewhere, some without a test noticing:

### Schemas, issues, and the context

- **Every schema is exactly `{kind, def, run}`, in that key order.** A fourth
  field or another order gives it a second hidden class. Kind-specific data
  goes in `def`.
- **Nothing writes to a schema after it is made**, a `lazy` included: it keeps
  the schema it got in a closure. A write to one schema's `run` makes that
  field mutable for every schema, and slows parses the engine had folded,
  which `npm run grade` shows only in its `apart` regime.
  `src/test/schema.shape.test.ts` asks the engine for both: one map, and no
  field written to. A new export of `schema.ts` gets a sample in
  `shape_test_helpers.ts`, or its name in `SHAPE_NOT_SCHEMAS` there if it
  makes no schema, and the test fails without one of the two.
- **Every issue is exactly `{kind, expected, received, path, message}`, built
  by `fail`.** It never holds the value that failed, or anything else of the
  input but the keys in `path` and what a `message` function writes into its
  text. Past `fail` its `path` grows by the keys a container or a `check_at`
  adds and is reversed as `parse` returns it, `message` sets its `message`,
  and `keyed_record` sets the `kind` of the first issue its key schema
  reported to `invalid_key`.
- **Outside probe mode `ctx.issues.length` is `Math.min(ctx.fails, 100)`.**
  Past the hundredth failure `fail` counts and builds no issue, a cap that is
  fixed and silent in `parse`'s result, and `MAX_ISSUES` in the Rust crate.
  `issues` is `undefined` while `fails` is `0`. Report failure only through
  `fail`, and restore `fails` after probing.
- **In probe mode nothing touches `ctx.issues`**, and containers return at
  their first failed child.
- **The input is never mutated**, `object` never accepts an input with unknown
  keys, and `strip_object` never returns one. An unknown key to those two is
  an enumerable string key the schema doesn't name, own or inherited: a symbol
  key and a non-enumerable key are not looked at.

### Missing keys

- **The object loops hand an entry the object, its key, and `1`**, as the
  third, fourth, and fifth argument of `run`, and leave whether a missing key
  fails to it. A schema that accepts `undefined` and should refuse a missing
  key checks the object itself, as `unknown` does. `nullable`, `union`, `pipe`
  to its first schema, and `message` pass the object and the key on only to a
  `run` whose `length` is past two or to a schema of kind `'lazy'`, tested
  once when each is made, so a `run` that reads them declares them as plain
  parameters. Each is two closures, one for either answer: a single `run` of
  four parameters measured slower. A `lazy` declares two parameters and passes
  on the object and the key when it is called with more, by the length of its
  `arguments`. A schema that calls what it holds with two arguments, as every
  other does, lets a missing key through to it as `undefined`.
- **The `1` says the schema is the entry itself.** Only `message` passes it
  on, with the object and the key, and only the closure of a `pipe` that
  starts with an `optional` reads it. `nullable`, `lazy`, `union`, and a
  `pipe` to its first schema don't pass it, so what they hold is a step of the
  entry and not the entry.
- **A `pipe` that starts with an `optional` runs no step for a key that is
  missing**, where it is handed the `1`, and the key stays out of a copy
  started before it: it gives `undefined`, never the value it was handed.
  Where it starts the copy, which only a `Proxy` that says the key is missing
  and gives a value for it makes it do, the copy holds the key as
  `undefined`. It is a third
  closure, chosen when the pipe is made by the kind of the schema it starts
  with, through every pipe that is its first schema, and it runs the steps
  in a loop of its own, as the closure of two does. Without the `1`, under a
  `nullable`, a `lazy`, or a `union`, its steps run on the `undefined`, as
  they do after any of those that reaches an `optional`, which keeps a step
  that fails there reported, as Valibot refuses the missing key there, where
  Zod reports a step only after a `transform` and otherwise drops it.
- **A `union` whose option fills a missing key in tries the options before it
  again**, without the object and the key, and the first that matches is the
  union's: the key is optional, and the `undefined` it reads as. That is when
  the first option that matches a missing key gives anything but `undefined`;
  one that gives `undefined`, as an `optional` does, is the union's, and none
  is tried again. Only an option before it that takes the object and the key,
  by that test, is run again, and never the one that matched. So an option
  that takes them and fails for a reason other than the key, before one that
  fills the key in, runs twice in one parse, and a `transform` in it that the
  first run reached with it, once more for each enclosing union that tries it
  again: only a `transform`, a `check`, or a `with_default_fn`'s `make`
  with a side effect can tell.

### `memo_union`

- **`memo_union` runs as `union` does, apart from its memo.** Its `run` has
  `union`'s `length`, two closures chosen when it is made, so whatever holds
  it passes the object and the key as it would to a `union`. It keeps a value
  only while probing and only for an object or array, in a `WeakMap` per
  context held in its closure, and a kept failure adds one to `ctx.fails` as
  `fail` does in probe mode. A memo read anywhere else, or kept outside probe
  mode, gives an answer `union` wouldn't.
- **A `memo_union` is told by its `def`.** `memo_union` adds its options array
  to a `WeakSet` on `globalThis` under
  `Symbol.for('@fuzdev/fuz_schema/memo_union')`, which `is_memo_union` reads,
  so the schema stays its three fields. The set's shape is a contract between
  versions, as the metadata registry's is. `flavor`, `brand`, `meta`, and
  `message` keep the `def`, so each of them around a `memo_union` is told. A
  wrapper that comes to copy a schema with another `def` array hides a
  `memo_union` from `compile.ts`, which then takes it for a `union` and may
  refuse it. A `union` that holds a `memo_union`'s own array is told as one
  and is not refused: its guard keeps verdicts, and its own `run`, which a
  parse runs where an option can change a value or the input fails, keeps
  nothing, so the bound is not held for it, see `docs/design.md` § Compiling.

### Exports and types

- **Every kind has an entry in `SchemaDefs`** saying what its `def` holds. The
  types don't force a new kind to be added there. Once it is, they force its
  cases in `json_schema.ts` and a row in each of the tests' tables of kinds.
  They don't force `transforms` in `json_schema.ts`, which needs a case for a
  kind that changes its value or holds a schema. `compile.ts` runs a kind it
  has no case for in place.
- **A new kind is also added by hand where no type asks for it**: in
  `src/test/`, `COMPILE_HAND_SCHEMAS` in `compile_test_helpers.ts`, the kinds
  `compile.emit.test.ts` lists as written, the tables of
  `compile.refusal.test.ts`, `DIFFERENTIAL_KINDS` in
  `differential_generate.ts`, `CONFORMANCE_CASES` in `conformance_cases.ts`,
  the cases of `schema.fresh_input.test.ts`, `mutants.ts`, and `AROUND` in
  `shape_test_helpers.ts` for one that holds a schema; and the sets of kinds
  in `schema_json.ts` for one the crate carries.
- **Every factory carries `// @__NO_SIDE_EFFECTS__`**, so an unused schema
  definition is dropped by the bundler. `src/test/schema.invariants.test.ts`
  fails on a factory of `schema.ts` or `meta.ts` without it.
- **Every schema's factory or constant but `pipe` returns an interface named
  for it**, `ObjectSchema<T>` and the rest, whose type arguments are only what
  it was given, extending `Schema` with the output and input it computes. A
  plain `Schema<…>` would have every declaration a consumer emits that holds
  it write that output and input out, again at each level. `pipe` returns a
  `PipeSchema` of the output its steps compute, which a declaration writes
  out, and an action a `SchemaAction` or `SchemaRefinement`.
  `src/test/schema.emit.test.ts` reads the declared type of every export of
  `schema.ts` and `meta.ts` that is or returns a schema, and fails on one
  outside those.
- **Some types are exported only so consumers' emitted declarations can name
  them**, and their comments say so. Unexporting one fails a consumer's
  declaration emit, or writes the type out in place.
- **`~types`, `~accepts`, and `~refines` exist only in the types.** No schema
  carries any of these keys at runtime. `docs/design.md` § Actions in a pipe
  says how a `pipe` reads them. The overloads of a wrapper typed as the schema
  it holds go in this order. First, where it keeps the output (`message`,
  `meta`), one for a refinement, or a refinement under it is not one. Then, in
  those and in `brand` and `flavor`, one for an action, or an action under it
  is not typed from the step before it. Last, one for any other schema. Only
  an action whose `run` returns the value it is given is a `SchemaRefinement`.

The flat namespace is enforced: `svelte_docinfo({onDuplicates: 'throw'})` in
`vite.config.ts` fails the build when two modules in `src/lib/` export the
same name.

### Costs and guarantees

- **Costs are opt-in.** A feature not every consumer needs is a separate
  export or module the core path doesn't reach. It should take that shape
  before it adds a field to an issue, a schema, or the context, or a branch to
  a `run`.
- **`schema.ts` imports nothing.** `npm run grade` copies each version of that
  one file and loads the copy, which an import of a sibling would break. No
  test holds this.
- **`loose_object` and `keyed_record` have loops of their own, and so does
  `object_with_rest` for the keys it doesn't name.** Folding `loose_object`'s
  into the shared one put its bytes in every bundle that uses any object
  schema.
- **A guarantee is kept whole or refused.** Code that can't keep a bound or a
  verdict the interpreter has throws, or hands the work to the interpreter
  where that is as safe: it does not do part of it faster. `compile.ts`
  refuses a `union` it can't bound for that reason. Hostile input is what a
  remote party can write, as JSON is, and is guarded against an ordinary
  schema ahead of speed and size; a schema whose author had to write what no
  schema needs is not, see `docs/declined.md` § Degenerate schemas.
- **A difference from zod and valibot where they agree is declared**, in the
  tables of `src/test/conformance_tables.ts` and in `docs/design.md`, which
  say the same. The conformance test finds one that isn't, and one that is
  declared and gone, and the differential one in generated cases. One nobody
  has ruled on can wait in the table as `undecided`: it passes, and the test
  prints it on every run. Don't leave one there. A new behavior gets a case in
  the matrix. A difference that is a combination of recorded behaviors is a
  declared row too, with its case. A rule of the differential, in
  `differential_rules.ts`, is of a declared row and allows only what that row
  says this library does, see `docs/testing.md` § The differential. Where zod
  and valibot disagree on a generated case of the fixed seeds,
  `src/test/differential_sides.json` holds whose side this library was on: a
  change that moves a case fails the test, and the diff of the file
  regenerated is read as the diff of `sizes.json` is.
- **The library has no dependencies.** The comparison libraries and the
  bundler are devDependencies, for the benchmarks and the tests.
  `src/test/schema.invariants.test.ts` fails on a `dependencies`,
  `peerDependencies`, or `optionalDependencies`, and on a built-in newer than
  the README names.
- **The package declares no `engines`.** The repo's own scripts and tests need
  a newer Node than the library does, the one `devEngines` says and CI runs.
  On an older one, like 24.14, `schema.shape.test.ts` can't read what the
  engine prints, and fails as though something wrote to a schema.

### The compiler

- **The interpreter is the oracle of `compile.ts`.** `compile_guard` gives
  `is`'s verdict and `compile_parse` gives `parse`'s result: the same output,
  the input itself exactly where the interpreter's is, and the interpreter's
  issues, which compiled code never builds. A change to what a `run` in
  `schema.ts` accepts, copies, or passes on is a change to `compile.ts`, as it
  is to `walk.rs`, and `src/test/compile.differential.test.ts` is where it
  shows. What may differ is declared in `docs/design.md`, under Compiling,
  which has the one list of it.
- **`compile.ts` refuses what the library walks in exponential time**: a
  `pipe` on a cycle, two or more steps of which reach a cycle, and a `union`
  on a cycle, two or more options of which reach a cycle and could take the
  same array or object, not told apart first by a `literal`. For a plain
  `union` the rule is the Rust crate's too, `union_memoized` and `told_apart`
  in `builder.rs`. It is written twice, and the rows of
  `src/test/fixtures/json/union_bounds.json` hold each side to the other, so a
  change to either is made to both. A failed parse and a subtree run in place
  are the library's walk, so nothing compiled bounds them: a change that lets
  such a schema compile breaks the bound the docs give. A cycle a `memo_union`
  is on counts as none. `compile.bounds.test.ts` holds what compiles to the
  bound by counted work, and a new kind that runs schemas on one value, as
  `union` and `pipe` do, gets the rule and a row in its grammar.
  `compile.refusal.test.ts` has a shape for every condition of the rule, and
  `mutants.ts` a mutant that drops each: a kind added to the walk that finds a
  cycle, to what could take an array or an object, or to what tells options
  apart gets both.
- **`compile.ts` reads a schema and never writes to one.** It reads `kind` and
  `def`, calls a `lazy`'s function once, and calls a `run` only for a subtree
  it runs in place. A `union`'s and a `pipe`'s `def` is the schema's own
  array: a walk that uses one as a work list empties the schema.
  `compile.source.test.ts` compiles schemas frozen to their last `def`.
- **Emitted source is built only from safe parts**, which the comment of
  `to_source` in `compile.ts` lists. A string of the schema's goes through
  `quote`, a number or a bigint is printed once `typeof` says it is one, and
  anything else is a captured value. A new place that writes schema data into
  source goes through one of those, and gets a row in the hostile cases of
  `compile.source.test.ts`. No table of the emitter is a plain object keyed by
  schema data, an entry's name among it: a `Map`.
- **In a written module a captured value is text or it is refused.**
  `to_guard_source` shares the emitter, and writes what the emitter captures:
  a `regex`'s pattern by its source and flags through `quote`, the emitter's
  own `Set` by its literals, and a `uuid`, an `iso_datetime`, and a
  `to_integer` as an import from the library, never as a copy of a grammar. A
  new thing the emitter captures gets a text there or the refusal, and a
  hostile case in `compile.emit.test.ts`. What only a module needs stays in
  `to_guard_source`, so a bundle with `compile_guard` alone drops it. Two
  things are in the emitter all the same, and run only for a module: the text
  of that `Set`, and the call that hands a captured value over.
- **The state of a compiled call is saved at entry and put back at exit**, a
  throw included, where a schema has any: the verdicts a `memo_union` keeps
  and the context of a subtree run in place. A new variable a call writes to
  beside the functions goes through `state`, or an inner call from a `check`
  leaves the outer one's wrong.

## Working on the library

Grade a change to `schema.ts` before keeping it: `npm run grade`, then read
the verdict against `docs/grading.md`. It compares that one file with its
baseline and no other module of `src/lib/`: the byte cost of a change to one
of those is in the diff of `sizes.json`. Add a case to
`src/benchmarks/cases.ts` first when the change targets a path no case
isolates.

A change's diff of `src/benchmarks/sizes.json` is its byte cost across the
library, every export, last in and alone, and not only the scenarios:
regenerate it with the change, and read the diff. Say what the change is for
with `--class` (`speed`, the default, `correctness`, `security`, or
`feature`), which prices its bytes.

- **Measure before stating.** What the engine allocates, inlines, or folds is
  measured before it is said, in a comment, a doc, or a proposal.
- **The grader's two versions share a process in `matrix` and `alone`**, so
  those can't see a cost one of them puts on both through the engine's state:
  a write to a schema, or a field added to one. The `apart` regime holds a
  version to a process and is where such a cost shows, on cases named with
  `--apart` when the default few don't take its path.
- **Read the grade's lists with its verdict lines**: what allocates more, what
  retains more in total, the figures per further schema rule 9 prices, and the
  cases marked. Read every regime.
- **A declined trade gets an entry in `docs/declined.md`**, with its numbers.
- **A change a consumer sees gets a changeset**, in the house style of
  `.changeset/README.md`.

## Working on the benchmarks

`src/benchmarks/*.ts` runs from source, with no build step of its own.
`npm run benchmark:types` and `npm run benchmark:coldstart` read the library's
build, so run `gro build` before them. Node's type stripping runs most of it,
and Gro's loader runs the scripts that `package.json` starts with `gro run`,
and the two load the same shared modules. That means erasable syntax only,
imports with explicit `.ts` extensions that Node resolves on its own (relative
paths, packages, `#lib/*`), and `import type` for types.

- **The library imports nothing of the benchmarks or the site.** Of the
  benchmarks the site imports only the results schema: its types anywhere, and
  the module itself only in a `.server.ts` file.
  `src/test/site_imports.test.ts` holds both.
- **A rename of a factory or a constant of `schema.ts` goes in
  `renamed_exports.ts` too.** It gives an older version of the library the
  current names. The code that builds schemas for both versions of a grade
  goes through it, so a baseline from before a rename can still be graded.
- **Every reader of a results file goes through `parse_benchmark_results`**,
  in `results_schema.ts`, so a malformed file fails the run or the build.
- **A generated process module holds nothing of the harness** but what cancels
  between the readings a figure is taken from, as an export's `PROGRAM` does
  in `heap.ts`. The bare baseline is that module with no library, and is what
  gets subtracted.

Easy to break in the grader without a test noticing, see `docs/grading.md` §
How it measures: an instance shares no function with another, every instance
gets the same checks and the same time, in the same way, each cycling through
copies of its input (`inputs.ts`) as every other does, and a case allocates
more only where both of the graded version's instances say so. For `apart`: a
process holds no module of the other version, its program runs through an
instance that is not timed, and a process does the same whichever version it
holds.

## Rust workspace

Do not use Gro for the Rust side — run cargo directly:

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --check
RUSTDOCFLAGS="-D warnings" cargo doc --workspace --no-deps --all-features --document-private-items
```

`crates/fuz_schema` is the Rust side of the library: its schema model, whether
a JSON text matches a schema, and the issues of one that doesn't. It builds no
output. `docs/rust.md` describes it. Neither crate is published, and the
library uses neither.

`crates/fuz_schema_wasm` is that crate behind wasm-bindgen: one class,
`CompiledSchema`, whose verdicts are booleans. The crate compiles natively,
so the cargo commands above cover it, and it has no Rust tests: the pre-checks
of `npm run benchmark:wasm` run the fixtures through it.

Easy to break from a change elsewhere, some without a test noticing:

- **The TypeScript library is the oracle.** `matches_json_exact` gives its
  verdict on every text the crate's parser reads. `matches_json` may be
  stricter and is never looser.
- **Issues are the library's, in its order.** `validate_json` reports what
  `parse` does: each kind, `expected` text, received type, and path. A change
  to what a `run` passes `fail` in `schema.ts` is a change to `walk.rs`.
- **Which entries need their key is the library's.** `Value::Undefined` is a
  missing key and nothing else. `walk.rs` fails an `unknown` given one, as a
  `MissingKey`, wherever an entry reaches it, and the builder's `required` is
  the entries the walker refuses it for. A schema in `schema.ts` that starts
  to read the object its `run` is handed, or to pass it on or stop passing it
  on, is a change to `walk.rs`.
- **A verdict of `walk::run` is a function of the node and the value.** A
  union with two options that could take the same array or object and reach a
  cycle, not told apart first by a `literal`, keeps its verdicts on those by
  address, see `docs/rust.md`, and reads them back. A walker that comes to
  read anything else, an object and a key passed down, a count, or which
  report it has, makes a kept verdict wrong where it differs. A memo lives as
  long as one tree, and the stream's for one walk of what it read into a tree.
  `memo_check.rs` holds every fixture's verdicts and issues to those with the
  memo off, but for the texts too slow without it, which it prints.
- **A difference is declared, not skipped.** It is a flag on a fixture case,
  and `tests/fixtures.rs` asserts the declared behavior.
- **Refuse, don't guess.** What the crate can't carry across is a
  `SchemaBuildError` at build or load, and `to_schema_json` throws on the
  same. A refusal added to one side is added to the other. One a document can
  express gets a row in `src/test/fixtures/json/refusals.ts`: generating
  `contract.json` fails if `to_schema_json` writes its schema or refuses it
  for another reason, and `tests/fixtures.rs` if the crate loads its document
  or refuses it as another kind.
- **A schema that serializes loads.** `to_schema_json` also throws on what the
  crate's parser won't read of the document itself.
- **Errors are hand-written enums** with `Display` and `Error` impls, in the
  shape thiserror derives. The crate's dependencies are serde and serde_json.
- **serde_json's `arbitrary_precision` must be off** in any build the crate is
  part of. Under it a number arrives as a map, and `build` makes no schema.
- **`matches_json` buffers only what it must.** A `union` given an array or
  object streams into its one candidate option. A change to which options are
  candidates can make it looser than the oracle.
- **`wasm-bindgen` is pinned to an exact version**, the one the wasm-bindgen
  CLI that wasm-pack runs has. It is the wasm crate's only dependency beyond
  the Rust side.
- **The wasm carries the verdicts and not the issues.** Nothing
  `Schema::from_json`, `SchemaBuilder::build`, or a verdict reaches may reach
  an issue's text (`expected`, `js::number_to_string`, `js::quote`) or format
  an `f64`, which brings core's float formatting into the wasm. A union's
  `expected` text is written at its first failure, never at `build`. CI fails
  a release build over `crates/fuz_schema_wasm/wasm_size_ceiling.txt`; raise
  it only for growth that is meant, after a `twiggy diff`.
- **A new kind the crate carries** needs a `SchemaNode` variant, a
  `SchemaKind`, both evaluators, its `SchemaIssueKind` and `expected` text
  when it can fail, the builder's reading of which kinds could match an array
  or an object, the loader, `to_schema_json`, and a fixture schema that has
  it. One it doesn't carry is refused: a case in `to_schema_json`, a row in
  `refusals.ts`, and its name among the kinds `interchange/tests.rs` holds the
  loader to refusing.

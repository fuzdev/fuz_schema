# Benchmarks

Everything is in `src/benchmarks/`. The comparison libraries are Valibot, Zod,
Zod with each root compiled (`zod_compiled`), Zod Mini, TypeBox, Valita,
Sury (formerly rescript-schema), ArkType, and ArkType with each definition
compiled ahead of time by `@ark/aot` (`arktype_aot`, ArkType AOT), which has no module of its own: it
is [built](#a-built-library) from ArkType's.
This library is entered three times: as it is imported (`fuz_schema`), with
each schema compiled (`fuz_schema_compiled`), and with each schema's guard
written as a module ahead of time (`fuz_schema_aot`, fuz_schema AOT), each a mode of this
library and no other library, see [this library compiled](#this-library-compiled)
and [this library ahead of time](#this-library-ahead-of-time).

| Command | Measures |
|---|---|
| `npm run benchmark` | parse time per scenario, valid and invalid, each library's guard, and its parse of the invalid input with the issues read, a process per library |
| `npm run benchmark:bundle` | bundle size per scenario, minified and gzipped, then each library's guard alone, then how a bundle of each grows a scenario at a time, then this library's export by export |
| `npm run benchmark:allocations` | heap bytes per parse and per schema built, and the time to build one, two processes for each library with a parse in each of three passes |
| `npm run benchmark:coldstart` | a fresh process: import, build, first parse, peak memory |
| `npm run benchmark:heap` | memory still held after building and parsing |
| `npm run benchmark:types` | cost to the TypeScript checker, of a scenario module and of a consumer's reads of what its schemas infer |
| `npm run benchmark:wasm` | the Rust crate as wasm against this library, on whether a JSON text matches |
| `npm run benchmark:harvest` | each harvested set in its own library, Valibot or Zod, against this one: bundle, parse time, allocation |
| `npm run benchmark:survey` | parse time over many small shapes, this library against itself compiled, Valibot, Zod, and Zod compiled, by what a parse does |
| `npm run grade` | this library against another version of itself ([grading.md](grading.md)) |
| `npm run results` | every script above but `grade`, and `benchmark:wasm` only with `--wasm`, in turn, into one results file ([below](#one-results-file)) |
| `npm run results:publish` | copies a publishable run to `results/latest.json`, which the site renders |

`npm run differential` and `npm run mutate` are tests and not measurements, see
[testing.md](testing.md).

Every script first prints what its figures were taken on: Node's and V8's versions,
the CPU, the installed version of each library and tool it measures or
measures with, and the machine's load, governor, frequency driver,
energy-performance preference, and boost, as `grade` does at its start and its
end (`machine.ts`), so a saved output can be read on its own.

## Scenarios and cases

- **Scenarios** (`scenarios.ts`, `libs/`) are written for every library: a
  schema, a valid input, an invalid input. `type_json` is a real recursive
  schema from [svelte-docinfo](https://github.com/fuzdev/svelte-docinfo); the
  rest are synthetic.
  - `list` is a hundred strict records, and its invalid input has several of
    them wrong, each at another field, so its issues have an index in their
    path and some a level below that. The first of them is halfway down,
    where the one failure of a document is as likely to come before as
    after, so a library that stops at its first failure walks half of the
    list.
  - `object_copy` is the one scenario of a schema whose valid parse returns
    another object than it was given: keys its schema doesn't name are
    dropped, a default is filled in, and a string is lowercased. On every
    other, a library that returns its input when nothing changed returns it,
    like this library and Valita.
  - `app` is the distinct schemas an app defines, a user, a post, a page
    envelope, an error envelope, settings, an order, an event variant among
    them, each parsing its own key of one payload: every other scenario is
    one schema, and in this one the schemas' definitions, not the library's
    code, are most of the bytes. The grader's backstop leaves it out, see
    [grading.md](grading.md#bytes).

  A test holds every library to the same answer on each, and on `app` to
  refusing a payload broken under any one of its keys.
- **Schemas modules** (`libs/schemas/`, `scenario_schemas.ts`) hold each
  library's scenarios again, as builders that return the schema, beside the
  library's guard and its parse if it returns an output. The factories
  keep their own text, so a scenario's bundle is its schema and its one
  runner, as a consumer's module would be.
  A factory that called its builder would bundle the same code arranged
  another way: the bundler inlines the builder as a function called once, and
  the runner as an arrow applied to its result. That moves a scenario's
  gzipped figure by a few bytes at most, and on most scenarios by none. The
  guard and issues rows of `npm run benchmark`, the guard bundles, and the
  type benchmark's reads use the builders. `src/test/benchmarks.test.ts`
  holds:
  - each builder to its factory's text, less comments, whitespace outside its
    string and regex literals, and the runner
  - each constant the two modules' definitions share to the other's
  - `zod_compiled`'s factories to Zod's, and `fuz_schema_compiled`'s to this
    library's
  - each library's guard to its factory's verdicts
  - the outputs of every library that returns one to this library's, deeply
    and strictly
- **Cases** (`cases.ts`) are for this library only: schema-and-input pairs
  named `group/shape/outcome`, which `grade` runs. They come in tiers:
  - `real` is what a consumer has. Some are written for the purpose: an
    object, a list, a config, a form, an event stream, a union of shapes.
    The rest are harvested from consumers, below. Speed is judged on these,
    so they are chosen as a set, each differing from the rest in the schema
    kinds it leans on or the path it takes.
  - The other groups hold one case per code path, at one medium size. `each`
    runs a schema over a hundred items, so its cost shows over the fixed cost
    of a parse, which `fixed` measures alone.
  - `scale` repeats a shape at the sizes where a different cost takes over.
  - `create` builds schemas and parses nothing: one of each container and
    wrapper the matrix leans on, `keyed_record` and `to_integer` among them,
    and fuz_app's wire schemas. An app pays it once per schema as its modules
    load, and a change that moves work from the parse to the
    factory shows here and in no parse.

  Every case names its path: `identity` returns the input itself, `copy`
  returns another value, `issues` fails through `parse`, `probe` goes
  through `is`, and `create` builds a schema. A creation is in its group's
  summary and its path's, and in no other, see [grading.md](grading.md#rules).
  Schemas are written as literals and inputs come from
  `JSON.parse`, as a consumer's do: an object built key by key can be a
  different kind of object to the engine, and cost differently, which one
  case of `fuz_app` is.

Every timed function, a case, a scenario's row, a harvested set's, or a
survey's, cycles through copies of its input (`inputs.ts`), a copy per call: 16,
or fewer for a large input so that its copies hold about 64 KiB of JSON text
together, never under 2, each made from the input's JSON text, or by
`structuredClone` when `JSON.parse` would not give the value back. A function
given one object for the whole of its timing reads a cache keyed by it, or a
fast path for the last input seen, as a win. Cycling defeats a cache of fewer
entries than the copies and no other, so
`src/test/schema.fresh_input.test.ts` holds the library to reading every input
afresh. Every library and both versions of a grade pay the same for the index.

### Harvested sets

A harvested set is a consumer's own schemas and its own data, copied in as a
snapshot. Each has a directory under `src/benchmarks/` holding the schemas as
the consumer writes them, the same schemas in this library, and the data, each
file naming the commit it came from. The consumer is not changed and the
snapshot is not kept in step with it.

| Set | From | What it is |
|---|---|---|
| `docinfo/` | [svelte-docinfo](https://github.com/fuzdev/svelte-docinfo), in Valibot | analysis output: strict objects with many defaults, variants, a recursive type; its fixtures and its output for a whole library |
| `repos_status/` | [fuz_repos](https://github.com/fuzdev/fuz_repos), in Zod (its last Zod schemas, carried forward) | a status report: strict objects and discriminated unions nested several deep, under a plain union; its test goldens |
| `package_json/` | [fuz_util](https://github.com/fuzdev/fuz_util), in Zod | a `package.json`: a loose object, records, unions with no discriminator; manifests of this ecosystem's repos and of published packages |
| `bench_results/` | [syntax-highlighter-bench](https://github.com/ryanatkn/syntax-highlighter-bench), in Zod | a results document, its structure without its refinements: records keyed by id, numbers each with its checks; a test fixture |
| `fuz_app/` | [fuz_app](https://github.com/fuzdev/fuz_app), in this library, and one schema of [zzz](https://github.com/fuzdev/zzz) | the wire schemas its server and every frontend parse a request and its response through: strict objects of branded UUIDs and timestamps, a loose object of a cell's data, a list page of 50 cells; the frames and bodies its in-memory app wrote, and zzz's streamed token written by hand in the shape its server sends |

`src/test/docinfo.test.ts` and `src/test/harvest.test.ts` hold each pair to the
same verdict and output on the data, and on that data changed in one place at
a time. When a rewrite had to stand something in for what the consumer's
library has built in, the header of the rewritten file says what.

`fuz_app` is written in this library already, so it has one side: its module
is fuz_app's code with the library taken as a parameter, less its `meta`
calls, whose registry every instance in a process shares. It is not in
`npm run benchmark:harvest`. Its documents' `source` says how they were
captured: a script kept outside both repos booted fuz_app's test app on
PGlite and made the cells through its RPC, so its rows are as the server
writes them, timestamps to the second and each cell's `data` with its keys in
the order Postgres's `jsonb` keeps them. Its cases outside `real` are what a
request costs beside its parses: the envelope through `is`, a token's scope,
a page from a newer server with an unknown key a row, one with a timestamp in
Postgres's own text form, and a query as Hono gives one, an object of no
prototype built key by key. A `create` case builds every schema of the
module.

### Head to head

`npm run benchmark:harvest` compares each set's own library with this one, on
that set's schemas and data: the bundle of a module that parses one document,
then parse time and allocation over rows that are documents of the set. They
are the comparisons of a consumer's whole schema set; the scenarios are one
small schema each. `--set` names the sets to run, and may be given more than
once. `--passes` and `--duration` are as for `npm run benchmark`,
[below](#timing-across-libraries), which this is timed like, but `--duration`
defaults to 1000.

- **A side of a set is a process.** A side is a column: the consumer's
  library, this library, and each of Zod's three modes. Each is measured in a
  process of its own, so what one side's parses teach the engine is not there
  when another is timed. A process holds one set, so a set reads the same run
  alone. It loads the set whole: both schema modules are built in it, and this
  library prepares some inputs: the `full` rows are its own output, and the
  published manifests of `package_json` are the ones it matches. From
  then on it runs its side and no other.
- **Agreement comes first.** Every row is run by each side, and must give the
  verdict the row names and outputs that are deeply and strictly equal, before
  anything is measured, in the process that starts the others and times
  nothing. A row that fails stops the run. The ways the rewrites differ are
  all on input this data doesn't have, or in the issues of a document that
  doesn't match, which are not compared. A measuring process checks its own
  side's verdicts again.
- **The rows** are a typical document, the collection where the consumer reads
  one, a document that doesn't match, and one through a guard. A document
  `cases.ts` takes from a set unchanged is a row here too.
- **Timing** is in passes, a fresh process for each side in each, under the
  flags a consumer has. A process runs every row of its side before it times
  any, so a row is timed in code that has seen the set's other documents. A
  time is the median of the passes, printed beside their spread and its
  median batch.
- **Bytes** are measured as [below](#method), in other processes, a side to
  each, under the flags bytes need. They are not timed, so they run several
  at once, after every set has been timed, and the tables are printed when
  they are done. The same parse in two rows reads within about a percent. A
  figure measures the code the engine has made for a set's rows together: a
  document parsed alone in a process can allocate less.
- **Zod is three columns.** It compiles a parser for each object schema with
  `new Function` on that schema's first parse, if the environment lets it,
  and otherwise interprets: under `z.config({jitless: true})`, or a content
  security policy that refuses eval. `zod jitless` is the interpreter, asked
  for a parse at a time on the same schemas. `zod compiled` is each row's
  root through `z.compile`, its compiled mode, as the process makes its
  rows: a root it can't compile it hands back unchanged, and
  `zod compiled` has no figure for a row of one, which is `-` in its column
  and timed in no process: a set none of whose roots it compiles has no
  `zod compiled` process. The three are processes of their
  own, so none runs in code another shaped, and each checks itself: that the
  interpreter's parses compiled nothing, and that the others compiled some. A
  row's sides are made in the process that runs them, so a process makes no
  copies of an input for another side, and only `zod compiled` compiles.
- **Zod's bundle** is the consumer's module as it is written, on classic `zod`
  and not `zod/mini`, which the consumer would have to be rewritten for, and
  again with its root through `z.compile`, which carries the compiler.
- **Zod's guard** is `z.validate`, which returns a boolean and not the output
  and stops at the first issue: on a compiled root through the assert-only
  validator `z.compile` generates beside the parser, and otherwise through the
  parser, which still copies what it reads.
  Valibot's guard, `is`, runs its parser to the first issue the same way.
- **This library is one column**, as it is imported. No set has a side of it
  compiled: a row has one side of this library, `ours`, through the tables,
  the bundles, and the results file, and a second is a change to each of
  those.

It isn't like-for-like, in ways that differ by set and are printed under each:

- Valibot and Zod return a fresh copy of what they read. This library returns
  its input wherever nothing changed, which is every matching row of the Zod
  sets and the `full` rows of `docinfo`: those compare a copy with a check.
  Zod's strict objects strip nothing, and its loose ones copy the keys the
  schema doesn't name.
- `package_json` is partly the consumer's own code. Nearly every manifest of
  this ecosystem has a `glyph`, checked with a new `Intl.Segmenter` in both
  schema modules, and a row has one such manifest with its `glyph` taken out,
  to show how much of a parse the check is. The rows named `published` have no
  `glyph` and compare the libraries more nearly. A URL is Zod's `z.url()` on one side and
  the rewrite's own code around `URL.canParse` on the other, which is timed
  alone under the tables.
- `bench_results` is structure only: its refinements are in neither side, and
  the cross-references they make are a share of the consumer's real parse. Its
  records with checked keys are Zod's own on one side and a `record` between
  two checks on the other.

### Survey

`npm run benchmark:survey` times this library against itself compiled,
Valibot, Zod, and Zod with the root of each shape through `z.compile` over
many small shapes (`survey_shapes.ts`), a row for each input of each: a
primitive, a wrapper, an object returned as it came or copied, a union, a
tagged union, a pipe, a recursive schema, and issues by how many there are and how
deep their paths go. The scenarios give a library one figure for a match and
one for a miss, on a few schemas, and a library that is ahead on one kind of
work can hide in them. It is a benchmark and no gate: no rule of the grader
and no claim in the README reads it, and the benchmarks page renders it.

- **A shape is written three times**, taking its library as a parameter, so a
  process that times one library loads no other. Zod is as its scenario
  module has it, compiling if the environment lets it. `zod_compiled` runs
  Zod's builder with its root through `z.compile`, so it leaves out and
  differs where Zod does, and a shape whose root `z.compile` hands back uncompiled is `-` in
  its columns, see [comparing like with like](#comparing-like-with-like): the
  run names the shapes. A shape one library has no equivalent for leaves it
  out and says why. Zod's guard is `z.validate`.
- **`fuz_schema_compiled` runs this library's builder** with the shape's
  schema through `compile_parse`, and through `compile_guard` when the shape
  is a guard, in a process that loads this library and its `compile.ts`. It
  gives this library's verdicts and outputs, which the same check holds. Every
  shape compiles, so it has no row left out for a schema the compiler
  refuses. It has no equivalent for a shape that calls what has no compiled
  form, which is the one for `parse_or_throw`: the shape says so, and its row
  is `-`.
- **Objects are matched by what they do with a key the schema doesn't name**:
  this library's `object` with `strictObject` and `z.strictObject`, its
  `strip_object` with Valibot's `object` and `z.object`, and its
  `loose_object` with `looseObject` and `z.looseObject`.
- **Agreement comes first.** Every input names its verdict, and every library
  must give it, or the shape declares which doesn't and that row is not timed
  for it. The libraries that match an input must return one output, which
  nothing declares otherwise. The run checks before it times, each process checks its own again,
  and `src/test/survey.test.ts` holds it.
- **It is timed as `npm run benchmark` is**, [below](#timing-across-libraries),
  in the same two regimes: a process for each library that runs every row
  before it times any, and with `--alone` a process for each row. `--filter`
  picks the rows timed, `--lib` the libraries compared with, and `--passes`
  and `--duration` are as there, with smaller defaults: the rows are many.
- **A row's ratio is this library's time over the other's.** A row is marked
  `<` when the other library is faster by more than the two spreads
  together, this library's and its own, and neither time is at the call
  floor. One pass has no spread, so it marks nothing. The summary is by what
  a row does: the geometric mean of the ratios, without the rows at the call
  floor, and how many rows the other library is ahead on of those it is
  compared on, which are fewer than this library's when it leaves a shape
  out.
- **A call is in every row.** A primitive's row is a few times the call
  through the timing loop, which is in every library's row alike, so the
  ratios of the smallest rows are narrower than those of the parses alone.
  The run prints what that call takes. A row where either library takes twice
  that or less is at the call floor: it is marked `~` and never `<`, since a
  ratio of two such rows says little, and alone the engine can remove what is
  left of the parse.
- **Outputs are held as well as verdicts.** On an input that matches, the
  libraries that match it must return what this one does, so a shape that
  drops a key in one library and keeps it in another fails. A guard returns a
  verdict and no output, and its shape says so. The order of a union's
  options is not held when every order gives one output: that changes the
  work and no answer.

### This library compiled

`fuz_schema_compiled` is this library with its schemas through the opt-in
`compile.ts`: `compile_parse` makes a parse of a schema and `compile_guard` a
guard, each a function of straight-line code made with `new Function`, that
answers as `parse` and `is` do. It is a mode of this library and no other
library: its schemas are the interpreter's, its answers are held to the
interpreter's, and the roster names it `fuz_schema compiled` and marks it, as
it does `fuz_schema`, as the maintainer's: a chip on its label on the
benchmarks page. It is entered as a library of its
own, as `zod_compiled` is for Zod, so every table of the scenarios has both,
and so has the survey.

- **Its module** is `libs/fuz_schema_compiled.ts`: the scenarios' schemas
  written again, each factory compiling its schema with `compile_parse` and
  returning a runner over the function made. `app` compiles each of its
  schemas. Its schemas module, `libs/schemas/fuz_schema_compiled.ts`, has the
  interpreter's builders, which a compile reads and leaves as they are, with
  `compile_guard` for the guard and `compile_parse` for the output.
- **Every scenario and every survey shape it runs compiles**, the recursive
  `type_json` too, so it has a figure for every scenario's row, and for every
  survey row but those of the shape that calls `parse_or_throw`, and no cell
  that says `uncompiled`. `src/test/benchmarks.test.ts` holds each factory,
  guard, and output to making one function from text a schema, and a call to
  making none, so a compile that fell back to the interpreter fails a test.
- **A compile is in the factory and in no timed call.** A parse row of valid
  input is the compiled code, which builds what `parse` returns: the input
  itself when nothing changed, and a copy when the library makes one. A
  guard row is the function `compile_guard` made, called as it is returned.
- **A row of invalid input is the interpreter's parse.** Compiled code builds
  no issue: an input that fails is handed to `parse`, once the compiled code
  has run to its first failure. So such a row is the interpreter's work and
  that run before it, in time and in the bytes a parse allocates: it is no
  second measure of compiled code, and is read beside `fuz_schema`'s row as
  the same parse with that run before it.
- **A bundle** is a scenario with `compile.ts`: the compiler, and `parse`,
  which a compiled parse calls for an input that fails and when
  `new Function` is refused.
- **Creation holds the compile.** The creation figures of
  `benchmark:allocations`, the `create` stage of a cold start and every stage
  after it, are for a schema built and compiled, the compiler's work among them,
  and the retained heap's totals hold the compiler's module and the function it
  makes, with what the engine keeps for one. The figure per further schema is for
  a schema compiled again each time, each compile its own, as the creation
  figures' are, see [Comparing like with like](#comparing-like-with-like), and
  leaves out machine code and the trusted spaces, as it does for every library.
- **Its unbundled cold start and its types are read from the build**, as
  `fuz_schema`'s are: `dist/compile.js` beside `dist/schema.js`, and their
  declarations. The type benchmark's module calls `compile_parse` on each
  schema, and its reads cover what the function `compile_parse` returns gives
  for a match, so its figures are the interpreter's types and what the
  compile's add.
- **No process refuses `new Function`.** When an environment does, like under a
  content security policy without `unsafe-eval`, the functions a compile
  returns run the interpreter, and its figures there would be `fuz_schema`'s
  with the compiler's bytes.
- **The harvested sets have no side of it**, see [head to head](#head-to-head),
  and `grade` grades the interpreter: no case of `cases.ts` compiles.

### This library ahead of time

`fuz_schema_aot` is the guard `to_guard_source` writes of each scenario's
schema, as a build of an app writes one to a file: the code `compile_guard`
makes, as text, with no `new Function` as the program runs. It has a guard and
no parse, so the roster names it `fuz_schema AOT`, marks it as the
maintainer's, and lists it in `GUARD_ONLY_LIBS` (`lib_names.ts`). It is a
[built library](#a-built-library), of `fuz_schema`'s two modules.

- **Its figures are a guard's.** It has the guard rows of
  `npm run benchmark`, a bundle, a cold start, and memory held, each for a
  scenario's guard where another library's are for its parse, and its cells
  for a parse's time, its issues, and `benchmark:allocations` say it has no
  equivalent. A mean over parses leaves it out, see
  [one results file](#one-results-file). The benchmarks page shows it in the
  tables of time and of a guard's bundle, and leaves it out of those of a
  parse's bundle, cold start, and memory, as the headline charts draw it in
  the chart of a guard alone: a guard beside the others' parse would read as
  the same work.
- **A bundle is the written guards alone.** A guard of a schema with no
  `uuid`, `iso_datetime`, or `to_integer` imports nothing of the library, and
  no scenario has one, so a bundle holds the scenario's guards and not
  `parse`, the compiler, or the library. It writes each schema's code out,
  so its bundle grows by more with each further schema, see
  [a built library](#a-built-library). Its guard bundles are in the guard
  table beside every library's, and the growth of a bundle of guards beside
  every library's guards.
- **Its guards are made as their module loads**, so it builds no schema as
  the program runs. Its figure per further schema is for guards its build
  wrote for distinct definitions, a bundle for each count, as ArkType AOT's
  is, see [distinct definitions](#distinct-definitions).
- **Its types are this library's.** An app writes its schemas with the
  library and imports a written guard, which a type predicate of the schema's
  input type narrows, so the type benchmark reads `fuz_schema`'s two modules
  for it.

## Method

- **Parse time**: a process for each library, in passes. See
  [below](#timing-across-libraries). `grade` times its own way, see
  [Grading](#grading). Each scenario has a third table, each library's guard
  on the valid input, timed in a process of the library's guards beside the
  one of its parses, see [comparing like with like](#comparing-like-with-like).
  `--no-guard` leaves it out. A fourth, `issues`, is each library's parse of
  the invalid input with its list of issues read to its length, in a third
  process, where the `invalid` table reads only whether the parse failed.
  `--no-issues` leaves it out.
- **Bundle size**: an entry that imports one scenario's factory and calls it,
  bundled and minified by Rolldown, then gzipped. See
  [below](#the-whole-library) for this library's own table. The scenario table
  is printed again in brotli's bytes at its highest quality, which no rule
  reads and `sizes.json` doesn't keep. `--raw` prints the minified bytes in
  place of the gzipped, and leaves the brotli table out. A guard's table
  follows: an entry that imports a scenario's schemas from the library's
  builders module, `libs/schemas/`, and makes each one's guard, `to_guard`,
  what its guard rows time. A library with no guard of its own, Valita's
  being its parse (`NO_GUARD_LIBS`), has no cell in it. Most libraries'
  guards reach about the code their parse does; this library's `is` reaches
  less than `parse`, and ArkType AOT's `allows` more of its runtime
  than a call of the type.
- **How a bundle grows**: every library's scenarios bundled together a step
  at a time, in the order of the scenarios, each step's bundle with how many
  roots it holds (`app` has one for each of `APP_KEYS`), and the same of
  each library's guards. A step adds a scenario of its own kind, and any of
  the library's code that kind is the first to reach, so the late steps,
  `app` above all, are the nearest to what a further schema costs, and the
  order is the same for every library. The lines cross where one library
  grows faster than another: `fuz_schema_aot`, which ships no runtime,
  starts smallest, and on the last step, `app`, it and ArkType AOT,
  which write each schema's code out, add the most.
- **Allocation**: growth of V8's used heap across a sample of calls, per
  call, with no collection forced, two processes per library. See
  [below](#allocation).
- **Cold start**: one fresh Node process per sample, in stages that build on
  each other, against a bare process: the import, the schema built, the first
  parse, and the tenth parse and the hundredth, each of a copy of the input
  made from its JSON before the clock starts, the first parse's too, which are the first parses of a fresh process
  in code the engine has yet to optimize. Those two also read their clock
  after the first parse, so parses 2 to 100 are timed inside one process,
  not as a difference of two stages' medians. Bundled and unbundled entries:
  the unbundled one of this library loads its build, `dist/schema.js`, what
  the package publishes, and `dist/compile.js` for the library compiled, and
  refuses to run when one is missing or older than `src/lib/schema.ts` or
  `src/lib/compile.ts`, so run `gro build` first. Compile cache off, rounds interleaved, medians: every process
  runs once a round, another leading each round and each after another
  neighbor (`to_coldstart_order`). `--lib` and `--scenario` pick what runs,
  every library and `object_flat`, `type_json`, and `app` by default, `--form` is
  `bundled`, `unbundled`, or both, `--samples` the rounds kept, 15 by default,
  and `--discard` the rounds thrown away first, 2 by default.
- **Retained heap**: a fresh process builds the schema, parses once, and
  collects until the heap settles. Read for one schema and for many. See
  [below](#retained-heap). `--lib` and `--scenario` pick what runs, every
  library and `object_flat` and `type_json` by default.
- **Type-checking**: `tsc` over one library's scenario module, and over a
  file that reads properties of the types its schemas module infers
  (`ScenarioTypes`), as a consumer's code reads a value of an inferred type,
  beside what the reads add to the schemas module alone. This library is read
  from its built `dist/schema.d.ts`, and `dist/compile.d.ts` for the library
  compiled, as every other library is from its declarations, and the script
  refuses to run when one is missing or older than `src/lib/schema.ts` or
  `src/lib/compile.ts`: run `gro build` first. Instantiations are the same
  on every run, and check time is the median of `--runs` runs, 3 by default.
  `--lib` picks the libraries.
- **wasm**: rows timed a round at a time, each round starting a row later,
  medians. See [below](#wasm). `--rounds` is the rounds, 15 by default, and
  `--round-ms` what one timing of a row aims to take, 20 by default.
- **Args**: every script takes `--help`, which prints its args with their
  defaults, and refuses an arg it doesn't have and a name of a library,
  scenario, or set it doesn't know, saying which there are. The scripts parse
  their args with this library, through an instance no measurement uses
  (`args.ts`), so parsing them runs no function a measurement times.

### The whole library

The scenarios are a few small bundles, and much of the library is in none of
them. So
`npm run benchmark:bundle` prints a second table, of this library alone
(`measure_library_sizes` in `bundle_size.ts`):

- **The library** is every runtime export of `schema.ts` in one bundle. No
  consumer ships it. It is what a change is weighed against when it moves
  bytes from one export to another.
- **`alone`** is a bundle of `parse` and one export, less a bundle of `parse`:
  what a consumer of that export and nothing else pays for it.
- **`last in`** is the library, less a bundle of every export but that one: what
  the export costs a consumer who has the rest, which is the code nothing else
  shares. The table is sorted by it. It is the figure to read before factoring:
  a helper two exports share moves bytes out of both, and into `alone` for
  each.
- **A module beside `schema.ts`**, each of `LIBRARY_MODULES` in
  `bundle_size.ts`, is one row: what all its exports add to the library.

Gzip is not additive, so the `last in` figures don't sum to the library, and
an export can read a few bytes either way from what its source suggests: in a
diff of `sizes.json`, a line that moves a byte or two with no change to its
export is gzip and not the change. Every figure also has the export's name in
it, as the bundle's `export` clause spells it, which a consumer's bundle
doesn't carry: under a tenth of the library, and the same in both sides of a
diff.

`src/benchmarks/sizes.json` is a committed snapshot of the gzipped figures:

- each scenario's bundle, and all of them together, the latter beside
  Valibot's
- each scenario's ratio to Valibot's bundle of it, which the backstop of
  [rule 5](grading.md#bytes) prices and `src/test/grade_bytes.test.ts` holds
  each pin to
- `parse` alone, and the library
- each export's `last in` and `alone`, side by side
- what each module beside `schema.ts` adds

`grade` measures the same figures for both versions, except the modules, and
prices them by class.
`gro task src/benchmarks/update_sizes.task.ts` regenerates it and `src/test/sizes.test.ts`
fails when it is stale, so the diff of a change shows its bytes wherever they
fell. An upgrade of Rolldown, of Valibot, or of Node's zlib can make it stale
too.

### Allocation

Growth of V8's used heap across a sample of calls, per call,
with no collection forced. A forced collection makes the engine throw away
optimized code, and the calls sampled after it allocate more than the code
a consumer runs. A sample is a small share of a large young generation, or
one call when a call is more than that, so a collection falls in few and
the median is taken over the rest. A young generation that is full is not collected
at once while the engine compiles on another thread, and until it is, the
used heap moves up and down from one sample to the next whatever the calls
allocate, so a median starts with twice what its samples aim to allocate
free: when less is, it allocates until the young generation is collected,
the collection the samples would have run into, not a forced one. The
function is run between medians until two in a row agree within half a
percent, each sampled with the calls the first median sized: calls sized
from each median fed back, through a figure that steps with its sample's
calls, into medians that took turns between two figures and never agreed.
The measurement throws when the used heap fell in too many samples or the
bytes never settle.

The sampling loop is
the engine's code as well: given one function it inlines it, and an object
the function only returns is then never allocated. So a process measures
two functions and throws them away before the first it keeps.

The scripts
need the young generation's node flags, which their npm scripts pass, and
refuse to run without them.

`benchmark:allocations` takes `--scenario` and
`--lib`, each repeatable, every one by default. It starts two processes for
each library with a parse in each of `--processes` passes, three by default,
under those flags, each of which imports that library's
scenario module and no other: in one process of every library, Valibot's
and Zod's `app` rows read a couple of kilobytes more than in a process of
their own, which loads no other library. The two run the same calls in the
same order, and the second runs under `--no-compilation-cache` too, see
[Comparing like with like](#comparing-like-with-like): the bytes of a parse
are read from the first and creation from the second, each build of a
definition of its own, see [distinct definitions](#distinct-definitions). It also times
building a schema, in the second, under those flags, which no other
timing runs under, once every row's bytes are read, in batches of calls
sized to last a few milliseconds. A library's rows are read in its process
in order, so a row's library code has seen the scenarios before it and no
others: a parse among many schemas can allocate more than the same parse
alone, see below, and a row measured with `--scenario` can read less than
in a full run.

**A figure is the median of its processes**, beside the least and the most
of them, as a timing is of its passes. Which code the engine runs is settled
per process, so a row reads at one of a few figures, each process at one, and
the processes of a pass start every library once, so a library's are spread
through the run. Five passes of every library on Node 26.13 tell what three
leave out: of the 288 figures for bytes, 138 read alike in all five. Taking
any three of the five, another process landed outside what the three ranged
over 18% of the time, mostly by under a hundredth of a percent, and 3% of the
time once a percent either side of the median is allowed too: those are the
level a row settles at that the three missed, like Zod's invalid `object_copy`,
which read 1385 bytes in two processes and 1657 in three. When three agreed to
the byte, another fell outside that percent 0.2% of the time. So the page
reads a figure by its range, and by a percent either side when the range is
narrower. Building a schema is timed once in each process too, and its time
is a median of the processes with their spread. Each process of ArkType's
creation peaked at 1.7 GB, which a pass holds once, as the processes run one
at a time. A pass of every library took about 285 seconds.

A process of `benchmark:allocations` that fails is started
once more, announced on stderr with why it failed: Zod's invalid
`strict_nested` parse can read at several levels in one process, from about
3.1 to 4.2 kilobytes a call, with no collection in its samples and no
deoptimization after its warming, so its medians never settle, where most
processes settle at one of them. The creation a process times is started
again with it, for its bytes and never for its time.

`grade` and
`benchmark:harvest` are the other way round: they refuse the flags, and
give them to the processes that measure their bytes, and such a process
that fails is started once more, announced on stderr, which a timing never
is.

### Retained heap

`heap.ts` reads what a library still holds, in processes of their own, under
`--expose-gc`, a fixed young generation, and one thread:

- **the total**: one schema built and parsed once, over a bare process with
  the same input and no library. It carries the library's own fixed memory.
- **per further schema**: the difference per schema in heap and external
  memory between processes holding 50 schemas and 250, what an app that
  defines many pays for each. Each schema is a definition of its own, the
  scenario's with one more optional key, see
  [distinct definitions](#distinct-definitions) for what that is and is not.
  Those two processes run under `--no-compilation-cache` too, so a library
  that makes code per schema holds a compile of its own for each, see
  [Comparing like with like](#comparing-like-with-like). It is the schema object, its `def`, its
  closures and their contexts, the shapes the engine holds for its objects,
  the added key, and its slot in the array that holds the schemas, a few
  bytes: a constant schema such as `string` reads that slot alone. A feedback vector is not in
  it, since the closures one site makes share theirs. Machine code, and what
  V8 keeps beside it in its trusted spaces (bytecode, deoptimization data),
  is left out, since schemas share it and the parses keep tiering it up and
  down past any count, by tens of bytes a schema between 50 and 250: a
  library that compiles each schema pays for that code too, which the totals
  show and this figure leaves out. Not from one: the parses of the first few
  dozen schemas tier the engine's code up, which holds feedback once, and read
  from one and 50 that is up to a hundred bytes or so a schema, from one and
  250 tens. The figure differs by the pair of counts it is read between,
  so only figures of one pair compare.
- **the code of each further schema**: what that leaves out, between the same
  two processes: machine code and the trusted spaces. A library that makes or
  ships code per schema holds it for each, so the page's figure per further
  schema is the two together, with each part said, and the part that is code
  is shown again under it. The script and the results file keep them apart:
  `grade` prices the first alone, of one definition, to the byte. Three runs
  of `object_flat` on Node 26.13 read both parts the same to the byte for
  every library but ArkType, whose first moved by one.

`npm run benchmark:heap` reads both for every library on a scenario. `grade`
reads both for both versions on every scenario, its further schemas of the
scenario's one definition in both, and the figure per further
schema of each export alone too (`measure_export_heap`): a schema of the
export's entry in `program.ts`, an action inside a `pipe`, since the
scenarios are built of a few kinds. An export's process imports `PROGRAM`,
which is harness, and the same at both counts, so it cancels: the one
exception to a generated module holding nothing of the harness. It prices the
figure per further schema, see [grading.md](grading.md#retained-heap). The
figures depend on Node's version and the machine's architecture, so none is
committed.

The process benchmarks, cold start and retained heap, follow
[syntax-highlighter-bench](https://github.com/ryanatkn/syntax-highlighter-bench).
Their generated modules are under `node_modules/.cache/fuz_schema/`.

### Timing across libraries

`npm run benchmark` (`run.ts`), `npm run benchmark:harvest` (`harvest.ts`),
and `npm run benchmark:survey` (`survey.ts`) time the same way.
`timing_passes.ts` plans the processes and pools them, `timing_child.ts` is
one process, `timing_job.ts` is what those two share, and `timing.ts` is the
loops a function is called and timed from. `run_rows.ts`, `harvest_sets.ts`,
and `survey_rows.ts` are what a process loads its rows through.

- **A process holds one library.** A library's figures depend on what its
  process ran before. Call sites that two libraries reach have seen both, the
  engine sizes the young generation from what was allocated lately, an input
  one library left as a slower kind of object is slower for the next, and
  whatever is timed first reads slow. Timed together, a library's figure
  moves with the list of libraries and their order. So each has a process,
  which imports its module and no other library's.
- **A process is a draw.** The same code settles at another speed from one
  process to the next and stays there, so more samples inside one process
  only read that draw more finely. The whole is repeated instead: `--passes`
  times, five by default, every library in a fresh process each pass. A figure
  is the median of its passes.
- **The spread is printed beside every figure**: half of what its passes
  range over, as a share of the median, with the fastest and slowest pass. It
  is how far that figure moved on that run, from one process to the next and
  with which row a process ran first: a library can settle differently on
  that alone, the same way every time. Two libraries whose gap is inside
  their spreads have not been told apart.
- **Order favors nothing.** The order a pass starts the libraries' processes in
  moves on by one every second pass, and runs backward on the passes between,
  and which row a process measures first moves on by one every pass. Timed
  processes run one at a time. The order is rotated and not balanced: at the
  default count of passes a library does not start a pass in every place. A run
  of some libraries or scenarios agrees with a full one within spread.
- **Warm by time with a floor of calls**, through the loop that then times,
  and force no collection. The loops have been run over several functions
  first, so the engine doesn't inline a row into them.
- **A figure is the whole of a timing over its calls.** The collections a
  library's parses bring are in it, and they are not always small: what
  Zod's failing parse makes outlives a collection of the young generation,
  and collecting it is around half of such a row. A median of short batches
  would leave that out, and flatter the library that causes it. That median
  is printed beside the figure, pooled over the passes the same way, and no
  ratio is taken from it: a wide gap between the two is collection time.
- **A call is in every figure.** Because the loop inlines nothing, each
  parse is a real call, and what that costs is in every row alike. A process
  times a function that does nothing through the same loop, and the figure is
  printed under the tables: a row near it is mostly the call, and the ratio of
  two such rows says little.
- **Time is taken under no flags of its own.** A timing process is started
  with none, and refuses the ones bytes need on its command line. `run.ts`,
  `survey.ts`, `harvest.ts`, `grade.ts`, and `wasm.ts` refuse to start under
  any `NODE_OPTIONS`, which every process they start would inherit, and with
  the flags bytes need on their own command line; `harvest.ts` and `grade.ts`
  give those flags to the processes that measure their bytes.
- **`--duration`** is the milliseconds each row of each library is timed for
  in all, shared out over the passes. More passes at one duration cost the
  warming and the processes again, not the timing.

`npm run benchmark` has two regimes, the counterparts of `grade`'s `matrix` and
`alone` ([grading.md](grading.md#how-it-measures)):

- **shared**, the default: a library's process holds every scenario, and runs
  each of them on both of its inputs before it times any. A scenario's valid
  and invalid rows share one schema. Every call site in the library has then
  seen several schemas, as in an app, and a row reads the same whichever
  scenarios are asked for and in whatever order: `--scenario` and
  `--no-invalid` pick what is timed and printed, not what the process runs
  first.
- **alone**, with `--alone`: a process for each scenario on each input, which
  builds and runs only that. The engine specializes the library to the one
  schema, and to the row's one input: the smallest rows then read as the call
  itself, with nothing left of the parse to compare. On the rest a library
  reads faster than shared, and by the most if it compiles a validator. It
  is what a program with one schema pays at best, and takes a process for
  every row of every library in every pass.

What a process per library tells: what a library takes on these rows with
the engine's attention to itself, which is what an app that validates with
one library has. What it doesn't: what two libraries in one program cost each
other, which no figure here includes. And it does not make a figure exact. A
library is still a few draws, read at their median, on one machine and one
version of Node.

### Grading

`grade.ts` and its modules measure as
[grading.md](grading.md#how-it-measures) says, and the module comments of
`grade_child.ts` and `grade_arm.ts` say why each of its guards holds. With all
of them held, two instances of one file can still settle apart on a case for
the life of a process, whatever the warmup or the order. So that is measured
and not removed: several instances of each version, and whole runs repeated.

## One results file

The site's [benchmarks page](https://schema.fuz.dev/docs/benchmarks) renders
one file, `results/latest.json`: one run of every script on one named machine.
[results/README.md](../results/README.md) has the files and the steps of a
published run.

- **Each script a run starts takes `--data <path>`**, the ones in the table
  of [results/README.md](../results/README.md) and not `grade`, and writes
  what it measured there as JSON, beside the text it prints, which is the same
  with the arg and without: the figures themselves, each in its unit, with its
  spread or band if it has one, and never text formatted for a table. A cell
  that is not a number is an entry that says why:
  - `uncompiled` when `z.compile` hands a root back
  - `no_equivalent` when a library has no form of what the cell measures (a
    survey shape it can't express, a parse of `fuz_schema_aot`, a guard
    bundle of Valita's, an unbundled entry of a built library, building a
    schema as the program runs for a library built ahead of time)
  - `differs` for an input it answers otherwise
- **`npm run results`** (`results_run.ts`, planned in `results_plan.ts`)
  starts each script through its npm script, one at a time, and composes
  their `--data` into one file. It measures nothing itself.
  [results/README.md](../results/README.md#a-run) has what a run records, its
  flags, what makes one publishable, and where it is written.
- **The file has one schema**, `results_schema.ts`, written in this library
  and strict, and every reader goes through `parse_benchmark_results`: the
  run before it writes, the publish step, and the site's build. Beyond each
  section's shape it holds the sections to the roster the file carries.
- **A file's libraries are the ones its roster names**, and every table and
  chart covers those. A run records the roster it measured, `LIB_NAMES` at its
  commit, so a file from a run without a library has no column for it, and
  parses and renders as it is: `src/test/results_roster.test.ts` holds a file
  with this library's compiled and AOT modes and one with neither to parsing,
  rendering, and bearing the README's claims. A file must say how each library
  runs a schema, and have the guard and growth tables and the cold-start
  bands: an older run's file doesn't parse. A library in another mode is an entry of the
  roster like any other, labeled with its library's label first. The page
  says about one the maintainer also maintains that it is that library and
  not another, and compares this library with the rest.
- **The site reads the file at build time**, in server loads, and fails the
  build on a published file that doesn't parse or isn't publishable, whatever
  the build was asked to render. With no published run it shows no measured
  number and says so. `BENCH_RESULTS_FIXTURE=1` and
  `BENCH_RESULTS_FILE=<path>` build over another file, each with a banner on
  every page, see
  [results/README.md](../results/README.md#rendering-another-file).
- **The page reads a difference against what the numbers range over.**
  - Two numbers of a row are level when the gap is inside their two spreads
    together, as the survey marks a row.
  - A geometric mean is no more exact than its rows: it carries a band, from
    the mean of its rows' fastest passes to the mean of their slowest, and
    two means whose bands overlap are level.
  - A time at or under twice what an empty call took is at the call floor,
    which is the survey's rule applied to the scenarios too, and its row is
    in no mean. A library with no equivalent of any row of a mean, like
    `fuz_schema_aot`, which has none of a parse, sits the mean out, and
    leaves the others their rows. Any other gap keeps its row out of the
    mean.
  - A number level with its row's least is marked and not ranked, in a table
    and in a chart, and so is the least of a row when another is level with
    it. Each is colored as level, whatever its ratio reads. A mark is about
    the least alone, so the pairs level with each other and not with it are
    listed under a chart's bars.
  - Heap bytes a parse allocates, or building a schema does, are the median
    of several processes, and the page reads one by what they ranged over,
    and at least by a percent either side of it, `ALLOCATION_TOLERANCE`,
    since processes that agree can all have settled at one level: two whose
    bands overlap are level, see [Allocation](#allocation) for what that
    floor was measured to catch. The time to build a schema is the median of
    the same processes, and is read by its spread as a time of passes is.
  - When a script takes one figure per process, the page compares with what
    this document says such a figure repeats within,
    [below](#reading-the-numbers): a percent either side of the heap bytes a
    harvested set's parse allocates, a kilobyte either side of a retained
    total, and two bytes either side of a figure per further schema, its
    code among it, each a named constant of `benchmark_sections.ts`.
  - The parses after a cold start's first, and its peak memory, carry the
    p10 to p90 band of their own samples.
  - A figure with no measure of what it ranges over, like a time of building
    a schema in a file of one process, is shown and not compared.
- **What sets a library's figure apart is said under it.** The roster a file
  carries has notes for each library, each with the kinds of figure it
  qualifies, from `RESULTS_LIB_INFO` in `results_plan.ts`, and a chart or
  table prints the ones about what it measures: the note that this library
  returns its input on a valid parse, where Valibot and Zod return a copy, is
  under a valid parse, and not under the bytes of a bundle.
- **The README's claims are held to the file**: each comparative sentence of
  its opening is a row of `README_CLAIMS`
  (`src/test/readme_claims.ts`), with a predicate over a results file that
  reads a difference as the page does. The claims are like
  for like: this library as it is imported against the libraries that
  interpret a schema, its compiled mode against those that compile one,
  its AOT guards against every library's guard, and
  then where any is behind. A library added to the roster is placed in one
  of the two tiers, or the test fails. A claim about bundle size, cold start,
  or memory held holds on every scenario, and a claim about speed compares
  two libraries by a geometric mean over the scenarios both have a figure for:
  `z.compile` hands the recursive scenario, `type_json`, back uncompiled, so
  compiled Zod has no figure for it. A scenario where either library's time
  is mostly the cost of the call is left out of the mean. The page's means
  cover every library it shows, over the scenarios all of them have, and
  count `type_json` for compiled Zod at Zod's time, which is what runs there,
  so a mean on the page can differ from the one a claim reads. A close call
  is given no direction: two libraries whose geometric means are within a
  quarter of each other are called about equal, whichever is ahead.

### The headline charts

`to_headline_charts` in `benchmark_headline.ts` gives a section its summary,
chosen by rule and not by outcome: the bundle of every scenario, gzipped, and
otherwise a geometric mean over the rows of a comparison that every library
has a figure for. Those are parse time on each input, a bundled entry's cold
start to its first parse, the memory held after one schema, and the memory
each further schema adds. Each section of the benchmarks page opens with its
own charts, before its tables. The landing page draws each chart whose
`landing` is set, every one but the memory per further schema, with its
heading a link to its section. One derivation serves both pages, so a chart
never shows a number the tables don't.

The memory per further schema is no headline: about a kilobyte of each of its
figures is the method's and the same for every library, see
[distinct definitions](#distinct-definitions), its rows are two scenarios,
and each schema in it has parsed once. It reads as an order of magnitude,
beside the rows it is a mean of.

A table prints the roster's notes about what it measures, so a chart on the
benchmarks page prints none: the table under it has the same. The landing
page has no table of the rows, and says a note as
[below](#a-chart-that-says-which-libraries-are-compiled).

### A chart scaled without a library

A library whose figure for some kind is far past every other's flattens a bar
chart drawn to its scale. `off_scale` in a library's entry of
`RESULTS_LIB_INFO` names the kinds of figure a chart is scaled without it
for. Its bar is then drawn cut short, beside its number and its ratio, which
are whole, and the chart says which bars are cut. A table's numbers are never
changed, and its bars follow the same scale. ArkType as it is imported is
one such library: on Node 26.13 its bundle of every scenario was three times
TypeBox's, the next largest, its memory held over twice TypeBox's, and its
bundled cold start to a first parse about twice compiled Zod's or more. AOT it
is on every chart's scale. TypeBox is off the scale of one chart, an invalid
input with its issues read: its `Errors` after a failed `Check` took several
times the next longest time.

### A chart that says which libraries are compiled

The headline charts set every library side by side, the ones that interpret
a schema beside the ones that compile one to code, which a figure alone
doesn't tell apart. `tier` in a library's entry of `RESULTS_LIB_INFO`
says how it runs a schema, in the three words the README, the site, and the
roster's labels use: `interpreted`, `compiled`, as the program runs, or `aot`,
compiled ahead of time, as it is built. A run writes it to the file's roster.
A chart then stripes the row of each compiled library, AOT or not, and each
page lists the libraries of each kind above its charts. A file must name a
tier for every library. The tiers are the ones the
README's claims pair like with like by, which `src/test/results_roster.test.ts`
holds them to: Zod as it is imported is with the interpreted, since that is
what an import of it gives, though it compiles a parser for an object schema
when it may.

The landing page says a library's note once. A note that qualifies more than
one of its charts is in the table under them, with what of each library was
measured, and a chart's footer has what qualifies that chart alone.

## Reading the numbers

- Bundle size is exact, in every table and in `sizes.json`: the same source,
  bundler, and zlib give the same bytes. Allocation is exact for the code the engine is running
  when it is sampled: two readings of one parse in a process agree to the byte
  on a small case and within a few bytes on most large ones, and the largest
  copy has read over a tenth of a percent apart. Which code the engine runs is
  settled per process, so a row of `benchmark:allocations` repeats within
  about a percent but can settle at one of a few levels, tens of bytes apart, a few hundred, or a couple of
  kilobytes, over a tenth of the smallest such row:
  [Allocation](#allocation) has how a figure is read from several processes,
  and [grading.md](grading.md#how-it-measures) how `grade` marks a case its
  instances differ on. A retained-heap total repeats to about a kilobyte, and
  a figure per further schema to within a byte.
- A valid parse that returns its input allocates the same few bytes for a
  list of records as for one record. It allocates more only when something
  makes a new value:
  - a copy, when an entry changed or a key is dropped
  - the string `to_lower_case` returns, whatever its case
  - the number `to_integer` gives when the engine boxes one, which it does
    past `2 ** 31 - 1` either way
  - the `-0` `to_integer` reads before giving `0`
  - under `to_integer({trim: true})`, a copy of a string that holds U+0085
  - a `memo_union`'s memo, when it is probed
- Allocation depends on what else the process has run. A parse whose call
  sites have seen one schema can be inlined and its context removed, and
  reads less than the same parse among many schemas: see
  [grading.md](grading.md).
- Time is not exact. Trust group means and realistic cases over one fast case,
  and quiet the machine before recording a result. One process's reading of
  one function is a draw: the same code loaded twice can settle several
  percent apart on a case and stay there. `grade` measures that beside every
  figure, as a case's floor and a summary's A/A, among instances in a process
  and, for the cases it times apart, among processes. `benchmark`,
  `benchmark:harvest`, and `benchmark:survey` repeat the whole in fresh
  processes and print each figure's spread, which comes from a few passes: a
  gap inside it is not a finding, and one just outside it is not much of
  one. `benchmark:allocations` times building a schema once in each of its
  processes, three per library by default, so its spread comes from fewer
  readings than a timing's, and
  `benchmark:wasm` times once in one process, so a small gap on a single row
  there is not a finding.
- Valibot's bundles carry what this library leaves out or makes opt-in:
  messages looked up by language, the failed value in each issue, and a
  Standard Schema property on every schema. What else isn't like-for-like is
  [below](#comparing-like-with-like).
- Cold start reports work inside the process, which resolves sub-millisecond
  gaps. The whole process over bare is also reported, but can't be told from
  zero inside the bare process's own spread. Each stage is processes of its
  own, and its figure the median of those, so a stage can read a little under
  the one before it when the work between them is less than how far the
  samples of a stage spread: a stage is above the one before it only by more
  than that. The tenth and hundredth parses
  run code the engine is still compiling, so they move with when it
  decides to optimize, and a process's first hundred parses are a figure of
  their own, not a hundred of the warmed timings.
- Peak memory is `VmHWM`, not `maxRSS`, which a child inherits from its parent.
- Heap figures are for one Node version and architecture. V8 only throughout.

## Comparing like with like

Each was checked against the installed library's source:

- **Plain Zod's object parser is generated code.** Classic `zod` makes its
  objects with `$ZodObjectJIT`, which compiles a parser with `new Function`
  on a schema's first parse if the environment allows eval. `zod_compiled`
  is its compiled mode (Zod calls it ahead-of-time, though it compiles as the
  schema is built), `z.compile` on each scenario's root, which makes
  a clone whose `safeParse` runs a generated parser that builds the output of
  a valid input, and hands an invalid one to the regular parser; `z.validate`
  runs an assert-only validator generated beside it. It is `z.compile` per
  root and not the global `import "zod/compile"`, which would compile plain
  `zod`'s schemas too in a process that loads both. Its bundles carry the
  compiler, and its cold start compiles while the schema is built.
- **`fuz_schema_compiled` is this library and its compiler**, see
  [this library compiled](#this-library-compiled): compiled code on a valid
  input and as a guard, the interpreter's parse on an invalid one, and the
  compiler in every bundle, creation, cold start, and retained total.
- **`zod_compiled` has no time when `z.compile` hands the root back.** It
  hands back a root it can't compile unchanged, which the recursive
  `type_json` is. Timed in `zod_compiled`'s process, that root is neither
  library's figure: Zod's runtime parser, in a process of compiled schemas,
  reads its valid parse well above the `zod` column, mostly in collection, so
  `npm run benchmark`'s tables print `-` for it there, and the survey
  and the harvest do the same for theirs. The page's mean of a parse time
  counts the row all the same, with the `zod` column's time standing in for
  it, since Zod's parser is what runs there, and says so once, under the table
  of times and in the landing page's table of libraries: left
  out, the one real schema would be in no library's mean. That time is the
  lower of the two, so the stand-in favors `zod_compiled`. The survey and the
  harvest leave such a row out of their means (`compile_zod_root` in
  `zod_compile.ts` is the one test). The other benchmarks print a figure for
  it, and it is what it says: the bundle of `type_json` carries the compiler
  it can't use, cold start's import and create pay for the compiler and the
  attempt, as do the creation figures of `benchmark:allocations` and the
  retained total, and its parse bytes and heap per further schema are close
  to those of Zod's own schema, which the root is. The type benchmark reads a module
  whole, not a scenario.
- **Zod Mini's objects never compile**: `zod/mini` makes them with
  `$ZodObject`, which has no generated parser.
- **TypeBox's rows are a `Check`** of its compiled validator, which stops at
  the first failure and builds no issues and no output, in every table but
  `issues`: its parse is a guard. Its objects allow keys they don't name unless made
  strict, so on the scenarios of a `strip_object` (`object_flat`,
  `object_copy`, `pipe`) its check never reads the input's other keys, where
  this library's parse enumerates them to know whether to copy, and copies
  if there are any. That loop and the copy are what the parse rows of
  those scenarios hold beyond TypeBox's work, and the guard rows hold both
  too: `is` runs the schema as a probe, and a `strip_object` enumerates and
  copies in one as it does in a parse. TypeBox has
  no compiled path that drops them: its `Parse` is its `Check`, returning
  the input, and its `Clean` is interpreted and deletes the keys from the
  input in place, which a timing cycling through copies would see only on
  the first lap. On `object_copy` it fills in no default and lowercases
  nothing either, since it builds no output. Its strict objects compare the
  count of the input's own keys with the entries', the check
  [declined here](declined.md#the-unknown-key-check-by-counting-the-keys-compiled).
- **Valita returns its input too**, when nothing changed, so on a strict or
  identity scenario its parse row is a check, as this library's is. What it
  does with a key the schema doesn't name is an option of each parse and not
  of the schema, `strict` by default: its scenarios that drop one parse with
  `{mode: 'strip'}`. It has no guard of its own, so its guard rows are its
  parse.
- **A row of invalid input reads only whether the parse failed**, and a
  library that works its issues out when they are read has built none by
  then. Valita's failed parse holds a tree of the failures, whose leaves were
  made with the schema, and builds the list, each issue with its path, when
  `issues` is read. ArkType's call returns errors it works out by a second
  walk when they are read. So their rows of invalid input are near a guard's
  cost, which is what a caller that only branches on the result pays. The
  `issues` rows are the same parse with the issues counted, so every library
  has worked out each failure and where it is: each is held to as many issues
  as this one reports (`src/test/benchmarks.test.ts`), except TypeBox, which
  reports one for each option of a union that matches none. TypeBox's row
  there is `Errors` after a `Check` that fails, the one place it builds any.
  The count is of the failures and not their text, which the libraries
  write at different times: Zod and Valibot write an issue's message in the
  parse, so both of their rows hold it; this library and Valita write none
  unless asked; and ArkType's `count` works its errors out without their
  text, which reading `issues` or `summary` writes, at several times the cost
  of its count. So the rows are level on finding the failures, and a caller
  that prints them pays for the text on top in the libraries that left it.
  This library's row of invalid input is `parse`, which builds its issues
  whether or not they are read, for the reasons
  [declined.md](declined.md#when-issues-are-built) gives: `is` builds none
  and stops at the first failure, and is timed on the valid input alone, in
  the guard rows.
- **ArkType's rows are generated code in either mode.** As it is imported a
  `type` compiles its definition with `new Function` when it is made, and its
  bundles carry its parser of definitions and that compiler. `arktype_aot` is
  the same definitions through `@ark/aot`'s bundler plugin, which writes each
  validator as the program is built: its bundles hold the validators and
  ArkType's runtime, and nothing compiles as it runs. A call of a type is its
  parse and `allows` its guard. A type that drops unknown keys returns a new
  object whether or not there is one to drop.
- **Sury's rows are generated code**: `parseAsResult` and, for a guard,
  `isInput`, each made with `new Function` when the scenario's schema is
  built, so its bundles carry its compiler and its cold start and creation
  pay for the compile. Its parse builds a new object of every key of its
  schema, so an optional key the input lacks is in its output as `undefined`,
  the one difference `src/test/benchmarks.test.ts` sets aside to hold its
  output to the others'.
- **A library that keeps one schema of a definition**, and hands it back
  when the same definition is built again, reads far lower on one definition
  built again and again than an app's distinct definitions cost it. ArkType
  does, for a `type` and not for a `scope`. So retained heap's figure per
  further schema and the creation figures of `benchmark:allocations` are read
  from [distinct definitions](#distinct-definitions), which it keeps each of.
- **A library that makes code pays each compile.** V8 keeps what it compiled
  of a `new Function`'s text and hands it back for the same text, so a
  library whose generated text is the same for two schemas would pay for one
  compile where an app's schemas, whose texts differ, pay each. Creation in
  `benchmark:allocations` and retained heap per further schema run under
  `--no-compilation-cache`, for a library whose text leaves the added key out
  and for the scenarios with no key to add, see
  [distinct definitions](#distinct-definitions). The bytes of a parse are
  read without the flag, which moved Zod's by up to about one percent, and
  the totals, of one schema each, too.
- **On a strict or identity scenario this library returns its input** where
  Valibot, Zod, Zod Mini, and Sury return a copy, so a parse row there compares a check with a
  check and a copy. The guard regime sets that aside: each library's guard on
  the valid input, `is` here and in Valibot, `z.validate` in Zod, TypeBox's
  `Check`. Valibot's `is`, and Zod's `z.validate` on a
  schema with no compiled path, still run the parser, which copies.

### Distinct definitions

What a schema costs to build and to hold is read from definitions that are
each their own, as an app's are: creation in `benchmark:allocations`, and
retained heap per further schema. `libs/distinct/` has a module for each
written library, every scenario's factory written again to take an index,
which names one more optional key of its schema, of a string. The key is the
first of its object, so no two definitions' objects share a shape in the
engine. `distinct.ts` has the type of such a module.

One definition built again and again reads less than an app pays. A library
that keeps a definition's schema hands the one it built back, and the engine
shares between objects of one shape what objects of different shapes each
hold. On `object_flat`, on Node 26.13, a figure per further schema of one
definition and of distinct ones: this library's 693 bytes and 1717,
Valibot's 2498 and 4033, ArkType's 132 and 8834.

What the figures still are not:

- **About a kilobyte of a figure is the method's and no library's.** Of this
  library's 1717 bytes and Valibot's 4033, the key's own entry is about 190
  and 700, a key whose name differs about 440 in both, and its place, first,
  about 400 in both: the engine's shapes for an object whose keys share no
  prefix with another's, and the name. An app's schemas pay the engine for
  their shapes too, by how far their keys differ, so the amount is real and
  its size is this method's: the most the engine shares nothing of. It is the
  same for every library, so it narrows every ratio, the most for the library
  that holds the least: Valibot's figure is 3.6 times this library's for one
  definition, and 2.3 times for distinct ones.
- **The definitions differ by one key.** What a library shares between
  schemas that are alike but for a key is still shared, and an app's schemas
  differ by more: by their keys, their nesting, and the schemas inside them.
- **`string` and `union` have no object**, so no key to add,
  `DISTINCT_UNVARIED`: their factories take no index and build the one
  definition. A library that keeps a definition's schema hands it back there,
  as it would for an app that writes `string` twice, and this library's
  `string` is a constant.
- **One object of a recursive scenario has the key**, and each schema of a
  scenario of many, so `type_json` differs in one of its options, and every
  schema of `app` is its own.
- **Machine code and bytecode are a part of it**, read apart and added on
  the page, see [Retained heap](#retained-heap). On Node 26.13 that part was
  tens of bytes to a few hundred for every library that interprets, on
  `object_flat` 751 bytes for this library compiled beside its 3628, and 1870
  for ArkType AOT beside its 5324, and on `type_json` 16 kB for this library
  compiled beside its 18 kB and 15 kB for its AOT guard beside its 4.9 kB.
  Without it a library that compiles a schema, this one's two modes among
  them, ranks as holding less than it does. It is for each schema parsed once:
  code the engine makes for a schema parsed many times is not in it.
- **A library built ahead of time has no factory to call with an index.** Its
  build writes each definition out: `to_guard_source` a guard from each schema
  this library's builders give, and `@ark/aot` a validator from each
  definition in a module written from the text of ArkType's factory, since
  the build step reads a definition from the text and can't write one whose
  key is computed as the program runs. A process that holds a count of them
  imports a bundle built for that count, so the figure is what each further
  written definition holds, its code among it if the engine has compiled
  it. It builds no schema as the program runs, so it has no figure for
  creation, `no_equivalent`: a cold start pays for what its module makes.
- **`grade` reads one definition.** Another version of this library has no
  module of distinct definitions, so the grader's figure per further schema is
  for the scenario's one definition in both versions, lower than
  `benchmark:heap`'s, and compared only with itself.

The scenario modules are not these: a bundle, a parse, and a cold start use
a scenario's factory in `libs/`, whose bytes a varying key would add to.
`src/test/benchmarks.test.ts` holds each factory by index to its scenario's
verdicts at any index, and to the text of the factory it is written from but
for the key.

### A built library

`arktype_aot` and `fuz_schema_aot` are modes a build step makes, so neither
has a module in `libs/`: `built_libs.ts` builds the two of each with rolldown
and a plugin, as the production bundle an app that precompiles ships.
`arktype_aot` is ArkType's, `libs/arktype.ts` and `libs/schemas/arktype.ts`,
through `@ark/aot`'s plugin, ArkType's runtime inlined: the plugin refuses to
leave the package external. `fuz_schema_aot` is this library's, through a
plugin of `built_libs.ts` that loads, in place of its two modules, the guard
`to_guard_source` writes of each schema of `libs/schemas/fuz_schema.ts`. The
scripts write the modules under `node_modules/.cache/fuz_schema`, never
committed, and build them again when the source module, a file of this repo
the build reads (`inputs` of `BUILT_LIBS`), the version of a package that
builds it, or the build itself changed.

- **A script that imports a library by name is given the built modules**, by
  `to_lib_module_path`: parse time, and allocation if it has a parse.
  A script that starts processes builds first, so a process that measures
  holds nothing of the bundler. `load_libs` (`libs.ts`) builds too, when the
  modules are stale.
- **A test builds them in a temporary directory of its own**, the `dir` of
  `load_libs`, `load_built_lib`, and `build_lib`, never the scripts' cache.
  `@ark/aot` keeps its own answer cache in `node_modules/.cache/ark`, which a
  test shares with the scripts; under the `gro` binary's box a test only
  reads it.
- **Every bundle is built from the source** with the plugin, not from the
  built module, so it holds its scenarios' validators and what of the runtime
  they reach.
- **It has no form that imports its package.** Cold start measures it bundled
  alone, and its `unbundled` cells say it has no such entry
  (`has_entry_form` in `child.ts`).
- **Its types are its source library's**: the build step leaves a
  definition's type as it was written, so the type benchmark reads the source
  library's two modules for it: the same instantiations, and a check time
  measured again.
- **`ark emit`, ArkType's form without a bundler, is not measured.** It writes
  one module of a source module's validators that imports `arktype/runtime`.
- **A built library's bytes grow with every schema, and the scenarios are
  small.** A library that compiles as it runs ships its compiler once and
  each schema as a short definition; a built one ships each validator written
  out, so its bundle grows by more for each further schema, and by more again
  for a union or a recursive type, whose written validators are long. Each
  scenario alone is one schema, or `app`'s few, which favors it: on `app` and
  the `all` column ArkType AOT's bundle is larger than this library
  compiled, and an app of many schemas is further along. The growth tables
  show how far, for both built libraries. Cold start and memory held load
  that module, so they pay for each validator too. A parse's time doesn't:
  both kinds run compiled code.

### Typia, not benchmarked

Typia writes its validators from TypeScript types as the program is built,
through the `ttsc` compiler. It was run through every benchmark scenario in a
copy of this repo, typia 15.5.0 on Node 26.13, and left out:

- **It adds no new result.** Its validators were about level with Sury and
  this library compiled on valid input and as a guard, and slower than both
  on invalid input, where this library as it is imported was faster too. Its
  bundles grow with each schema as ArkType AOT's do.
- **Its build is the heaviest in the set.** `ttsc` needs TypeScript 7 and
  compiles a Go plugin on its first build, and the toolchain is far larger
  than any other devDependency.
- **Several of its figures would not be like for like.** It has no
  transforms or defaults, so `object_copy` would only be a check, and it
  strips no keys. A type has no runtime schema to create, so creation, memory
  per further schema, and the type benchmark have nothing to measure. Its
  validators are calls run as their module loads, which a bundler can't
  drop, so a module of many ships them all.
- **Its issues hold the value that failed**, which this library's never do.

## wasm

`npm run benchmark:wasm` needs `npm run build:wasm` first. When the wasm is
missing or older than a Rust source, a manifest, `Cargo.lock`,
`rust-toolchain.toml`, or `package.json`, it prints NOT RUN and exits with 1,
and never a table.

- **The schema** is an array of the `strict_nested` scenario's object, given
  to the wasm through `to_schema_json`.
- **The payloads** are generated: one item, about 10 KB, and about 4 MB, each
  valid, with a bad first element, and with a bad last element, though the
  one item has no last. The large size is run again with strings that are
  mostly not ASCII, because the glue transcodes ASCII and everything after
  the first unit that isn't by different routes.
- **A pair shares one holding**, and a ratio never crosses them:

  | Holding | JS | wasm |
  |---|---|---|
  | a string | `JSON.parse`, `is` | `matches_json(text)`, or `encodeInto` the handle's buffer then `matches_json_input` |
  | bytes | the faster of `TextDecoder` and `Buffer.toString`, then `JSON.parse`, `is` | `matches_json_bytes(bytes)`, or `set` into the handle's buffer then `matches_json_input`, or `matches_json_input` alone with the bytes already in place |

- **The reference rows** are `JSON.parse` alone, `is` alone on the parsed
  value, and for a valid payload the wasm verdict followed by `JSON.parse`,
  which is the cost when the value is wanted after all.
- **`matches_json_input` alone** is what a source that writes into the module's
  memory would pay. The gap between it and the row with `set` is what the
  copy costs.
- **The `encodeInto` row validates as UTF-8 what the encoder just wrote**,
  because `matches_json_input` is a byte entry point. `matches_json(text)` does not.
- **Before any timing**, every row's verdict is asserted, and every fixture
  is run through every wasm entry point. See [rust.md](rust.md#the-wasm-build).
- **The last lines are the summary**, each figure a wasm row's time over the
  JS of its holding, all of the large payloads:
  - **The stop signal** is the payload with a bad first element, ASCII and
    then not. These rows measure early exit: the wasm stops validating at
    the bad element, though a string is transcoded whole before that, and the
    JS parses the whole text before it looks.
  - **The equal-work figures** are the rows that hold bytes, on the valid
    payloads and those with a bad last element, ASCII and not. Both sides
    read the whole text there.
  - Then the size of the `.wasm`, raw and gzipped.

  A difference under 10% is not a win: nothing here measures its own noise.

## Extending

- A scenario: a name in `ScenarioName`, an entry in `SCENARIOS`, a
  `scenario_<name>` export in every module under `libs/`, a
  `schema_<name>` export in every module under `libs/schemas/`, and a
  `distinct_<name>` export in every module under `libs/distinct/`, with the
  key on its object, or its name in `DISTINCT_UNVARIED` if it has none.
- A library:
  - a module in `libs/`
  - its schemas module in `libs/schemas/`, with its `to_guard`, its
    `to_issues`, and its `to_output` if it returns one
  - its module of [distinct definitions](#distinct-definitions) in
    `libs/distinct/`
  - an entry of `load_libs` (`libs.ts`)
  - its name in `LIB_NAMES` (`lib_names.ts`), which the process and type
    benchmarks read and `src/test/benchmarks.test.ts` holds `load_libs` to
  - its entry in `RESULTS_LIB_INFO` (`results_plan.ts`), with a note for each
    kind of figure that is not like another library's
  - for a new library, its package in `COMPARED_LIB_PACKAGES` (`machine.ts`),
    whose versions the header of each script that measures every library
    prints

  A library in another mode, like `zod_compiled` and `fuz_schema_compiled`,
  follows its library in `LIB_NAMES`, takes a label that begins with its
  library's, and has its factories held to its library's text. A mode a
  build step makes is an entry of `BUILT_LIBS` (`built_libs.ts`) with its
  plugins in `load_build_plugins`, and an entry of `load_libs` (`libs.ts`)
  through `load_built_lib`, in place of the two modules, see
  [a built library](#a-built-library). A library with a guard and no parse
  goes in `GUARD_ONLY_LIBS`, and one with no guard of its own, whose guard
  rows are its parse, in `NO_GUARD_LIBS` (`lib_names.ts`): each has cells
  that say so when it has no equivalent.
- A survey shape: an entry in `SURVEY_SHAPES`, with a builder for each
  library or a reason one has none, a reason when this library compiled has
  no form of what its builder calls, and for every input its verdict and what
  the parse of it does.
- A case: an entry in a group in `cases.ts`, with the path it takes, which
  `grade` and `src/test/cases.test.ts` check. Add to `real` only what is a
  shape of its own: every case there moves what speed is judged on. A path
  case goes in at the size its group already uses, and a schema whose cost
  is near a parse's fixed cost goes in `each`.
- A new export's cases: in a group of their own, or each as a `CaseBuild`
  (`{name, build}`) that makes its schema inside `build`. A group is built
  under one `try`, so a case written into it that the baseline can't build
  drops the whole group from the baseline, and its other cases compare on
  nothing. A case the baseline lacks is measured for the new version alone,
  see [grading.md](grading.md). Grade the export with `--class feature`, and
  give it a scenario, which compares it with the other libraries. A `build`
  whose export is made without a throw when a version lacks it, as when it
  is a step of a `pipe` or the item of an `array`, checks for it itself, or the
  version's process fails at the case's first parse.
- Add no harness imports or work to a generated process module but what
  cancels between the readings a figure is taken from, as an export's
  `PROGRAM` does in [retained heap](#retained-heap). The bare baseline is
  that module with no library.

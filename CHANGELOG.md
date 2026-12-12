# @fuzdev/fuz_schema

## 0.8.0

### Minor Changes

- **breaking** feat: `one_of` is `literals`, `variant` is `tagged_union`, and the metadata readers are renamed ([bcadbbc](https://github.com/fuzdev/fuz_schema/commit/bcadbbc))
  
  - rename `one_of` to `literals` and `OneOfSchema` to `LiteralsSchema`, with schema and issue kind `'literals'`
  - rename `variant` to `tagged_union` and `VariantSchema` to `TaggedUnionSchema`, with schema and issue kind `'tagged_union'`
  - in `introspect.ts`, rename `get_schema_meta` to `resolve_schema_meta`, `find_schema_meta` to `collect_schema_meta`, and `FindSchemaMetaOptions` to `CollectSchemaMetaOptions`
  - the object helper types are named for their exports: `SchemaObjectOutput` and `SchemaObjectInput` are `SchemaEntriesOutput` and `SchemaEntriesInput`, and `SchemaStrictObjectOutput` and `SchemaStrictObjectInput` take the freed names; a consumer of the old `SchemaObjectOutput` or `SchemaObjectInput` still compiles, and gets `Record<string, never>` for no entries

## 0.7.1

### Patch Changes

- perf: a compiled guard skips a trailing `to_lower_case` whose output nothing reads ([36deb85](https://github.com/fuzdev/fuz_schema/commit/36deb85))
  
  - `compile_guard` and `to_guard_source` leave out a `to_lower_case` that ends a `pipe` after a `string`, as a lowercase string can't change a guard's verdict
  - the step still runs where no `string` step comes first, as the interpreter throws there on a value that is no string
  - on a string whose lowercase is longer than the engine's longest string, `is` throws a `RangeError` and the guard answers, a difference from the interpreter declared in `docs/design.md`

## 0.7.0

### Minor Changes

- **breaking** fix: `Branded` and `Flavored` of `unknown` keep `null` and `undefined` ([20dc315](https://github.com/fuzdev/fuz_schema/commit/20dc315))
  
  - `Branded<unknown, N>` is `Brand<N> | null | undefined`, as `brand(unknown, N)` passes `null` and `undefined` through, and `Flavored<unknown, N>` is `unknown`: each was an object type that ruled both out
  - `Branded<T, N>` of a type parameter is read by the parameter's constraint: with `T extends string` it assigns to `Branded<string, N>`, which was refused
- **breaking** fix: an entry typed as a union of schemas has its key optional where one of them leaves it out ([20dc315](https://github.com/fuzdev/fuz_schema/commit/20dc315))
  
  - `object({a: flag ? optional(string) : string})` outputs `{a?: string | undefined}`, as a parse of `{}` can give `{}`: the key was required
  - so does a `nullable` of a schema typed as such a union, and a `pipe` that starts with one
  - an entry typed `never` has its key required and typed `never`, where it was optional
- **breaking** fix: metadata cleared with `undefined` reads as cleared in `introspect.ts` ([20dc315](https://github.com/fuzdev/fuz_schema/commit/20dc315))
  
  - `get_schema_meta` and the `description` of `get_schema_fields` give `undefined` where an outer layer has the key as `undefined`, whatever a layer under it holds, as `to_json_schema` already wrote it
  - `find_schema_meta` leaves out the values of the layers under such a layer, and still reads the options, later `pipe` steps, and parts they hold
- **breaking** fix: `SchemaAction` and `SchemaRefinement` take the output first, and three helper types are renamed ([20dc315](https://github.com/fuzdev/fuz_schema/commit/20dc315))
  
  - `SchemaAction<Output, Input>` and `SchemaRefinement<Output, Input>`, as `Schema` is: swap the first two type arguments wherever both are written
  - `EntryTakesMissing`, `EntryLeavesMissingOut` and `PipeStartsOptional` are `SchemaEntryTakesMissing`, `SchemaEntryLeavesMissingOut` and `SchemaPipeStartsOptional`
  - `Flavor`, `Brand`, `Flavored` and `Branded` take a `string` name, as `flavor` and `brand` do, and no symbol or number
- **breaking** fix: `regex` throws a `TypeError` for a pattern with the `g` or `y` flag ([20dc315](https://github.com/fuzdev/fuz_schema/commit/20dc315))
  
  - either flag has a test start where the last one ended, so a `y` pattern took strings it should refuse and a `g` pattern refused every other string it should take
  - drop the flag from the pattern: a `regex` tests a whole string once

### Patch Changes

- perf: compiling a schema held in many places asks each schema once ([20dc315](https://github.com/fuzdev/fuz_schema/commit/20dc315))
  
  - `compile_guard`, `compile_parse` and `to_guard_source` took time that doubled with each level of a schema that holds the level below twice, and wrote an unused `Set` for a long `one_of` at each level of unions or wrappers around it
- fix: a `union`, `memo_union` or `variant` of no options is written as `{not: {}}` and reads as `never` ([20dc315](https://github.com/fuzdev/fuz_schema/commit/20dc315))
  
  - `to_json_schema` wrote `{type: []}` and `{oneOf: []}`, which are not valid JSON Schema
  - `format_schema_type` gave an empty text for one, and for a `one_of` of no values
- fix: `format_issue_with_value` reads nothing of the input for an issue whose `message` is its text ([20dc315](https://github.com/fuzdev/fuz_schema/commit/20dc315))
- fix: `to_guard_source` names the `variant` when it refuses one for its discriminator ([20dc315](https://github.com/fuzdev/fuz_schema/commit/20dc315))
  
  - for a discriminator that is no `literal`, the refusal named an entry of the option written before it
  - for a `literal` whose value can't be written, as a symbol, it names the `variant` too, where it named the `literal`

## 0.6.1

### Patch Changes

- feat: `compile.ts` compiles a schema to a guard and a parse of straight-line code ([09bc31d](https://github.com/fuzdev/fuz_schema/commit/09bc31d))
  
  - `compile_guard(schema)` returns a function that gives what `is` gives, and `compile_parse(schema)` one that gives what `parse` gives: the same output, the input itself where nothing changed, and `parse`'s issues for an input that fails
  - it is a module of its own, `@fuzdev/fuz_schema/compile.ts`, which makes its functions with `new Function`: where that is refused, or where compiled code runs out of stack, the interpreter answers
  - it throws on a schema the library can walk in time exponential in the depth of an input, naming where and what to write instead: a recursive `union` two options of which could walk one array or object again, unless a `literal` entry first in each object schema tells them apart, and a recursive `pipe` two steps of which walk on. A `memo_union` is never refused, and what compiles is bounded on an input that is a tree by the size of the input times its depth and a factor of the schema, but for what a kind of one's own or a `check` walks
  - a `check`, a `transform`, and a `with_default_fn` that ran before a failure, or that threw a `RangeError` in a schema that holds a `lazy`, a `memo_union`, or a kind of one's own, run again in the interpreter, and a getter or a `Proxy` can tell what is read of the input
  - `is_memo_union(schema)`, a new export of `schema.ts`, says whether a schema was made by `memo_union`, which its `kind` doesn't: a `flavor`, a `brand`, a `meta`, and a `message` of one are told too, and so is a `union` given a `memo_union`'s own options array, which `compile.ts` then takes for one
- perf: an object schema's inferred types cost the type checker fewer instantiations ([57e0eb5](https://github.com/fuzdev/fuz_schema/commit/57e0eb5))
  
  - every inferred type is as it was, and so is every declaration a consumer emits from them
- feat: `to_guard_source` writes a schema's guard as the text of an ES module ([f02f98b](https://github.com/fuzdev/fuz_schema/commit/f02f98b))
  
  - `to_guard_source(schema, name)`, in `@fuzdev/fuz_schema/compile.ts`, returns a module that exports a function giving what `is` gives, for a build to write to a file: no `new Function` where the guard runs
  - the module imports `uuid`, `iso_datetime`, and `to_integer` from the library where the schema uses them, from a specifier a third argument can change, and imports nothing where it doesn't
  - it throws on what has no text, naming the kind and the path: a `check`, a `transform`, a `with_default_fn`, a kind of one's own, what a compiled guard hands to the interpreter, and all that `compile_guard` throws on
  - the text is JavaScript that a TypeScript file can hold and a linter passes over, and the guard returns a boolean: a type predicate is a cast to the input type `is` narrows to, where it is imported
  - a written guard that runs out of stack throws the `RangeError`, where `compile_guard`'s asks the interpreter, and for a recursive schema whose object has many entries it can run out at a depth `is` answers
- perf: an object entry that is a `pipe` starting with an `optional` parses faster when its key is there ([03ac7d4](https://github.com/fuzdev/fuz_schema/commit/03ac7d4))
  
  - an entry such as `s.pipe(s.optional(s.string), s.check(fn))` costs less to parse where a program holds many schemas
  - every `pipe` holds less memory once made
  - `pipe` is a few bytes larger in a bundle

## 0.6.0

### Minor Changes

- **breaking** fix: an inferred object type decides each key by its own entry, and is never `readonly` ([bda2da3](https://github.com/fuzdev/fuz_schema/commit/bda2da3))
  
  - a known key beside an index signature is optional exactly where its own entry is: `{a: StringSchema} & Record<string, OptionalSchema<NumberSchema>>` gives `a: string`, and `{a: OptionalSchema<NumberSchema>} & Record<string, StringSchema>` gives `a?: number | undefined`, where 0.5.7 gave the reverse of each
  - entries typed `readonly`, by `as const` or a `const` type parameter, give properties that can be assigned, in the output and the input, as before 0.5.7
  - `loose_object` and `object_with_rest` over a union of entries give one type for each member of the union, as `object` and `strip_object` do, where 0.5.7 gave every combination of the members' keys
  - in a generic function, a known key of `SchemaObjectOutput<{error: StringSchema} & T>` or `SchemaObjectInput<…>`, or of a `loose_object`'s output over the same entries, is read with its entry's type, where 0.5.7 refused the read or gave `unknown`
  - a correction to the notes of 0.5.7, which said its object types were as before: it typed a known key beside an index signature, which earlier versions left out of the type, and spread `loose_object` and `object_with_rest` over a union of entries, which earlier versions typed by the keys every member shares and the index signature

### Patch Changes

- feat: add `keyed_record(key, value)`, a record whose keys are checked by a schema ([8714333](https://github.com/fuzdev/fuz_schema/commit/8714333))
  
  - every own key is run through `key`, a schema of strings, and what it gives is the output's key: `s.keyed_record(Uuid, Cover)` outputs `Record<Uuid, Cover>`, each key lowercase where `Uuid` lowercases
  - no key is needed: a `one_of` or a `literal` key types each key as optional, as Valibot's `record` of a `picklist` and Zod's `partialRecord`
  - a key `key` refuses is an issue of kind `invalid_key` at the key, with the key schema's `expected` and `received`, `'string'` unless a step of `key` changed the type, and `value` is not run on its value; `get_issue_value` gives the last key of its path, the key unless `key` added to the path with a `check_at`, so `format_issue_with_value` writes the key
  - a failed `union` names an option of a kind defined outside the library whose name holds `object`, `record`, or `variant`, as `invariant`, as `object` in its `expected`, where it named it by its kind
  - `to_json_schema` writes it as Zod's `partialRecord`, with the key schema as `propertyNames`, and `to_schema_json` refuses it, as it refuses `object_with_rest`
- fix: `to_schema_json` names where a schema that nests too far or comes back to itself is ([5fed330](https://github.com/fuzdev/fuz_schema/commit/5fed330))
  
  - a schema with more wrappers, lazies, unions, and pipes around one value than `SCHEMA_JSON_MAX_NESTING` is named at its own path, such as `/schema/def/deep/def`, and not at `/schema`
  - a schema that comes back to itself without reading into the value is named at the definition it comes back through, such as `/defs/$0`, and not at `/schema`
- feat: add `to_integer(options?)`, an action that reads an integer from a string ([b52446c](https://github.com/fuzdev/fuz_schema/commit/b52446c))
  
  - `s.pipe(s.string, s.to_integer(), s.min_value(1), s.max_value(1000))` takes `'42'` and gives `42`: an optional sign and ASCII digits, Rust's `str::parse::<i64>`, where Zod's `z.coerce.number()` and Valibot's `toNumber` read `Number`'s, so `''`, white space, `1e3`, `0x10`, and `1.0` fail
  - the digits must spell a safe integer, so no string rounds to another, and a `-0` gives `0`
  - `unsigned: true` refuses a `-`, and `trim: true` takes Unicode white space around the digits, as Rust's `str::trim` drops it
  - its issue is of kind `to_integer`, expected `a safe integer in decimal digits` or `an unsigned safe integer in decimal digits`
  - `to_json_schema` writes it as an `integer` within the bounds after it, and on the input side as a `pattern` of exactly the strings it reads within them; `to_schema_json` refuses it

## 0.5.7

### Patch Changes

- fix: declaration maps resolve to the shipped source, so go-to-definition lands in `src/lib` ([682a2eb](https://github.com/fuzdev/fuz_schema/commit/682a2eb))
- fix: a doc comment on an object schema's entry reaches the inferred output and input types ([8517cb2](https://github.com/fuzdev/fuz_schema/commit/8517cb2))
  
  - an editor shows the comment written on an entry for the property of `Infer<typeof Schema>` and `InferInput<typeof Schema>`, and goes to the entry as its definition
  - for `object`, `strip_object`, `loose_object`, and `object_with_rest`, and for an interface that extends `SchemaStrictObjectOutput` or another of the object output and input types
  - the types themselves are as before, and so is a declaration emitted from them
- feat: add `format_issue_with_value(issue, input)`, which writes the value that failed in place of its type ([a0cc50c](https://github.com/fuzdev/fuz_schema/commit/a0cc50c))
  
  - `kind: expected "function" | "variable", received "funtion"`, for a string, a number, or a boolean that `get_issue_value` finds in `input`
  - a string is quoted as JSON, so a `\n` or `\r` can't add a line, and cut at 32 code units with `…` after the quote
  - an `unknown_key` or a `missing_key` issue, any other value, an issue `get_issue_value` can't find the value of, and an issue with a `message` read as `format_issue` writes them
  - a `SchemaError` never holds the input, so the text is built where the input is held: `error.issues.map((issue) => s.format_issue_with_value(issue, input))`
- feat: every schema's type is named for its factory, so declarations and hovers print it by name ([ea0da18](https://github.com/fuzdev/fuz_schema/commit/ea0da18))
  
  - `s.object(entries)` is an `ObjectSchema<typeof entries>`, `s.array(schema)` an `ArraySchema<typeof schema>`, `s.string` a `StringSchema`, and so on for every schema but `pipe`, with `BrandSchema`, `FlavorSchema`, and `SchemaPipeDef` for a `pipe`'s `def`: a declaration emitted for an exported schema no longer writes out the output and input of each schema it holds
  - a `pipe` is still a `PipeSchema` of the output its steps compute, which a declaration writes out: name it as `interface StampedSchema extends s.PipeSchema<Stamped, UserSchema> {}`
  - the inferred output and input types are as before, and code that names a schema's type as `Schema<…>` still compiles
  - to name an exported object schema's type, `interface UserSchema extends s.ObjectSchema<typeof UserEntries> {}`, and a `variant` of named options needs no annotation, see the README's § Exporting schemas from a library
  - a package that emits declarations against this version prints these names, so its consumers need this version or later: raise the floor of its range on fuz_schema when it rebuilds, as under `skipLibCheck` an older install reads the missing names as `any`, with no error
- fix: declare no `engines`, so an install on a Node older than 24.14 no longer warns `EBADENGINE` ([682a2eb](https://github.com/fuzdev/fuz_schema/commit/682a2eb))
  
  - the library calls no built-in newer than Node 20 has: `Array.prototype.toReversed` when `message` is given a function, and `String.prototype.isWellFormed` in `to_schema_json`
  - an install under `--engine-strict` on such a Node no longer fails
- fix: a `pipe` that starts with an `optional` gives `undefined` for a missing key, never the value it read ([dd2a2ae](https://github.com/fuzdev/fuz_schema/commit/dd2a2ae))
  
  - as an object entry, a `Proxy` that says the key is missing and gives a value for it no longer puts that value, which no schema ran on, in the output: the key reads `undefined`
  - every other input parses as before
- perf: `uuid` checks a string in less time, with the same grammar ([242ff16](https://github.com/fuzdev/fuz_schema/commit/242ff16))
  
  - it accepts and refuses the same strings, and `to_json_schema` writes the same `pattern`
  - a bundle that uses `uuid` is larger by about 60 to 80 gzipped bytes
- fix: a `SchemaError` thrown by `parse_or_throw` counts every failure, not only the issues built ([431ac8f](https://github.com/fuzdev/fuz_schema/commit/431ac8f))
  
  - an input that failed five hundred times reads `and 490 more`, where it read `and 90 more`; `error.issues` still holds the first hundred
  - `new SchemaError(issues, fails)` takes the count as an optional second argument; without it the message counts the issues given, as before
  - `parse`'s result is unchanged, and the error has no new field

## 0.5.6

### Patch Changes

- feat: brands and flavors compose, so a brand of a branded schema is a narrower brand ([47c60ed](https://github.com/fuzdev/fuz_schema/commit/47c60ed))
  
  - `Branded<Branded<string, 'A'>, 'B'>` was `never`: it now holds both, and assigns to `Branded<string, 'A'>` but not the reverse, as zod's brands do; `brand(PathSchema, 'DirPath')` infers it
  - a flavor of a flavored type, and a brand and a flavor together, keep composing as before; only a brand of a brand is new
  - the name of `Flavored`, `Branded`, `Flavor`, and `Brand` is constrained to `PropertyKey`, and a union of names now marks with every one of them, not any one
  - a generic `<N extends string>(x: Branded<S, N>, y: Branded<S, N>)` called with two different brands is now refused; it inferred a union before
  - a brand with a wide name (`Branded<string, string>`) no longer stands in for a specific brand
  - types only: a parse, the bundle, and `null` and `undefined` passing through unmarked are unchanged

## 0.5.5

### Patch Changes

- fix: type an empty `object` and `strip_object` as `Record<string, never>`, not `{}` ([7fba2cb](https://github.com/fuzdev/fuz_schema/commit/7fba2cb))
  
  - `{}` is any value but `null` and `undefined`, so a value typed by `Infer<typeof object({})>` could be `5`, and `@typescript-eslint/no-generated-empty-object-type` refuses it in generated code; zod's `strictObject({})` infers a keyless record too
  - `object({})` types as `Record<string, never>` in and out, as it refuses every key; `strip_object({})` outputs one and takes a `Record<string, unknown>`, as it drops every key of any object but an array
  - this changes existing inferred types: an empty object's output no longer takes a primitive or an object with keys
  - a schema with entries, a `loose_object`, and an `object_with_rest` keep their types, and a spread of an empty `def` beside other entries types as those entries alone
  - the new `SchemaStrictObjectOutput`, `SchemaStrictObjectInput`, and `SchemaStripObjectInput` name the types for emitted declarations

## 0.5.4

### Patch Changes

- fix: export `SchemaOfKind`, so a declaration emitted for a `brand` or `flavor` of a `pipe` compiles ([2b792fe](https://github.com/fuzdev/fuz_schema/commit/2b792fe))

  - `export const Uuid = s.brand(s.pipe(s.string, s.uuid), 'Uuid')` in a consumer with `declaration` on failed with TS4023, naming the unexported member of `SchemaNode`

- feat: add `check_at`, a `check` that reports its issue at a path below the value ([b412182](https://github.com/fuzdev/fuz_schema/commit/b412182))

  - `s.check_at('confirm', (v) => v.password === v.confirm)` fails as `check` does, with its issue at `confirm`, as Zod's `refine` with a `path`
  - `path` is a key or the keys from the value in, outermost first, typed by the value checked, so a typo fails to compile; the issue's path is from the root, and its `received` is the type of the value there
  - it is a `check` to every reader, `to_schema_json` and `to_json_schema` refusing it as they refuse `check`
  - a `pipe` stops at its first failing step, so of several `check_at`s one reports at a time, where Zod's `superRefine` reports each

- fix: type a key optional where a missing one matches, through the wrappers ([41e2373](https://github.com/fuzdev/fuz_schema/commit/41e2373))

  - this changes existing inferred types: a key typed required before can now be optional, so an inferred type assigned to one declaring that key required (`a: string | undefined`) no longer compiles; give the key `?:` there
  - a key is optional in the input type under a `nullable`, a `lazy`, a `pipe`, a `union`, a `flavor`, or a `brand` whose `optional`, `with_default`, or `with_default_fn` takes it missing, as the runtime has it: `object({a: nullable(optional(string))})` takes `{}`
  - it is optional in the output type where it can stay out: an `optional` reached the same way, a `pipe` that starts with one as the entry, a `pipe` or `union` that can give `undefined`
  - `with_default(optional(string), 'd')` outputs a `string`, as the default replaces the `optional`'s `undefined`, and `with_default(nullable(optional(string)), 'd')` a `string` or `null`; `with_default_fn` likewise for a `make` that never returns one. A `brand` or `flavor` of the `optional` is kept, as `s.with_default(s.brand(s.optional(s.string), 'B'), 'x')` outputs the branded string. Over any other schema the output keeps its type
  - `PipeSchema` carries its first schema in its type-only `~types`, as does a `flavor` or `brand` of one, and the new `EntryTakesMissing`, `EntryLeavesMissingOut`, and `PipeStartsOptional` name the reading for emitted declarations; `SchemaDefaultOutput` names a default's output

- feat: add `to_lower_case`, a pipe step that lowercases a string ([0d3a1a0](https://github.com/fuzdev/fuz_schema/commit/0d3a1a0))

  - `s.pipe(s.string, s.to_lower_case)` gives `toLowerCase()` of the string, as Zod's `toLowerCase` and Valibot's do, and never fails
  - the steps after it are given the lowercase, and it outputs a `string`: a brand or flavor goes around the pipe, as in `s.brand(s.pipe(s.string, s.uuid, s.to_lower_case), 'Uuid')`, and one of a step before it is dropped
  - `to_json_schema` writes no keyword for it, as Zod writes none, and refuses a step but a `uuid` after it on the input side and before it on the output side, which read another string than the document's, where Zod writes them; `to_schema_json` writes it after a `string`
  - alone, outside a `pipe`, it throws on a value with no `toLowerCase`, a missing key included

- feat: add `void`, the literal of `undefined` typed `void`, read as `s.void` ([b62383e](https://github.com/fuzdev/fuz_schema/commit/b62383e))

  - `(input: s.Infer<typeof s.void>) => ...` can be called with no argument, where a parameter typed `undefined` can't
  - it is `literal(undefined)` to every reader: `kind` `'literal'`, `def` `undefined`, refused by `to_schema_json` and `to_json_schema`
  - as an object entry it needs its key, as that literal does: `s.optional(s.void)` lets it be missing

## 0.5.3

### Patch Changes

- feat: `to_json_schema` writes a schema as JSON Schema draft 2020-12, in zod's shapes ([fe66622](https://github.com/fuzdev/fuz_schema/commit/fe66622))

  - import it from `@fuzdev/fuz_schema/json_schema.ts`; `io: 'input'` describes what a parse accepts, `'output'` (the default) what it returns
  - what JSON Schema can't say throws, naming where, or with `unrepresentable: 'any'` is `{}` or left out of a `pipe`'s node: a `bigint`, a `check`, a `transform` on the output side, a step after a `transform` on the input side, a `regex` with flags other than `d` and `u` or whose source is no pattern under `u` or means something else there, as one holding a surrogate or an astral character does, which under `u` a quantifier or a range takes whole
  - metadata from `meta` is copied into the node of its schema, the outer layer winning; a key that is a keyword of JSON Schema, other than an annotation such as `title`, `description`, `examples`, or `default`, is refused
  - an `id` of metadata is copied as any other key, where zod moves the node into `$defs`
  - a `lazy` that comes back to itself without reading into the value is refused
  - `uuid` and `iso_datetime` write this library's grammars as their `pattern`, and a `with_default_fn` writes no `default`, nor that of what it holds
  - a `variant` is `oneOf` of the options it can pick, or `anyOf` where a discriminator is written as other than a `const`, as with `unrepresentable: 'any'`

- fix: `to_schema_json`'s refusal of an action after a step of another type reads as English ([a7a1cd0](https://github.com/fuzdev/fuz_schema/commit/a7a1cd0))

  - an action after a step of another type is refused with "the action is not for strings", "numbers", or "arrays", where it said "not for a string", "not for a number", or "not for a array"

## 0.5.2

### Patch Changes

- feat: add `uuid` and `iso_datetime`, format refinements of a string ([d0c0d1b](https://github.com/fuzdev/fuz_schema/commit/d0c0d1b))

  - `s.pipe(s.string, s.uuid)` takes an RFC 9562 UUID with a version from 1 to 8 and the RFC's variant, the nil UUID, and the max UUID, in either case
  - `s.pipe(s.string, s.iso_datetime)` takes an RFC 3339 date and time in UTC, as `2024-02-29T23:59:59.123Z`: a real date, seconds, a fraction of at most 9 digits, and `Z`, with no offset
  - each fails with an issue of its own kind, `uuid` or `iso_datetime`, and returns the string as given
  - alone, outside a `pipe`, each refuses any value that isn't a string; `to_schema_json` writes them only in a `pipe` of a `string`
  - `docs/formats.md` has the grammars and why each is the one it is

## 0.5.1

### Patch Changes

- feat: add `find_schema_meta`, every value of a metadata key anywhere in a schema ([f99cf53](https://github.com/fuzdev/fuz_schema/commit/f99cf53))

  - reads every schema a value can reach: wrappers, every step of a `pipe`, every option of a `union`, `memo_union`, or `variant`, and a `lazy`'s schema
  - `{structural: true}` also reads object entries, an `object_with_rest`'s `rest`, and what an `array` or `record` holds
  - each schema is read once, so a recursion through one schema object ends; values come depth first, outermost first, one for each schema object carrying it
  - metadata on the schema given to `message` is found, as `message` carries it over

- fix: `message` carries the metadata of the schema it is given to the one it returns ([b4faa1d](https://github.com/fuzdev/fuz_schema/commit/b4faa1d))

  - `get_meta(s.message(meta(x, m), 'text'))` is `m`, the same object, where it was `undefined`; `get_schema_meta` and `get_schema_fields` find it there too
  - `meta` on the result merges onto that metadata, as on any schema, so `meta` goes inside or outside `message` alike
  - the schema given is left as it was

- perf: a bundle that uses `union` is smaller ([1cea0d9](https://github.com/fuzdev/fuz_schema/commit/1cea0d9))

## 0.5.0

### Minor Changes

- **breaking** fix: a failing parse reports at most a hundred issues, so deep input can't exhaust memory ([d276d50](https://github.com/fuzdev/fuz_schema/commit/d276d50))

  - `parse` and a Standard Schema's `validate` return the first hundred issues of an input that fails more often, with nothing to say more were found, and `parse_or_throw`'s `SchemaError` carries the same hundred
  - a deep input with many failing values at the bottom held memory in the product of its size and its depth: a 206 KB JSON text held over a gigabyte
  - a `SchemaError`'s message lists the first ten issues and then `and N more`, where it listed every one: `error.issues` has every issue the parse reported
  - a custom schema's `run` that reads `ctx.issues` from a count finds an issue only below the hundredth: past it `fail` counts the failure and builds none

- **breaking** feat: `message` labels every issue of the schema it wraps, its children's included ([b263ab4](https://github.com/fuzdev/fuz_schema/commit/b263ab4))

  - an outer `message` now sets its text on every issue beneath it, at any path, that has no message yet, and on an object's `unknown_key` and a `variant`'s discriminator issue, as Valibot's `v.message` does
  - a `missing_key` of an entry is labeled by a `message` around the object too
  - the innermost `message` still wins: to keep a different text on a child, wrap that child in its own `message`
  - a `message` function is called for a child's issue too, with the value the wrapped schema was given and the issue's `path` relative to it, so `get_issue_value(issue, value)` finds the child's

- **breaking** fix: a failing `parse` of deep input with many issues no longer takes cubic time ([fb11b0c](https://github.com/fuzdev/fuz_schema/commit/fb11b0c))

  - a deeply nested input with many failing values at the bottom took time in the cube of its size, which a small JSON text could use to stall a parse: it now takes time in proportion to the paths it returns
  - a custom schema's `run` that reads `ctx.issues` sees each path innermost first, and one that reports a child's issues under a key pushes the key onto their paths, where before it prefixed it
  - a `message` function is handed a copy of the issue: changing its argument no longer changes the issue

- **breaking** fix: a `pipe` refuses an action whose input is narrower than the step before it ([ba43c41](https://github.com/fuzdev/fuz_schema/commit/ba43c41))

  - `pipe(nullable(number), min_value(0))`, `pipe(optional(string), min_length(1))`, and `pipe(unknown, min_value(0))` no longer compile: put the pipe inside, `nullable(pipe(number, min_value(0)))`, or start it with a schema of the type the action takes
  - an annotated `check` or `transform` in a `pipe` is refused when its parameter is narrower than what it is given, as `check((n: number) => ...)` after `nullable(number)`
  - `SchemaAction` is an interface that extends `Schema`, takes the kind and the `def` as its third and fourth type parameters, and every action is typed as one: a schema that isn't an action is no longer assignable to it, as `const a: SchemaAction<string> = string`
  - `message`, `meta`, `brand`, and `flavor` given an action return a `SchemaAction`, so `pipe(nullable(string), brand(regex(/n/), 'R'))` no longer compiles either
  - an action under `lazy` or `union`, or at the start of a `pipe` used as a step, is still checked by its input alone, as a schema is

### Patch Changes

- fix: `variant` refuses a `with_default` or `object_with_rest` option that its types let through ([6f83d7a](https://github.com/fuzdev/fuz_schema/commit/6f83d7a))

  - a `with_default` whose value is a schema or of type `any`, a `with_default_fn` whose `make` returns `any`, and an `object_with_rest` whose entries are of type `any` no longer compile as an option
  - the `def` of `with_default` is typed `SchemaDefaultDef`, of `with_default_fn` `SchemaDefaultFnDef`, and of `object_with_rest` `SchemaObjectWithRestDef`, three new interfaces
  - the `def` types the wrappers, `object_with_rest`, and `variant` give are `readonly`, as `SchemaDefs` has them

- feat: add `memo_union`, a `union` linear in depth where recursive options walk the same children ([2e35c64](https://github.com/fuzdev/fuz_schema/commit/2e35c64))

  - `memo_union(options)` gives what `union(options)` gives, verdicts, outputs, and issues, and is of kind `union`, so `to_schema_json` and the readers take it as one
  - it keeps, for one parse, what it gave each object or array it was probed with: use it where two options could take the same object and reach a `lazy` before a `literal` tells them apart, and on each union of a chain of them
  - a `transform`, a `check`, or a `with_default_fn`'s `make` under it can run fewer times, and an object the input holds twice gets one output object in both places
  - the answer on an object is kept as the object's alone, which a getter, a `Proxy`, or a `check` with state can break

- feat: a `pipe` takes an action that accepts more than it is given, and a refinement keeps the type ([134fc09](https://github.com/fuzdev/fuz_schema/commit/134fc09))

  - `pipe(string, check((v: unknown) => ...))` compiles: an action as a step is checked by what it takes, as a parameter is, and any other step by its input, as before
  - `regex` and `check` are typed from the step before them, as `min_length` is: `pipe(literal('abc'), regex(/a/))` outputs `'abc'`, and a brand before them is kept
  - every action but `transform` is a `SchemaRefinement`, and a `pipe` outputs the type of the step before one: `pipe(one_of([1, 2]), integer)` outputs `1 | 2`; a `transform` is not assignable to a `SchemaRefinement`, and `message` and `meta` keep one: `pipe(one_of([1, 2]), message(integer, 'm'))` outputs `1 | 2` too
  - `check` takes a second type parameter, `check<V extends T, T = V>`, the first what it is given and the second what `fn` takes

- fix: a generic helper that pipes into an action emits a declaration that compiles ([52d9155](https://github.com/fuzdev/fuz_schema/commit/52d9155))

  - `<T extends Schema<string>>(x: T) => pipe(x, min_length(1))` emitted a `.d.ts` naming an undeclared `T_1`; it now names the exported `Uninferred`

## 0.4.0

### Minor Changes

- **breaking** fix: a failed `union` names its options as `received` names values ([95574f5](https://github.com/fuzdev/fuz_schema/commit/95574f5))

  - a `nullable` option reads as its schema and then `null`, so `union([nullable(string), number])` reads `expected string | null | number` where it read `expected nullable | number`
  - a `literal` or a `one_of` option reads as its values, written as they are standalone: `union([literal('a'), one_of([1, null])])` reads `expected "a" | 1 | null` where it read `expected literal | one_of`
  - `loose_object`, `strip_object`, `object_with_rest`, `record`, and `variant` options read as `object`, and an `optional`, `with_default`, or `with_default_fn` option as its schema
  - each part is named once by its text, so a `nullable`'s `null` and a `literal(null)` read as one `null`
  - code that matched a kind's name, such as `nullable` or `literal`, in a union's `expected` no longer finds it

## 0.3.0

### Minor Changes

- **breaking** fix: an action used as an entry or option is typed from `unknown`, not `any` ([202f445](https://github.com/fuzdev/fuz_schema/commit/202f445))

  - a `check` or `transform` with an unannotated parameter, as an object entry, a `union` option, an entry of a `variant` option, or a `message` there, is given `unknown`: `object({a: check((v) => v.foo)})` no longer compiles. Put it in a `pipe`, or annotate the parameter
  - `min_length` and `max_length` there take `{length: number}`, and `min_value` and `max_value` `number | bigint`, where all four were `any`
  - `SchemaEntries` and the schemas the factories and `parse`, `parse_or_throw`, and `is` take are typed `Schema`, of `unknown` output, where they were `AnySchema`. Every schema is still accepted, and a function generic over `T extends AnySchema` still passes its `T`

- **breaking** fix: a `pipe` that ends in an unannotated `check` infers its type as an entry or option ([a08e921](https://github.com/fuzdev/fuz_schema/commit/a08e921))

  - `object({name: pipe(string, check((v) => v.length > 0))})` infers `name: string`, and `v` is a `string`, where both were `any`, with any steps before the `check` too, in a `union` option, an entry of a `variant` option, and a `message` there
  - code that compiled through that `any` may now have type errors to fix, as a typo in the `check`'s function
  - a `pipe` no longer takes its output type from the type it is assigned or returned as: a `transform` that returns a single literal, as `() => 'a'` or `() => ({k: 'a'})`, now gives `string` or `{k: string}` there and needs `as const` or an annotated return. One that returns either of several strings, numbers, or booleans, as `(v) => (v ? 'a' : 'b')`, keeps them; either of several objects, as `(v) => (v ? {k: 'a'} : {k: 'b'})`, gives `{k: string}` and needs `as const` too

- **breaking** fix: a number that isn't finite is received as `NaN`, `Infinity`, or `-Infinity` ([9a70a76](https://github.com/fuzdev/fuz_schema/commit/9a70a76))

  - an issue's `received` is `'NaN'`, `'Infinity'`, or `'-Infinity'` for such a number, wherever it fails, where it was `'number'`: code that reads `received === 'number'` no longer sees them
  - so `number` refusing `NaN` reads `expected number, received NaN`, as in Zod, and `string` given `-Infinity` reads `expected string, received -Infinity`
  - `get_issue_value` names types the same way, and finds the value it did before

### Patch Changes

- fix: `record` leaves an own `__proto__` key that failed out of the copy it makes after it ([8ccf655](https://github.com/fuzdev/fuz_schema/commit/8ccf655))

  - an own `__proto__` key whose value fails, followed by a value the schema changes, no longer sets the copy's prototype: the parse fails at `__proto__` instead of throwing or calling a setter that prototype has

- fix: a failed `union` expects the options of a `union` or a `pipe` among its options ([9a70a76](https://github.com/fuzdev/fuz_schema/commit/9a70a76))

  - a `union` among the options adds its own, at any depth, so `union([string, union([string, loose_object({...})])])` reads `expected string | loose_object` where it read `expected string | union`
  - a `pipe` among them adds its first schema's, so `union([number, pipe(string, check(..))])` reads `expected number | string` where it read `expected number | pipe`
  - each kind is named once, where it first appears: `union([object({a}), object({b})])` reads `expected object`
  - any other option is its kind, as before: `nullable`, `literal`, and `lazy` among them

## 0.2.2

### Patch Changes

- feat: add `object_with_rest`, an object whose other keys are each validated by one schema ([72bc3dc](https://github.com/fuzdev/fuz_schema/commit/72bc3dc))

  - `s.object_with_rest({_: s.array(s.string)}, s.number)` matches `{_: [], a: 1}` and refuses `{_: [], a: 'x'}` at the key `a`, as Zod's `catchall` and Valibot's `objectWithRest` do
  - its other keys are its own enumerable string keys: an own `constructor` or `prototype` is validated as any other, as in Zod, and an inherited key is not, as in Valibot; an own `__proto__` key is left out unread, and an array is refused
  - the entries' issues come first, then the other keys' in the input's order; the output is the input when nothing changed, and a copy has the schema's keys first
  - `get_schema_entries` and `get_schema_fields` read its entries, and `format_schema_type` renders the rest as `[key: string]: ...`
  - `to_schema_json` refuses it, as the Rust crate doesn't carry it

## 0.2.1

### Patch Changes

- fix: metadata is shared by every copy of `meta.ts`, so no copy drops what another attached ([a6aec1a](https://github.com/fuzdev/fuz_schema/commit/a6aec1a))

  - `get_meta` reads metadata `meta` attached through any copy of the module: a second install, another version, a bundler's duplicate
  - the registry is a `WeakMap` on `globalThis` under `Symbol.for('@fuzdev/fuz_schema/meta')`: a copy of 0.2.0 or earlier keeps one of its own, and shares nothing with the rest: upgrade every copy to share
  - a bundle that never calls `meta` or `get_meta` still carries none of it

## 0.2.0

### Minor Changes

- **breaking** fix: `object`, `strip_object`, `loose_object`, `record`, and `variant` reject arrays ([07fcc96](https://github.com/fuzdev/fuz_schema/commit/07fcc96))
- **breaking** feat: for a custom schema, `ctx.issues` may be `undefined`, and `run` may get the key ([d2e9e22](https://github.com/fuzdev/fuz_schema/commit/d2e9e22))

  - `SchemaContext.issues` is `undefined` until the first failure: a `run` that reads it handles `undefined`, and reports a failure with `fail` as before
  - an object schema calls an entry's `run` with three more arguments, the object, the key, and `1`, which says the schema is the entry itself, typed in `Schema.run` as the optional `parent`, `key`, and `entry`
  - a `run` that reads them declares them as plain parameters, with no default and not as a rest: `nullable`, `union`, a `pipe` to its first schema, and `message` pass them on only to a `run` whose `length` says it takes them
  - a `run` of two parameters works anywhere, as before

- **breaking** feat: an issue no longer holds the value that failed, only its type name ([70d6c18](https://github.com/fuzdev/fuz_schema/commit/70d6c18))

  - `value` is replaced by `received`: `'null'`, `'array'`, or the value's `typeof`, so issues and `SchemaError` can be logged and kept without the input; `to_type_name` is removed, use `issue.received`
  - a `message` function is handed the value as a second argument: `message(schema, (issue, value) => text)`
  - add `get_issue_value(issue, input)`, which reads the value back out of the parsed input, returning `{ok: true, value}` or `{ok: false}`
  - `format_issue` and `SchemaError` quote a path key that isn't only word characters as JSON: `"a.b": ...` for a key named `a.b`
  - an issue's `path` is a new array at each level it is prefixed: a `message` function that keeps the `path` it is handed no longer sees the keys added after

- **breaking** feat: `picklist` is `one_of`, every kind is its export's name, and `def` is typed ([d2e9e22](https://github.com/fuzdev/fuz_schema/commit/d2e9e22))

  - rename `picklist` to `one_of`, with schema and issue kind `'one_of'`; `with_default` has kind `'with_default'`, was `'default'`
  - `optional` and `nullable` hold their schema as `def.schema`, as `with_default` does, where `def` was the schema
  - add the types of what each kind's `def` holds, `SchemaDefs`, `SchemaKind`, `SchemaDef`, `SchemaNode`, and `SchemaWrapperDef`, and the guard `is_schema`; a `pipe`'s `def` is typed `ReadonlyArray<SchemaNode>`
  - rename the types `Action` to `SchemaAction`, `Literal` to `SchemaLiteral`, `ObjectInput` and `ObjectOutput` to `SchemaObjectInput` and `SchemaObjectOutput`, and `Pipe` to `SchemaPipeFactory`; `Flatten` is no longer exported
  - `pipe()` with no schema throws, where it returned a schema that accepted anything

- **breaking** feat: a copy `loose_object` makes has the keys Zod's and Valibot's give, in their order ([38069e0](https://github.com/fuzdev/fuz_schema/commit/38069e0))

  - the schema's keys first, in the schema's order, then the input's own enumerable string keys the schema doesn't name, in the input's order; it was the input's order, with a key it lacked last
  - a schema key the input inherits or has as non-enumerable is an own key of the copy, where it was left out
  - a symbol key, and a `__proto__` key the schema doesn't name, are left out, where they were copied; an unknown key the input inherits is left out as before, as in Valibot and not Zod
  - a schema entry named `__proto__` is written as `object` and `strip_object` write it, which sets the copy's prototype, where it was an own key
  - the input still comes back as it is when no entry changed; a copy costs more than it did, most where the input has many keys the schema doesn't name

- **breaking** fix: `Flavored` and `Branded` keep the `null` and `undefined` of their type ([718d23e](https://github.com/fuzdev/fuz_schema/commit/718d23e))

  - `Flavored<string | null, 'N'>` is the flavored string or `null`, where it was the flavored string alone, and `Flavored<null, 'N'>` is `null`, where it was `never`
  - so `flavor` and `brand` around a schema whose output has either, as `nullable(string)` and `optional(string)` do, infer what the parse returns
  - a plain `null` or `undefined` is assignable to a branded type that has one
  - in generic code, of a type parameter neither is known to be absent: `Branded<T, 'N'>` with `T extends string` is not assignable to `Branded<string, 'N'>`, one with an unconstrained `T` is possibly `null` or `undefined`, and two flavors of one constrained `T` assign to each other
  - every other type is as before

- **breaking** feat: `number` refuses `Infinity` and `-Infinity`, and `finite` is removed ([8778d79](https://github.com/fuzdev/fuz_schema/commit/8778d79))

  - an infinity fails `number` wherever it is, as in Zod and not Valibot, with the `number` issue `NaN` gets, which reads `expected number, received number`
  - `finite` and its issue kind are removed, as `number` does what it did: write `number` for `pipe(number, finite)`
  - a `pipe` that starts with `number` stops there for an infinity, and a JSON text's `1e999`, which `JSON.parse` reads as `Infinity`, fails it
  - `integer` still takes an integer past the safe range, where `safe_integer` doesn't; a `literal` or a `one_of` of an infinity still matches it; and an infinity is still a bound of `min_value` and `max_value`

- **breaking** perf: `one_of` matches in constant time, whatever the length of its values ([21b21d3](https://github.com/fuzdev/fuz_schema/commit/21b21d3))

  - it holds a `Set` of its values, built when the schema is made: a few hundred bytes of heap for each `one_of`, more for a long list
  - `values` are read once, when the schema is made: changing the array afterwards changes `def` and not what the schema matches, where a value pushed onto it was matched

- **breaking** feat: a `pipe` that starts with an `optional` runs no step for a missing key ([ad44af1](https://github.com/fuzdev/fuz_schema/commit/ad44af1))

  - as an entry of `object`, `strip_object`, or `loose_object`, the key stays out: `object({a: pipe(optional(string), check(f))})` accepts `{}` whatever `f` says, as in Zod and Valibot, where it failed when `f` refused `undefined`
  - `object({a: pipe(optional(string), transform(f))})` gave `{a: f(undefined)}` for `{}` and now gives `{}`, as in Valibot and not Zod: write `with_default` to fill a missing key in
  - with the key there, as `undefined` or inherited, every step runs as before, and so they do at the top level, as an array's item, and as a record's value
  - it holds under `message`, `flavor`, `brand`, and `meta`, and for a pipe that starts with such a pipe; under a `nullable`, a `lazy`, or a `union` the steps run as before

- **breaking** feat: `unknown`, `literal(undefined)`, and a `one_of` with `undefined` need their key ([d2e9e22](https://github.com/fuzdev/fuz_schema/commit/d2e9e22))

  - as an entry of `object`, `strip_object`, or `loose_object`, as in Zod and Valibot: `object({a: unknown})` accepted `{}` and now fails it with a `missing_key` issue, `expected a required key`, at the key, and still accepts `{a: undefined}` and a key that is inherited or non-enumerable; write `optional(unknown)` for a key that may be missing
  - the key is needed under `nullable`, `lazy`, `message`, `flavor`, `brand`, and `meta` too, and at the start of a `pipe`, which then runs no step; a `union` with such an option and none that lets the key be missing fails with its own issue
  - a `variant` option whose discriminator is `literal(undefined)` is still selected by an input without the key, and fails it with `missing_key` at the discriminator
  - in a `union` before an option that fills a missing key in, as `with_default` does, an option that can need the key is tried again without it, and matches the `undefined` as it did: `union([pipe(unknown, transform(f)), with_default(string, 'D')])` still gives `f(undefined)`. An option tried again runs twice in one parse, so a `transform` or `check` with a side effect that it reached the first time runs twice
  - at the top level, as an array's item or a record's value, and after a pipe's first step each still accepts `undefined`, and a `check` or a `transform` that is the entry takes a missing key as `undefined`, as before

- **breaking** fix: length and value actions in a `pipe` keep the type of their value ([f4b6640](https://github.com/fuzdev/fuz_schema/commit/f4b6640))

  - `min_value` and `max_value` narrowed it to the literal type of their bound: `pipe(number, min_value(0))` is a `number` and not `0`
  - `min_length`, `max_length`, `min_value`, and `max_value` in a `pipe` that is an object entry or a `union` option keep it too, where it was `any`
  - the `def` of `min_value` and `max_value` is typed `number | bigint`, and one made outside a `pipe` is typed for either and no longer fits `pipe(number, ...)`: name the type, `min_value<number>(0)`

### Patch Changes

- fix: a transform between `0` and `-0` inside a container is kept in the output ([95de578](https://github.com/fuzdev/fuz_schema/commit/95de578))

  - inside `object`, `strip_object`, `loose_object`, `record`, or `array`, a child that turned `0` into `-0`, or back, was lost and the input came back; the output now has it, as in Zod and Valibot
  - a `NaN` that passes through unchanged no longer makes its container a copy: the input comes back as it is when nothing else in it changed

- feat: add the new module `introspect.ts`, reading a schema's wrappers, entries, metadata, and type ([2d2c3fb](https://github.com/fuzdev/fuz_schema/commit/2d2c3fb))

  - `unwrap_schema` walks `optional`, `nullable`, `with_default`, `with_default_fn`, `pipe`, and `lazy` to the schema under them
  - `get_schema_meta` finds a metadata key on the outermost layer that has it, where `get_meta` reads one object
  - `get_schema_entries` and `get_schema_fields` read an object schema's entries under its wrappers, with each one's default and description, typed `SchemaField`; a default of `with_default_fn` is `default_computed`, and its function is never called
  - `format_schema_type` renders the type a schema accepts as TypeScript-like text, for help output

- feat: add `meta` and `get_meta` in the new module `meta.ts`, metadata beside a schema ([0e53a8e](https://github.com/fuzdev/fuz_schema/commit/0e53a8e))

  - `meta(schema, {description})` returns a copy of the schema with the metadata attached, and `get_meta(schema)` reads it back
  - the metadata is held in a `WeakMap`, so a bundle that attaches none pays nothing for it
  - the `SchemaMeta` interface takes more keys by declaration merging

- fix: `literal(NaN)` matches `NaN`, as in Zod and Valibot, where it matched nothing ([3b7f8c5](https://github.com/fuzdev/fuz_schema/commit/3b7f8c5))

  - so a `variant` option whose discriminator is a `NaN` literal can match
  - every other literal compares by `===` as before, and a `one_of` with `NaN` already matched it

- perf: fewer allocations and less repeated work on the common paths of a parse ([d2e9e22](https://github.com/fuzdev/fuz_schema/commit/d2e9e22))

  - a parse with no failure allocates no array for issues
  - `array` makes its copy at full length when an item changes, where it copied a prefix and grew it
  - `union`, `min_length`, `max_length`, `min_value`, and `max_value` build an issue's `expected` text once and keep it
  - `object` and `strip_object` check input keys faster when they come in the schema's order
  - inside a `union` option or an `is`, `object` doesn't read the value of an unknown key, and `variant` doesn't read an unmatched discriminator twice

- feat: add `to_schema_json` in the new module `schema_json.ts`, a schema as JSON ([3111ebe](https://github.com/fuzdev/fuz_schema/commit/3111ebe))

  - it writes a schema as a JSON document of its kinds and their `def`s, each `lazy` by a name, typed `SchemaJson` and `SchemaJsonNode`, with its limits as the `SCHEMA_JSON_*` constants
  - it throws, naming the kind and the path, on a schema the form can't carry, as one that holds a `regex`, a `check`, a `transform`, or a `with_default_fn`

- feat: the Standard Schema types follow version 1.1 of the spec ([e41f368](https://github.com/fuzdev/fuz_schema/commit/e41f368))

  - `validate` takes an optional `options` argument, typed by the new `StandardSchemaV1Options`, which `to_standard_schema` ignores
  - `StandardSchemaV1Props` extends the new `StandardTypedV1Props`
  - add `StandardTypedV1` and `StandardTypedV1Types`

- feat: add `with_default_fn`, a default made by a function for each value it fills in ([86d36cc](https://github.com/fuzdev/fuz_schema/commit/86d36cc))

  - `s.with_default_fn(s.array(s.string), () => [])` gives a new array on every parse, where `with_default` gives the one value it was given every time
  - the function is called with no arguments, once for each `undefined` or missing key it fills, and what it returns is not validated, as with `with_default`
  - as an object entry it makes the key optional in the input and required in the output, as `with_default` does

## 0.1.0

### Minor Changes

- fuz_schema: a performance-focused Standard Schema library for JS ([2e66eb0](https://github.com/fuzdev/fuz_schema/commit/2e66eb0))

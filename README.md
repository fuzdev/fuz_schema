# fuz_schema

[<img src="static/logo.svg" alt="a fossilized femur" align="right" width="192" height="192">](https://schema.fuz.dev/)

> performance-focused schema library for JS - [schema.fuz.dev](https://schema.fuz.dev/)

fuz_schema is a schema validation library for TypeScript and JS.
It takes [Valibot](https://valibot.dev/)'s approach,
with a tree-shakeable function per schema and `pipe` for refinement,
and pushes it further on bundle size, startup, memory, and speed,
with simpler internals and opt-in compiled and AOT modes.
It's published as [`@fuzdev/fuz_schema`](https://www.npmjs.com/package/@fuzdev/fuz_schema)
and is pre-1.0, and [Status](#status) lists what it lacks.
Feedback is welcome in the [issues](https://github.com/fuzdev/fuz_schema/issues) and
[discussions](https://github.com/fuzdev/fuz_schema/discussions).
For the story behind it, read the [intro post](https://www.fuz.dev/blog/2-claude-and-i-pushed-valibots-design-further-on-size-startup-memory-and-speed-with-fuz-schema).

```ts
import * as s from '@fuzdev/fuz_schema/schema.ts';

const User = s.object({
	name: s.pipe(s.string, s.min_length(1)),
	age: s.optional(s.number),
	role: s.with_default(s.literals(['user', 'admin']), 'user')
});
type User = s.Infer<typeof User>;
type UserInput = s.InferInput<typeof User>; // what a parse takes: `role` may be left out

const result = s.parse(User, input);
if (result.ok) result.value;
else result.issues; // [{kind, expected, received, path, message}]
```

Each of its three modes, interpreted, compiled by its opt-in [`compile.ts`](#compiling-a-schema), and AOT,
is compared with the libraries that run a schema the same way, see [Measurements](#measurements):

<!-- claims: each bullet is held to results/latest.json by src/test/readme_measurements.test.ts -->

- **Interpreted:** the smallest bundle, the quickest cold start, and the least memory held of every library measured.
  Faster than Valibot, Zod, and Zod Mini on valid input, as a guard, and on invalid input, and about as fast as Valita.
- **Compiled:** a smaller bundle, a quicker cold start, and less memory held than compiled Zod, TypeBox, Sury, and ArkType.
  Faster than compiled Zod and TypeBox on valid input and as a guard, and about as fast as, or faster than, Sury, ArkType, and ArkType AOT.
- **AOT:** a guard `to_guard_source` writes has the smallest guard bundle of every library measured, though the schemas of a larger app add more to it than to any library's guards but ArkType AOT's.
  It answers faster than every library but Sury and ArkType AOT, and about as fast as, or faster than, those two.
- **Behind, interpreted:** compiled Zod, TypeBox, Sury, ArkType, and ArkType AOT check valid input and answer a guard faster.
  TypeBox, whose check builds no issues, and ArkType and ArkType AOT, which build them when they are read, refuse invalid input faster, and ArkType AOT does with the issues read too.
- **Behind, compiled:** TypeBox, ArkType, and ArkType AOT still refuse invalid input faster, and ArkType AOT starts quicker and holds less.
  Compiling makes the bundle larger and the memory held more than Valibot's and Valita's.

<!-- /claims -->

A test holds each claim to the published run, whose figures are on [the benchmarks page](https://schema.fuz.dev/docs/benchmarks).

Three things to know coming from Valibot or Zod:

- `object` rejects unknown keys, where theirs drop them, as `strip_object` does here
- `parse` returns a result, where theirs throw, as `parse_or_throw` does here
- output is not a fresh copy: a valid input that needs no change comes back as itself, see [What copy-on-write gives up](#what-copy-on-write-gives-up)

```bash
npm i @fuzdev/fuz_schema
```

Every export and type is in the API docs at [schema.fuz.dev/docs](https://schema.fuz.dev/docs).

AI disclosure: this codebase is LLM-generated, by [Claude Code](https://claude.com/claude-code),
with a human steering the design.

## Contents

- [When not to use it](#when-not-to-use-it)
- [Priorities](#priorities)
- [What's different from Valibot](#whats-different-from-valibot)
  - [What copy-on-write gives up](#what-copy-on-write-gives-up)
  - [Other differences in behavior](#other-differences-in-behavior)
  - [Names, coming from Valibot or Zod](#names-coming-from-valibot-or-zod)
- [API](#api)
  - [Missing keys](#missing-keys)
  - [Recursion and deep input](#recursion-and-deep-input)
  - [Composing object schemas](#composing-object-schemas)
  - [Exporting schemas from a library](#exporting-schemas-from-a-library)
  - [Issues](#issues)
  - [Translating issues](#translating-issues)
  - [Async checks](#async-checks)
  - [Writing a schema](#writing-a-schema)
  - [Introspection](#introspection)
  - [Metadata](#metadata)
  - [Standard Schema](#standard-schema)
  - [Serializing](#serializing)
  - [JSON Schema](#json-schema)
  - [Compiling a schema](#compiling-a-schema)
- [Measurements](#measurements)
  - [Caveats](#caveats)
- [Status](#status)
- [Develop](#develop)
- [Docs](#docs)
- [Credits](#credits)
- [Contributing](#contributing)
- [License](#license-)

## When not to use it

- You are happy with your existing schema library, want to avoid adding risk to your supply chain,
	or want to support an existing community.
	I only recommend fuz_schema for those interested in the [Fuz stack](https://www.fuz.dev/stack)
	([Fuz intro post](https://www.fuz.dev/blog/1-fuz-is-a-free-software-stack-for-human-agency)).
- When valid input must parse as fast as possible without compiling at runtime:
  ArkType AOT is faster there, and this library's AOT mode writes only a guard.
- When refusing invalid input fast matters most: TypeBox, ArkType, and ArkType AOT are faster.
- When the output must be a fresh copy, or the input comes from untrusted in-process code, whose getter or `Proxy` can change a value between reads:
  see [What copy-on-write gives up](#what-copy-on-write-gives-up).
- Off V8: the one shape is tuned to V8's hidden classes, and nothing is measured on another engine.
- When a check must await inside the schema, like Valibot's `pipeAsync` and Zod's async `refine`:
  `parse` is synchronous, and an async check runs after it, on its output, see [Async checks](#async-checks).
- When translated messages should come from a registry or a shipped locale:
  here your own catalogue writes them from an issue's data, see [Translating issues](#translating-issues).
- When you need `tuple` or `intersect`, which it doesn't have,
  or a failed `union` that reports each option's issues, which a caller [gets by parsing again](#a-failed-unions-options).
- When the API must be stable: it [isn't yet](#status).

## Priorities

In order:

1. correctness — a schema accepts what it says and nothing else, including on input a remote party wrote:
   a fix for over-acceptance, for time or memory an input can force, or for input leaking into an issue goes ahead of speed and size
2. speed and size together — some bytes are worth paying for a significant speedup,
   judged by [written rules](docs/grading.md), not taste
3. memory — per parse, per schema held, and at startup
4. simplicity of the internals

Flexibility comes after all four.
A feature that not everyone needs, and that would cost every user, is a separate export
the core never reaches: custom messages, message formatting, metadata, serializing,
JSON Schema output, the readers of a schema, the compiler, and the Standard Schema adapter are all like this,
and bundle to nothing when unused.

A guarantee is kept whole or not offered.
The library refuses a hazard it can see at no one's cost:
[`compile.ts`](#compiling-a-schema) throws on a recursive `union` it can't bound, since a faster answer there would read as a safe one.

## What's different from Valibot

- **Opt-in compiled and AOT modes.** [`compile.ts`](#compiling-a-schema) compiles a schema to straight-line code at runtime,
  or writes its guard as a module at build time, and the result matches the interpreter's exactly.
  Valibot only interprets.
- **One shape.** Every schema and action is the same `{kind, def, run}` object, sharing one hidden class in V8,
  where Valibot's schemas carry the fields of their kind and its actions are objects of another shape.
- **Constants where there are no options.** `s.string`, not `s.string()`.
- **Output is copy-on-write.** A valid value that needs no change comes back as itself, and a change copies only the path to it.
- **Trying an option builds no issue.** A `union` tries its options without building an issue for the ones that fail, and `s.is` builds none at all,
  where Valibot's `union` builds each failed option's issues and its `is` builds the first.
- **Issues are data, and never hold a value from the input.** `{kind, expected, received, path, message}`,
  where `received` is the type of the value that failed, not the value, and `path` the keys to it:
  a Valibot issue holds the value, as its `input` and in each item of its path.
  `format_issue` writes the text.
- **`tagged_union` dispatches by map**, not by scanning its options, so each option's discriminator is a `literal`.

### What copy-on-write gives up

- Output may alias the input, wholly or in part. Mutating one mutates the other.
- Validation is not a snapshot. A value that can change between reads
  (a getter, a proxy, an object someone else holds) can pass and then differ.
  Parsed JSON can't do this; objects from untrusted in-process code can.
  For a snapshot, parse a clone: `s.parse(schema, structuredClone(input))`.
- A class instance that matches and needs no change comes back as that instance, not a plain object.
  A copy of one is a plain object.

The input is never mutated, and `strip_object` still drops unknown keys.
[`docs/design.md`](docs/design.md#copy-on-write-output) has the rest: a copy's second read, key order, prototypes, clones, and a revoked `Proxy`.

### Other differences in behavior

| | fuz_schema | Valibot | Zod |
|---|---|---|---|
| A `pipe` after a failed step | stops: one issue | runs the later checks, an issue each | runs the later checks, an issue each |
| A failed `union` | one issue, whose `expected` names each option once, by the rule in [`docs/design.md`](docs/design.md#issues) | one issue holding each option's issues | one issue holding each option's issues |
| A missing key under a `nullable`, `lazy`, or `union` that reaches an `optional` | optional | needs the key | optional |
| A missing key of a bare `check` entry (`custom`) | the check is given `undefined` | needs the key | needs the key |
| `number` given an infinity | refuses it, as it does `NaN` | takes it | refuses it |
| An integer past the safe range | `integer` takes it, `safe_integer` refuses it | `integer` takes it | `int` refuses it |
| A UUID | versions 1 to 8, and the nil and max UUIDs, in any case | any version, in any case | versions 1 to 8, and the nil and max UUIDs, the max in lowercase only |
| A timestamp: `iso_datetime`, `isoTimestamp`, `z.iso.datetime()` | UTC only, a real date, at most 9 digits of fraction | an offset or a space for the `T` too, any day to the 31st, at most 9 digits | UTC only by default, a real date, any number of digits |
| An integer from a string: `to_integer`, `toNumber`, `z.coerce.number()` | Rust's integer grammar, in the safe range, `'-0'` giving `0` | `Number`'s grammar, `'-0'` giving `-0` | `Number`'s grammar, `'-0'` giving `-0` |
| A string's length, to `min_length` and `max_length` | UTF-16 code units | UTF-16 code units | a surrogate pair counts as one |
| A default | the value it was given, shared by every output it fills, not run through the schema | what its schema makes of it | a copy, not run through the schema |
| An unknown key, to `object` | refused: `strip_object` drops it, and `loose_object` keeps it | dropped | dropped |
| An array, to an object schema, `record`, `keyed_record`, or `tagged_union` | refused | taken as an object | refused |
| A `tagged_union` option whose discriminator is a `literals` or an `optional` | never picked, and the types don't refuse it | picked | picked |
| Two `tagged_union` options with one value | the later is picked | both tried | throws on its first parse |
| A recursive `union` | walks a node's children once for each option that reads them | the same | walks them once |
| The issues of a failing parse | the first hundred | every one | every one |
| `parse` | returns a result, and `parse_or_throw` throws | throws, and `safeParse` returns a result | throws, and `safeParse` returns a result |

Three of these catch ported code:

- An array or object default is shared by every output it fills: `s.with_default_fn(s.array(s.string), () => [])` gives each its own.
- Code that calls `parse` expecting a throw gets a result object, and in untyped code nothing flags it.
- A recursive `union` moved over from Zod can take exponential time: see [Recursion and deep input](#recursion-and-deep-input).

[`docs/formats.md`](docs/formats.md) has the formats and `to_integer`, and [Missing keys](#missing-keys) the rules for a missing key.

### Names, coming from Valibot or Zod

| Valibot | Zod | here |
|---|---|---|
| `strictObject` | `strictObject` | `object` |
| `object` | `object` | `strip_object` |
| `looseObject` | `looseObject` | `loose_object` |
| `objectWithRest` | `.catchall()` | `object_with_rest` |
| `picklist` | `enum` | `literals` |
| `variant` | `discriminatedUnion` | `tagged_union` |
| `optional(schema, value)` | `.default(value)` | `with_default`, whose value is not run through the schema |
| `optional(schema, () => value)` | `.default(() => value)` | `with_default_fn`, for an array or object |
| `record(string(), value)` | `record(string(), value)` | `record(value)` |
| `record(key, value)` | `partialRecord(key, value)` | `keyed_record(key, value)`, and an `object` for Zod's `record` of an `enum`, which needs every key |
| `finite` | | nothing: `number` refuses what isn't finite |
| `integer`, `safeInteger` | `int` | `integer`, and `safe_integer` for Zod's `int`, which refuses an integer past the safe range |
| `nullish` | `.nullish()` | `optional(nullable(schema))` |
| `email`, `url` | `z.email()`, `z.url()` | nothing: a `regex` or a `check` of the consumer's, see [`docs/formats.md`](docs/formats.md#not-formats) |
| `toNumber` | `z.coerce.number()` | `to_integer`, of Rust's integer grammar and not `Number`'s |
| `isoTimestamp` | `z.iso.datetime()` | `iso_datetime`, in UTC only, see [`docs/formats.md`](docs/formats.md) |
| `check`, `custom` | `.refine()` | `check`, whose second argument is the `expected` of its issue and not a message |
| `forward`, `partialCheck` | `.refine(fn, {path})` | `check_at` |
| `description`, `metadata` | `.describe()`, `.meta()` | `meta`, in `meta.ts` |
| `parse` | `.parse()` | `parse_or_throw` |
| `safeParse` | `.safeParse()` | `parse` |
| `ValiError` | `ZodError` | `SchemaError` |
| `InferOutput`, `InferInput` | `z.infer`, `z.input` | `Infer`, `InferInput` |
| `GenericSchema<Input, Output>` | `ZodType<Output, Input>` | `Schema<Output, Input>`, where one argument types both, as one does of Valibot's: a helper that takes any schema of an output is `Schema<Output, unknown>` |
| `schema.entries` | `schema.shape` | `schema.def`, and `def.entries` of an `object_with_rest` |
| `schema['~standard']` | `schema['~standard']` | `to_standard_schema(schema)`, in `standard_schema.ts` |

## API

The package has no root entry: import a module by its path,
`@fuzdev/fuz_schema/schema.ts` or `schema.js`, which name the same file.
Everything in this table is a named export of `schema.ts`, used through a namespace import.
[Metadata](#metadata), the [Standard Schema](#standard-schema) adapter, the [serializer](#serializing),
[JSON Schema](#json-schema) output, the [readers of a schema](#introspection), and the [compiler](#compiling-a-schema) are modules of their own.

| | |
|---|---|
| primitives | `string`, `number`, `boolean`, `bigint`, `unknown`, `literal`, `literals`, `void` |
| wrappers | `optional`, `nullable`, `with_default`, `with_default_fn`, `lazy`, `message` |
| nominal | `flavor`, `brand` |
| containers | `object`, `loose_object`, `strip_object`, `object_with_rest`, `record`, `keyed_record`, `array`, `union`, `memo_union`, `tagged_union` |
| pipe and actions | `pipe`, `check`, `check_at`, `transform`, `to_lower_case`, `to_integer`, `regex`, `min_length`, `max_length`, `min_value`, `max_value`, `integer`, `safe_integer` |
| formats | `uuid`, `iso_datetime` |
| entry points | `parse`, `parse_or_throw`, `is` |
| issues | `format_issue`, `format_issue_with_value`, `get_issue_value`, `SchemaError`, `fail` |
| introspection | `is_schema`, `is_memo_union`, `SchemaNode`, `SchemaKind`, `SchemaDef`, `SchemaDefs`, `SchemaOfKind` |
| types | `Infer`, `InferInput`, `Schema`, `AnySchema`, `SchemaContext`, `SchemaAction`, `SchemaRefinement`, `SchemaIssue`, `SchemaResult`, `Flavored`, `Branded` |
| types of the schemas | `ObjectSchema`, `StripObjectSchema`, `LooseObjectSchema`, `ObjectWithRestSchema`, `ArraySchema`, `RecordSchema`, `KeyedRecordSchema`, `UnionSchema`, `TaggedUnionSchema`, `OptionalSchema`, `NullableSchema`, `WithDefaultSchema`, `WithUndefinedDefaultSchema`, `WithDefaultFnSchema`, `WithUndefinedDefaultFnSchema`, `LazySchema`, `PipeSchema`, `BrandSchema`, `FlavorSchema`, `LiteralSchema`, `LiteralsSchema`, `StringSchema`, `NumberSchema`, `BooleanSchema`, `BigintSchema`, `UnknownSchema`, `VoidSchema` |
| types to name a schema's | `SchemaEntries`, `SchemaObjectOutput`, `SchemaObjectInput`, `SchemaStripObjectInput`, `SchemaEntriesOutput`, `SchemaEntriesInput`, `SchemaKeyedRecord` |

`parse` returns `{ok: true, value}` or `{ok: false, issues}`.
`parse_or_throw` returns the value or throws a `SchemaError` listing the first ten of its issues and how many more failures there were.
`is` answers yes or no without building issues or an output, and narrows the value to the schema's input type.

```ts
// refinement: a pipe runs its steps in order and stops at the first that fails
const Port = s.pipe(s.number, s.integer, s.min_value(1), s.max_value(65535));
const Tags = s.pipe(s.string, s.transform((text) => text.split(',')));
// your own check, with the text its issue says was expected
const Odd = s.pipe(s.number, s.check((n) => n % 2 === 1, 'an odd number'));
// an integer read from a string, like a query parameter or an environment variable
const Limit = s.pipe(s.string, s.to_integer(), s.min_value(1), s.max_value(1000));

// a discriminated union, recursive through `lazy`
interface Tree {
	kind: 'leaf' | 'branch';
	// ...
}
const Tree: s.Schema<Tree> = s.tagged_union('kind', [
	s.object({kind: s.literal('leaf'), value: s.number}),
	s.object({kind: s.literal('branch'), children: s.array(s.lazy(() => Tree))})
]);

// custom text, on a schema or on one step of a pipe
const Name = s.pipe(s.string, s.message(s.min_length(1), 'name is required'));

// nominal types: a plain string assigns to an Email but not to a Uuid
const Email = s.flavor(s.pipe(s.string, s.min_length(3)), 'Email');
const Uuid = s.brand(s.pipe(s.string, s.uuid), 'Uuid');
const email: s.Infer<typeof Email> = 'a@b.c'; // ok
const uuid: s.Infer<typeof Uuid> = 'abc'; // error: a Uuid comes from a parse
```

A `pipe` is typed for one to four actions; for more, start with a pipe: `s.pipe(s.pipe(schema, a, b, c, d), e)`.
An action is a step of a `pipe`: used alone as a schema, it's handed the value unchecked,
so `s.object({a: s.min_length(1)})` throws a `TypeError` on `{}`, see [`docs/design.md`](docs/design.md#actions-outside-a-pipe).
A recursive schema needs its type written. Annotated as `s.Schema<Tree>`, its `kind` is typed `string`, its `def` `unknown`,
and its input type is its output's: if it holds a default, give the input type too, `s.Schema<Tree, TreeInput>`.

`flavor` and `brand` change only the output type.
`null` and `undefined` are left unmarked, so `flavor(nullable(string), 'Email')` is the flavored string or `null`.
Marks compose: a brand of a branded schema, `s.brand(Path, 'DirPath')`, is assignable to `Path` and not the reverse, and so is a flavor of a flavored one.
Put a mark outside any step that changes the value, as in `s.brand(s.pipe(s.string, s.uuid, s.to_lower_case), 'Uuid')`,
which takes a UUID in either case and gives it lowercase: a mark on an earlier step is dropped, since the output is a new string.

The object schemas differ only in what they do with keys the schema doesn't name:

- `object` rejects them
- `loose_object` keeps them, and is the cheapest when nothing changes
- `strip_object` drops them, and pays for a copy when there are any
- `object_with_rest(entries, rest)` validates the value of each own one with `rest`,
  as Valibot's `objectWithRest` does; Zod's `catchall` validates an inherited one too

With no entries, `object` and `strip_object` output `Record<string, never>`, not `{}`,
which TypeScript reads as any value but `null` and `undefined`.

`record(value)` validates the value of every own enumerable string key, and `keyed_record(key, value)` validates the key too,
with `key`, a schema of strings whose output becomes the output's key:

```ts
const Scores = s.keyed_record(s.pipe(s.string, s.regex(/^[a-z]+$/)), s.number); // Record<string, number>
const Uuid = s.brand(s.pipe(s.string, s.uuid, s.to_lower_case), 'Uuid');
const Counts = s.keyed_record(Uuid, s.number); // Record<Uuid, number>, each key lowercase
const Limits = s.keyed_record(s.literals(['cpu', 'memory']), s.number); // {cpu?: number; memory?: number}
```

No key is required, so a `literals` or `literal` key types each key as optional, as Valibot's `record` of a `picklist` and Zod's `partialRecord` do.
A key that `key` refuses is an `invalid_key` issue at that key, and `value` isn't run on its value.
When two keys give the same key, like `A` and `a` under `to_lower_case`, the output has the last one's value in the first one's place,
and a key that gives `__proto__` is left out: [`docs/design.md`](docs/design.md#records) has the rest.

`s.void` is `s.literal(undefined)` typed `void`, in and out, so a parameter typed from it can be left out:
`(input: s.Infer<typeof s.void>) => ...` is called as `f()`.

### Missing keys

A key the input neither has nor inherits reads as `undefined`, so it fails unless its entry accepts that.
`optional`, `with_default`, and `with_default_fn` do, which is how a key is made optional,
and so does a `nullable`, a `lazy`, or a `union` that reaches one of them, as in Zod; Valibot needs the key under each.

`unknown`, `literal(undefined)` (and so `s.void`), and a `literals` with `undefined` among its values
accept `undefined` and still need their key, own or inherited, as in Valibot and Zod:
`{}` doesn't match `s.object({a: s.unknown})` and `{a: undefined}` does.
They need it under `nullable`, `lazy`, `message`, a `union`, and at the start of a `pipe` too,
so `{}` doesn't match `s.object({a: s.nullable(s.unknown)})` either: write `s.optional(s.unknown)` for a key that may be missing.
Their missing key is a `missing_key` issue, `a: expected a required key, received undefined`, except under a `union`, which reports its own issue.
A missing key whose schema refuses `undefined` gets that schema's issue.

A `pipe` that starts with an `optional` runs none of its steps for a key that is missing, and leaves the key out, as in Valibot:
`{}` matches `s.object({a: s.pipe(s.optional(s.string), s.check(...))})` whatever the check says,
and a `transform` there writes no key. To fill a missing key in, use `s.with_default`.
Every step runs when the key is present, even as `undefined`, and under a `nullable`, a `lazy`, or a `union`,
where the pipe is a step of the entry and not the entry.

[`docs/design.md`](docs/design.md#missing-keys) has how the object schemas detect a missing key, and what a `union` does when an option fills one in.

### Recursion and deep input

A recursive `union` whose options walk a node's children before an entry tells them apart
takes time exponential in the input's depth, since each option walks them again:
with two such options the time doubles with each level. Valibot's does the same, and Zod's `union` walks them once, see [`docs/design.md`](docs/design.md#unions-and-recursion).
On untrusted input of that shape:

- use `tagged_union`, or
- put the `literal` entries that tell the options apart first in each option, if there are any, or
- use `memo_union`, a `union` that keeps, for one parse, what it gave each object or array it was probed with,
  so it's asked about each once

Under a `memo_union`, a `transform`, a `check`, or a `with_default_fn`'s `make` can run fewer times,
and an object the input holds twice gets one output object in both places.
Each recursive union that should be walked once must itself be a `memo_union`.

A schema runs its children by calling them, so input nested past the engine's stack makes
`parse`, `parse_or_throw`, `is`, and a Standard Schema's `validate` throw a `RangeError`
(Firefox its `InternalError`), at a depth far short of what `JSON.parse` reads, see
[`docs/design.md`](docs/design.md#running).
On untrusted JSON that can nest without bound, catch the error or bound the depth first.

### Composing object schemas

An object schema's `def` is its entries, so a new schema is a spread of them into a factory:
there are no `extend`, `pick`, `omit`, or `partial` helpers.
A schema made from another's `def` stays in a bundle that doesn't use it, since a bundler can't tell that reading `def` has no side effect.

```ts
const User = s.object({id: s.string, name: s.string, password: s.string});

// extend, and override: a later key wins, in the earlier key's position
const Admin = s.object({...User.def, role: s.literal('admin')});
const Named = s.object({...User.def, name: s.optional(s.string)});

// omit and pick
const {password: _, ...public_entries} = User.def;
const PublicUser = s.object(public_entries);
const UserId = s.object({id: User.def.id});

// another strictness, and a merge
const LooseUser = s.loose_object(User.def);
const Merged = s.object({...User.def, ...Other.def});

// partial: wrap each entry in `optional`, but leave one with a default as it is,
// as `optional` around a default leaves the key out and the default never runs
const Patch = s.object({name: s.optional(Settings.def.name), theme: Settings.def.theme});

// `object_with_rest`'s def is `{entries, rest}`
const More = s.object_with_rest({...Counts.def.entries, label: s.string}, Counts.def.rest);

// a refined base is a `pipe`, whose def isn't entries (a type error):
// extend the bare object, then pipe
const Range = s.pipe(s.object({...Bounds.def, step: s.number}), s.check(in_order));
```

A `message`, `brand`, `flavor`, or `meta` on the base is not carried over; one on an entry is, since the entry is the same schema.
In a generic function that overrides a key, type the entries as `Omit<T, keyof U> & U`:
a spread of generic entries types as `T & U`, and an overridden key's type collapses.

### Exporting schemas from a library

Name the type of each exported object schema, and of each exported `pipe` whose output is an object,
so its emitted declaration refers to the type by name and doesn't write it out:

```ts
const UserEntries = {kind: s.literal('user'), name: s.string, age: s.optional(s.number)};
export interface UserSchema extends s.ObjectSchema<typeof UserEntries> {}
export const User: UserSchema = s.object(UserEntries);

// a tagged union of named options needs no annotation: its declaration is
// `s.TaggedUnionSchema<"kind", readonly [UserSchema, BotSchema]>`
export const Actor = s.tagged_union('kind', [User, Bot]);

// a pipe's output is written out wherever it is held, even one its steps leave as it was:
// name the output, then the pipe
export interface Stamped extends s.Infer<typeof User> {at: number}
export interface StampedSchema extends s.PipeSchema<Stamped, UserSchema> {}
export const Stamped: StampedSchema = s.pipe(User, s.transform((user) => ({...user, at: Date.now()})));
```

Every other schema has a type named for its factory, like `s.ArraySchema<typeof schema>`, which a declaration writes by name:
`memo_union` has `union`'s, and `message` and `meta` keep the type of the schema given.
`strip_object`, `loose_object`, and `object_with_rest` have `s.StripObjectSchema`,
`s.LooseObjectSchema`, and `s.ObjectWithRestSchema`, extended as `s.ObjectSchema` is.
To share a type of entries between schemas, use a type alias:
an interface has no index signature, so it isn't a `SchemaEntries`.

Name the output type yourself.
`Infer` is a conditional type, so a tool that prints types names an output by what it resolves to,
and writes out one that has no name:

```ts
export interface User extends s.Infer<typeof User> {}
// or from the entries, and the input too
export interface UserInput extends s.SchemaObjectInput<typeof UserEntries> {}
```

The name is for your own annotations: a parse of `User` is still typed by the written-out output.
A `pipe` named with its output, like `StampedSchema`, parses to the name.

A doc comment on an entry carries to its property in the output and input types, the named ones included,
so document a field on its entry.

### Issues

An issue is `{kind, expected, received, path, message}`:

- `kind` is the kind of the schema or action that failed, or `unknown_key`, `missing_key`, or `invalid_key`, a key a `keyed_record` refused
- `expected` says what was expected
- `received` is the type of the value that failed: `'null'`, `'array'`, or its `typeof`,
  but a number that isn't finite is `'NaN'`, `'Infinity'`, or `'-Infinity'`
- `path` is the keys from the root to that value, outermost first.
  For an unknown, a missing, or an invalid key the last one is the key, except where a `keyed_record`'s key schema added to the path with a `check_at`.
- `message` is the text set by `message`, or `undefined`

**An issue never holds the value that failed.**
Issues, and the `SchemaError` that carries them, can be logged, serialized, and kept
without leaking the input or keeping it alive.
Two things in an issue do come from the input:

- `path` holds key names as the input gave them — an unknown key, a record's key —
  so treat them as untrusted text
- a `message` function that writes the value into its text has put it there

`format_issue` writes an issue as `path: expected X, received Y`, the keys joined with `.`,
with no `path: ` for an issue at the root, and with the issue's `message` in place of the
`expected X, received Y` if it has one.
A key that isn't only word characters is quoted as JSON, so a key can't pass for two keys,
for the rest of the line, or, with a `\n` or a `\r` in it, for a line of its own:
`a.b` is two keys and `"a.b"` is one.
U+0085, U+2028, and U+2029 are written unescaped, as JSON leaves them, and are line breaks to a reader that splits on them.

There are two ways to get the value:

```ts
// a `message` function is handed it
const Port = s.message(s.number, (_issue, value) => `${String(value)} is not a port`);

// and it can be read back out of the input
const result = s.parse(User, input);
if (!result.ok) {
	for (const issue of result.issues) {
		const found = s.get_issue_value(issue, input);
		if (found.ok) found.value;
	}
}
```

A `message` labels every issue of the schema it wraps that has no message yet, its children's included,
and the innermost `message` wins: `s.message(s.object({a: s.message(s.string, 'a')}), 'o')`
labels an issue at `a` with `'a'` and any other with `'o'`.
A `message` function's `value` is what the schema it wraps was given:

- around an action, the action's input, so the output of the pipe's steps before it
- around a whole `pipe`, the pipe's input, whichever step failed
- for a child's issue, still the wrapped schema's input, with the issue's `path` relative to it,
  so `s.get_issue_value(issue, value)` finds the child's

`get_issue_value(issue, input)` follows `issue.path` through `input`
and returns `{ok: true, value}` or `{ok: false}`, refusing where it would have to guess.
It compares types, not values: when an earlier step of a `pipe` replaced the value with another of the same type,
the issue is about the replacement, and `get_issue_value` returns the input's value at that path.
`format_issue_with_value(issue, input)` writes an issue as `format_issue` does,
with the value it finds in place of its type when it is a string, a number, or a boolean:
`kind: expected "function" | "variable", received "funtion"`.
[`docs/design.md`](docs/design.md#issues) has the rest of both.
A `SchemaError` never holds the input, so the caller that has it builds this text:

```ts
try {
	s.parse_or_throw(Config, input);
} catch (error) {
	if (error instanceof s.SchemaError) {
		console.error(error.issues.map((issue) => s.format_issue_with_value(issue, input)).join('\n'));
	}
	throw error;
}
```

A failing parse reports its first hundred issues, and builds no issue for the rest.
Nothing on the result says the hundred was reached, so a result with a hundred issues may come from an input that failed more often.
`parse_or_throw`'s message counts every failure past the ten it lists (`and 490 more`), with the hundred issues on `error.issues`;
a `SchemaError` made by hand counts the issues it's given, unless it's given the count too.
`instanceof s.SchemaError` is true only for an error from the same copy of the library:
across two installed copies, check `error.name === 'SchemaError'` and read `error.issues`.

When a check of an object is about one of its fields, `check_at` reports it at that field.
It takes a key, or the keys leading in from the value, as Zod's `refine` takes a `path`:

```ts
const Signup = s.pipe(
	s.object({password: s.string, confirm: s.string}),
	s.message(s.check_at('confirm', (v) => v.password === v.confirm), 'passwords must match'),
);
// an issue at ['confirm'], below the keys above the object, received the type of `confirm`
```

The path is typed by the value: each key must be a key of what it leads into,
so `s.check_at('confrim', ...)` fails to compile.
A `pipe` stops at its first failure, so of several `check_at`s only one reports at a time.

#### A failed `union`'s options

A failed `union` reports one issue, at its own path, since its options are only probed.
To get each option's issues, parse the value at that path with each option in the union's `def`:

<!-- recipe: union_options -->

```ts
const Contact = s.union([
	s.object({email: s.pipe(s.string, s.min_length(3))}),
	s.object({phone: s.pipe(s.string, s.min_length(7))})
]);
const Form = s.object({name: s.string, contact: Contact});

// each option's issues for the issue of a union the caller names, with paths from the root
const explain_union = (
	union: s.UnionSchema<ReadonlyArray<s.Schema>>,
	issue: s.SchemaIssue,
	input: unknown
): Array<Array<s.SchemaIssue>> | undefined => {
	const found = s.get_issue_value(issue, input);
	if (!found.ok) return undefined;
	return union.def.map((option) => {
		const result = s.parse(option, found.value);
		if (result.ok) return [];
		return result.issues.map((i) => ({...i, path: [...issue.path, ...i.path]}));
	});
};

const input = {name: 'x', contact: {phone: '12'}};
const result = s.parse(Form, input);
// result.issues: one issue, `contact: expected object, received object`
const per_option = !result.ok && explain_union(Contact, result.issues[0]!, input);
// per_option, as format_issue writes them:
// [['contact.email: expected string, received undefined',
//   'contact.phone: expected no unknown keys, received string'],
//  ['contact.phone: expected length >= 7, received string']]
```

The caller names the union, and picks its issue by the path if the schema has several.
Each option runs again, checks and transforms included, on the input's value at the path,
so the answer is the union's only when that value is what the union was given.
It isn't after a `pipe` step that changed the value but kept its type, or for a missing key, which an option that needs its key matches as `undefined`.
An option with no issues signals either, but the first only when the input's value matches an option.
`explain_union` gives `undefined` when `get_issue_value` finds no value, like after a step that changed the value's type.

### Translating issues

An issue's `kind`, `expected`, `received`, and `path` are data, so a catalogue you write
can give them its own words, with `message` given the catalogue's keys in place of text:

<!-- recipe: translating_issues -->

```ts
const Account = s.pipe(
	s.object({username: s.pipe(s.string, s.min_length(3)), password: s.string, confirm: s.string}),
	s.message(s.check_at('confirm', (v) => v.password === v.confirm), 'account.passwords_match')
);

// a consumer's catalogue: its words for the types `expected` and `received` name,
// its labels for its fields, and the text of each key given to `message`.
// Maps, as a path's keys are the input's: a key named `constructor` finds nothing
const TYPES_ES = new Map([['string', 'texto'], ['number', 'un número'], ['undefined', 'nada']]);
const FIELDS_ES = new Map([['username', 'el nombre'], ['password', 'la contraseña']]);
const MESSAGES_ES = new Map([['account.passwords_match', 'las contraseñas deben coincidir']]);

const translate_es = (issue: s.SchemaIssue): string => {
	if (issue.message !== undefined) return MESSAGES_ES.get(issue.message) ?? issue.message;
	const field = FIELDS_ES.get(String(issue.path.at(-1))) ?? 'el valor';
	const word = (type: string): string => TYPES_ES.get(type) ?? type;
	switch (issue.kind) {
		case 'min_length':
			return `${field} necesita al menos ${issue.expected.replace('length >= ', '')} caracteres`;
		case 'unknown_key':
			return `${field} no es un campo permitido`;
		default:
			return `${field}: se esperaba ${word(issue.expected)}, se recibió ${word(issue.received)}`;
	}
};

const short_name = s.parse(Account, {username: 'al', password: 'a', confirm: 'a'});
const short_name_es = short_name.ok ? [] : short_name.issues.map(translate_es);
// ['el nombre necesita al menos 3 caracteres']
const mismatched = s.parse(Account, {username: 'alice', password: 'a', confirm: 'b'});
const mismatched_es = mismatched.ok ? [] : mismatched.issues.map(translate_es);
// ['las contraseñas deben coincidir']
```

The catalogue reads `expected` as the library writes it, which doesn't tell everything apart:

- a bound is a number inside the text, `length >= 3` or `<= 10`
- a bigint is written without its `n`, so `literals([1n, 1])` expects `1 | 1`, and `-0` is written `0`, in a literal and in a bound
- a `regex` expects the text it was given or its pattern, and a `check` the text it was given or `check`:
  the author's words, which a catalogue can translate only by using them as a key

### Async checks

`parse` is synchronous, and async validation is not planned.
A check that awaits, like a lookup of whether a name is taken, runs on the output after `parse`,
and reports issues in the shape `fail` builds:

<!-- recipe: async_checks -->

```ts
// an issue in the shape `fail` builds, so `format_issue` and a catalogue read it as any other
const issue_at = (path: Array<PropertyKey>, expected: string, received: string): s.SchemaIssue => ({
	kind: 'check',
	expected,
	received,
	path,
	message: undefined
});

// `parse`, then each check of the typed output in turn, awaited, stopping at the first that fails
const parse_then = async <T extends s.Schema>(
	schema: T,
	value: unknown,
	checks: ReadonlyArray<(output: s.Infer<T>) => Promise<Array<s.SchemaIssue>>>
): Promise<s.SchemaResult<s.Infer<T>>> => {
	const result = s.parse(schema, value);
	if (!result.ok) return result;
	for (const check of checks) {
		const issues = await check(result.value);
		if (issues.length) return {ok: false, issues};
	}
	return result;
};

const Signup = s.object({username: s.pipe(s.string, s.min_length(3)), email: s.string});
const is_taken = async (username: string): Promise<boolean> => username === 'alice'; // a lookup
const username_free = async (output: s.Infer<typeof Signup>): Promise<Array<s.SchemaIssue>> =>
	(await is_taken(output.username)) ? [issue_at(['username'], 'an unused username', 'string')] : [];

const signup = parse_then(Signup, {username: 'alice', email: 'a@b.c'}, [username_free]);
// resolves to {ok: false, issues: [{kind: 'check', expected: 'an unused username',
//   received: 'string', path: ['username'], message: undefined}]}
```

A `check` given an async function is a type error, since its function returns a boolean,
and in untyped code it always passes: its promise is truthy.
A `transform` given one puts the promise in the output.

### Writing a schema

Most validation the library lacks can be a `check` in a `pipe`.
A schema of your own is the one shape, `{kind, def, run}` in that order,
whose `run` returns the output or reports a failure with `fail`:

```ts
const Even: s.Schema<number> = {
	kind: 'even',
	def: undefined,
	run: (value, ctx) =>
		typeof value === 'number' && value % 2 === 0 ? value : s.fail(ctx, 'even', value, 'an even number')
};
```

As an entry, `run` is also handed the object, the key, and `1`, so a schema that accepts `undefined`
can detect a missing key: the doc comment of `Schema`'s `run` says who passes them on,
and a `run` that reads them declares them as plain parameters.
`to_schema_json` and `to_json_schema` refuse a kind the library doesn't define.
Add the kind to `SchemaDefs`, and so to `SchemaNode`, by declaration merging, the way a key joins [`SchemaMeta`](#metadata).
[`docs/design.md`](docs/design.md#running) has what a `run` may read of its `SchemaContext`.

### Introspection

A schema is data: `kind` names what it is and `def` holds what it was built from.
Not everything given is in `def`: the `expected` text of `regex` and `check`, the path of `check_at`, the text given to `message`, and the names given to `flavor` and `brand` are not.
`SchemaDefs` says what `def` is for every kind, and `SchemaNode` is the union over it,
so checking `kind` narrows `def`:

```ts
const unwrap = (schema: s.SchemaNode): s.SchemaNode => {
	switch (schema.kind) {
		case 'optional':
		case 'nullable':
		case 'with_default':
		case 'with_default_fn':
			return unwrap(schema.def.schema); // all four hold their schema as `def.schema`
		default:
			return schema;
	}
};

unwrap(User.def.age).kind; // 'number'
```

`def` is `undefined` for a kind with no options and otherwise what the factory was given:
[`docs/design.md`](docs/design.md#what-def-holds) has it for every kind.

`message`, `flavor`, and `brand` have no kind: the result has the `kind` and `def` of the schema given.

`is_schema(value)` checks for the shape — an object with a string `kind`, a `def`, and a `run` function —
and narrows to `SchemaNode`. It is structural: it doesn't check that the kind is known
or that `def` matches it.
The narrowed type is for reading a schema as data: a schema typed with its kind keeps its own type,
while one typed as a bare `Schema` or `AnySchema` (as recursive schemas usually are) reads as `SchemaNode`,
whose output type is `unknown`.

`introspect.ts` has the walks you'd otherwise write:

- `unwrap_schema` goes through `optional`, `nullable`, `with_default`, `with_default_fn`, `pipe`, and `lazy`
- `resolve_schema_meta` finds a key on the outermost layer that has it
- `collect_schema_meta` finds every value of a key on any schema a value can reach, `{structural: true}` for containers' children too
- `get_schema_entries` reads an object schema's entries under its wrappers
- `get_schema_fields` reads each entry with its default and description, never calling a `with_default_fn`'s function
- `format_schema_type` renders the type a schema accepts, for help output

```ts
import {meta} from '@fuzdev/fuz_schema/meta.ts';
import {get_schema_fields, format_schema_type} from '@fuzdev/fuz_schema/introspect.ts';

const Args = s.object({port: meta(s.with_default(s.number, 3000), {description: 'the port'})});

get_schema_fields(Args);
// [{name: 'port', schema, has_default: true, default_computed: false, default: 3000, description: 'the port'}]
format_schema_type(Args); // '{port?: number}'
```

### Metadata

`meta` attaches metadata to a schema and `get_meta` reads it back.
Metadata lives in a `WeakMap` beside the schema, not on it.

```ts
import {meta, get_meta} from '@fuzdev/fuz_schema/meta.ts';

const Port = meta(s.number, {description: 'the port to listen on'});

get_meta(Port); // {description: 'the port to listen on'}
get_meta(s.number); // undefined
```

`meta` returns a copy of the schema with the same `kind`, `def`, and `run`, and leaves the one given alone:
`s.number` is a constant every use shares.
The copy has the schema's type and parses as it does, so it goes anywhere a schema goes,
and as an object entry `meta(s.optional(...), ...)` still makes the key optional.

- Calling `meta` on a schema that has metadata merges the two, the new keys winning.
- `get_meta` reads the object it is given and nothing inside it.
  For `s.optional(Port)` that is `undefined`, and `get_meta(schema.def.schema)` finds it:
  metadata on a nested schema is reached by [walking](#introspection). `resolve_schema_meta` walks the layers,
  and `collect_schema_meta` every schema a value can reach.
- `flavor` and `brand` return the schema itself, so its metadata is still there.
  `message` builds a new schema and carries the metadata over, the same object,
  so `meta` goes inside or outside it alike, and one outside merges as on any schema.
- Every copy of the module shares one `WeakMap`, on `globalThis`, so metadata attached through one
  is read through any other: a second install, a bundler's duplicate, or another version that
  keeps it there.

`description` is built in. Other keys are added to the `SchemaMeta` interface by declaration merging,
from a module, naming the module as it is imported:

```ts
declare module '@fuzdev/fuz_schema/meta.ts' {
	interface SchemaMeta {
		aliases?: Array<string>;
	}
}
```

The package exports every module under both a `.ts` and a `.js` path.
Either names the same declarations, so an augmentation through one is seen through both.

### Standard Schema

A schema is not itself a [Standard Schema](https://standardschema.dev/);
wrap it where a library asks for one:

```ts
import {to_standard_schema} from '@fuzdev/fuz_schema/standard_schema.ts';

const standard = to_standard_schema(User); // {'~standard': {version: 1, vendor, validate}}
```

It implements version 1.1 of the spec, with no dependency on it.
`validate` is synchronous and ignores the spec's options argument,
and the input and output types are carried by the result's type, for the spec's own inference to read.
An issue there is `{message, path}`: the issue's `message`, or `expected X, received Y` where it has none, and its `path`.

### Serializing

`to_schema_json` writes a schema as plain JSON: every node as `{kind, def}`,
in an envelope whose `defs` hold what each `lazy` names.
It is the form the [Rust side](docs/rust.md) loads.

```ts
import {to_schema_json} from '@fuzdev/fuz_schema/schema_json.ts';

to_schema_json(s.array(s.optional(s.number)));
// {schema: {kind: 'array', def: {kind: 'optional', def: {schema: {kind: 'number'}}}}}
```

It throws on a schema the form can't hold, saying where:
among them `regex`, `check`, `transform`, and `with_default_fn`, which hold JS values,
and `object_with_rest`, `keyed_record`, and `to_integer`, which the crate doesn't carry yet.
The text of `message` and the names of `flavor` and `brand` are not in a schema's data, and are not written,
and neither is metadata.
[`docs/rust.md`](docs/rust.md#what-is-refused) has the form and everything refused.

### JSON Schema

`to_json_schema` writes a schema as JSON Schema draft 2020-12, in the shapes Zod's `toJSONSchema` writes.
`io` picks the side of a parse it describes, `'output'` by default or `'input'`,
which differ on defaults, `strip_object`, `transform`, `to_lower_case`, and `to_integer`.

```ts
import {to_json_schema} from '@fuzdev/fuz_schema/json_schema.ts';

to_json_schema(s.object({name: s.string, port: s.optional(s.number)}));
// {$schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object',
//  properties: {name: {type: 'string'}, port: {type: 'number'}},
//  required: ['name'], additionalProperties: false}
```

It throws on what JSON Schema can't express, saying where: among them a `bigint`, a `check`, a `transform` on the output side,
a `regex` with flags other than `d` and `u` or whose source isn't a pattern under `u`, and a literal of `undefined`.
With `unrepresentable: 'any'` it writes `{}` there instead, or leaves out the keyword of a `pipe`'s step.
A mistake by the schema's author, like a metadata key that is a JSON Schema keyword, throws either way.
A `to_lower_case` or a `to_integer` makes the two sides differ: a step around a `to_lower_case` is refused or written on one side only,
and `to_integer` is an `integer` on the output side and on the input side a `pattern` of the strings it reads, where Zod writes the bare string.
Metadata from `meta` is copied in. [`docs/design.md`](docs/design.md#json-schema) has the mapping and where it differs from Zod's.

### Compiling a schema

`compile_guard` and `compile_parse` compile a schema to a function of straight-line code:
a guard that gives what `is` gives, and a parse that gives what `parse` gives.

```ts
import {compile_guard, compile_parse} from '@fuzdev/fuz_schema/compile.ts';

const User = s.object({name: s.string, tags: s.with_default_fn(s.array(s.string), () => [])});

const is_user = compile_guard(User);
is_user({name: 'Ada'}); // true

const parse_user = compile_parse(User);
parse_user({name: 'Ada'}); // {ok: true, value: {name: 'Ada', tags: []}}
parse_user({name: 1}); // {ok: false, issues: [...]}, the issues `parse` gives
```

Results match the interpreter's exactly, down to the input coming back as itself; a compiled parse of an input that fails calls `parse` for the issues.
It costs the module's bytes, time to compile each schema, and `new Function`:
where that is refused, like under a content security policy without `unsafe-eval`, the returned functions run the interpreter.

- A schema of a kind the compiler has no code for, [one of your own](#writing-a-schema) among them, is run in place by its own `run`,
  and the code around it is compiled. A compiled parse does the same for a `keyed_record`, an `object_with_rest`,
  a `union` that may try an option again without its key, and a `memo_union` that can change a value.
- It throws on a recursive `union` or `pipe` it can't tell is safe from time exponential in the input's depth, saying where and what to write instead;
  a `memo_union` is never refused. What compiles does work bounded by the input's size times its depth,
  but for what a `check` or a kind of your own walks. [`docs/design.md`](docs/design.md#compiling) has the rule.
- A user's `check`, `transform`, and `with_default_fn` that ran before a failure run again in the `parse` that reports it.
- What it reads of the input can differ, which a getter or a `Proxy` can observe.
- Where compiled code runs out of stack on a deep input it asks the interpreter, which throws if it runs out too.
  Where the interpreter only just fits in the stack that is left, compiled code can still throw.
- It also throws where the schema it is given, or what a `lazy`'s function returns, is no schema, saying where, and on a schema past `COMPILE_MAX_DEPTH`.

`to_guard_source(schema, name)` is the build-time half: it returns the text of an ES module that exports the guard, for a build to write to a file.
The guard then ships with no `new Function`, and without the library unless the schema uses `uuid`, `iso_datetime`, or `to_integer`, which a written module imports from it.

```ts
// user_guard.gen.ts, a Gro generator of user_guard.ts
import type {Gen} from '@fuzdev/gro';
import {to_guard_source} from '@fuzdev/fuz_schema/compile.ts';
import {User} from './user.ts';

export const gen: Gen = () => to_guard_source(User, 'is_user');
```

- The guard takes any value and returns a boolean:
  for a type predicate, cast it where it's imported, to the input type `is` narrows to, `is_user as (value: unknown) => value is s.InferInput<typeof User>`.
- It throws on what has no text, saying where: a `check`, a `transform`, a `with_default_fn`, a kind of your own,
  what a compiled guard hands to the interpreter, which [`docs/design.md`](docs/design.md#a-guard-written-as-a-module) lists, and everything `compile_guard` throws on.
- A written guard has no interpreter behind it: when it runs out of stack it throws the engine's error,
  and for a recursive schema whose object has many entries it can run out at a depth `is` still answers.

[`docs/design.md`](docs/design.md#compiling) has what is compiled, what is left to the interpreter, and how the emitted source is kept safe.

## Measurements

The benchmarks in `src/benchmarks/` compare this library with Valibot, Valita, Zod, Zod Mini, TypeBox, Sury (formerly rescript-schema), and ArkType.
[The benchmarks page](https://schema.fuz.dev/docs/benchmarks) has the numbers of every comparison, rendered from one published results file,
[`results/latest.json`](results/latest.json), which names the machine, the versions, and the commit it came from.

How each library runs a schema, and what it is compared with:

| Library | Interprets | Compiles | Measured |
| --- | --- | --- | --- |
| fuz_schema | as it is imported | opt-in, [`compile.ts`](#compiling-a-schema), at runtime, or ahead of time for a guard | as it is imported, with the interpreted; compiled, with the compiled; its AOT guards, against every library's guard |
| Valibot | yes | no | with the interpreted |
| Valita | yes | no | with the interpreted |
| Zod Mini | yes | no | with the interpreted |
| Zod | yes | for an object schema where the runtime allows it, and for a whole root with `z.compile` | as it is imported, with the interpreted; each root compiled, with the compiled |
| TypeBox | its `Value.Check` | `Compile`, whose `Check` builds no output and no issues | with the compiled |
| Sury | no | always | with the compiled |
| ArkType | where `new Function` is refused, or under `jitless` | otherwise, as a type is built, or ahead of time with `@ark/aot`: ArkType AOT | with the compiled, as it is imported and AOT |

A claim about bundle size, cold start, or memory held holds on every scenario, and a claim about speed compares geometric means.
Libraries whose means are within a quarter of each other count as about equal, a gap the next run can close or reverse.

### Caveats

- The scenarios are few and small. `type_json` is a real schema taken from [svelte-docinfo](https://github.com/fuzdev/svelte-docinfo);
  the rest are synthetic. The page has two wider readings: the survey, of many small shapes row by row,
  and the harvested sets, consumers' own schemas and data in the library each was written in and in this one.
  No claim rests on either.
- An AOT guard writes each schema's code out, so its bytes grow with each schema, where an interpreter's are mostly its own code, paid once:
  the few small scenarios favor it.
- Timings come from one machine, which the page names with its state as the run started and ended, and nothing is pinned or isolated.
  Bundle sizes are exact. Allocation is exact for the code the engine is running when it is sampled.
- Inside a tier the libraries still don't do the same work. Valibot's bundles carry what this library leaves out or makes opt-in,
  messages looked up by language, the failed value in each issue, and a Standard Schema property on every schema,
  and where this library, Valita, and ArkType return their input, Valibot, Zod, Zod Mini, and Sury return a copy of it.
  A guard row sets the copy aside only where the guard builds none. Three guards run the parser, which still copies: Valibot's `is`,
  Zod's `z.validate` where a schema has no compiled path, and this library's `is` of a `strip_object` given a key to drop.
- `src/test/benchmarks.test.ts` holds every library to the same answer on every scenario's valid and invalid input,
  so the benchmarks compare the same question.

[`docs/benchmarks.md`](docs/benchmarks.md) has the method behind every number.

## Status

> **status**: pre-1.0 — the schema library of the Fuz stack's packages, with an API that still changes and the gaps listed below

Before 1.0 a breaking change is a minor release.
A change to an inferred type that can stop a consumer's code compiling,
or that makes a type it exports accept or give other values, is a break.
A type that only prints under a new name is not, though declarations emitted against it then need that version,
which its changeset says. An added export is not.

It runs on Node 20 and later, and declares no `engines`: the newest built-ins it calls are
`Array.prototype.toReversed`, only when `message` is given a function, and `String.prototype.isWellFormed`, only in `to_schema_json`.

Not yet built:

- abort-early as a caller option
- the Rust side's output: so far it has the schema model, whether a JSON text matches, its issues, and a wasm build to measure

## Develop

```bash
npm i
gro check  # typecheck, test, gen check, format check; --lint lints too, as CI does
gro test
```

The repo's own benchmarks need Node 24.14, for its type stripping, as `devEngines` says. Its tests need a newer one, and CI runs them on 26.13.

The benchmarks and the deeper tests:

```bash
npm run benchmark             # parse time, every library on every scenario, and each as a guard
npm run differential          # generated schemas and inputs against Zod and Valibot, see docs/testing.md
npm run mutate                # break the library on purpose and check the tests fail
npm run fixtures:deep         # many generated JSON fixtures through the Rust fixture tests, see docs/rust.md
```

Every benchmark script takes `--help`, and [`docs/benchmarks.md`](docs/benchmarks.md) lists them.
[`results/README.md`](results/README.md) has how a run is taken and published.

`npm run grade` compares the working tree with HEAD, see [`docs/grading.md`](docs/grading.md).

The repo is also a Rust workspace, whose crates are the library's [Rust side](docs/rust.md)
and its wasm build. Neither is published; the npm package is the TypeScript library.

```bash
cargo test --workspace
npm run build:wasm      # needs wasm-pack
```

## Docs

- [`docs/design.md`](docs/design.md) — the internals and why
- [`docs/benchmarks.md`](docs/benchmarks.md) — what each benchmark measures, and how far to trust it
- [`docs/testing.md`](docs/testing.md) — conformance, the differential, fixtures, and mutants
- [`docs/grading.md`](docs/grading.md) — `npm run grade` and the rules a change is accepted by
- [`docs/declined.md`](docs/declined.md) — trades measured and not taken
- [`docs/formats.md`](docs/formats.md) — the grammars of `uuid`, `iso_datetime`, and `to_integer`
- [`docs/rust.md`](docs/rust.md) — the Rust side
- `CLAUDE.md` — the gate, what to read when, and invariants (also the context file for AI agents)
- [fuz-stack skill](https://docs.fuz.dev/skills/fuz-stack) — coding conventions shared across the Fuz stack

## Credits

[Valibot](https://valibot.dev/) for the strategy this builds on and
[Zod](https://zod.dev/) before it.
The process-per-sample cold-start and retained-heap methods follow
[syntax-highlighter-bench](https://github.com/ryanatkn/syntax-highlighter-bench),
which generalizes [Twinkleplop](https://github.com/pngwn/twinkleplop)'s cold-start harness.

Valibot's source was not consulted while writing fuz_schema; the comparison libraries are used only
through their public APIs, as benchmark baselines and as the oracles of the conformance and differential tests.

## Contributing

[fuz.dev/contributing](https://www.fuz.dev/contributing)

## License [🐦](https://wikipedia.org/wiki/Free_and_open-source_software)

[0BSD](LICENSE)

/**
 * Small, fast schema validation.
 *
 * The strategy is Valibot's: one tree-shakeable export per schema and action,
 * schemas as plain data, and `pipe` for refinement. Import it as a namespace:
 * `import * as s from '@fuzdev/fuz_schema/schema.ts'`.
 *
 * - Every schema and every action is the same three-field object. `kind` and
 *   `def` describe it as data, see `SchemaDefs`, and `run` validates. One with
 *   no options is a constant: `string`, not `string()`.
 * - Output is copy-on-write. A container returns its input when nothing in it
 *   changed, so a valid value with no defaults, transforms, or keys to drop
 *   comes back as the same object. A copy shares its unchanged children with
 *   the input. So changing an output can change the input.
 * - `run` returns the output, and reports a failure by counting it in its
 *   `SchemaContext`. In probe mode, which `is` runs in and a `union` tries its
 *   options in, failures are counted and no issue is built.
 * - An issue names the type of the value that failed, and doesn't hold the
 *   value. `format_issue` writes its text, and is bundled only when used.
 *
 * The design is described at more length in
 * https://github.com/fuzdev/fuz_schema/blob/main/docs/design.md.
 *
 * @module
 */

/**
 * A validation failure. It holds nothing of the input but the keys in `path`,
 * unless a `message` function wrote the value into its text. `get_issue_value`
 * reads the value that failed back out of the input.
 */
export interface SchemaIssue {
	/**
	 * The `kind` of the schema or check that failed, or `unknown_key`,
	 * `missing_key`, or `invalid_key` for a failure about a key of an object:
	 * an `invalid_key` is a key a `keyed_record`'s key schema refused, with
	 * that schema's `expected`.
	 */
	kind: string;
	expected: string;
	/**
	 * The type of the value that failed: `'null'`, `'array'`, `'NaN'`,
	 * `'Infinity'`, or `'-Infinity'`, or else its `typeof`.
	 */
	received: string;
	/**
	 * Keys from the root value to the one that failed, outermost first.
	 * An unknown key or a record's key is whatever the input named it, so treat
	 * them as untrusted text.
	 */
	path: Array<PropertyKey>;
	/** Custom text set by `message`, used by `format_issue` in place of the default. */
	message: string | undefined;
}

/** Mutable state threaded through a single parse. */
export interface SchemaContext {
	/**
	 * The issues built so far, `undefined` until the first. A failure in probe
	 * mode builds none, and neither does one past the hundredth of a parse.
	 *
	 * While the parse runs each path is innermost first, so a `run` that adds a
	 * key pushes it. `parse` and `parse_or_throw` reverse each path as they
	 * return it.
	 */
	issues: Array<SchemaIssue> | undefined;
	/**
	 * How many failures have been reported. A container knows a child failed
	 * when this grew, and a `union` sets it back after an option that failed.
	 *
	 * Outside probe mode, the count taken before a child runs is the index in
	 * `issues` of the first issue the child adds. From a hundred on there is no
	 * issue at that index.
	 */
	fails: number;
	/**
	 * When `true` only whether the value matches is wanted: failures are
	 * counted without building issues, and containers return at their first
	 * failed child. Set by `union` while trying options and by `is`.
	 */
	probe: boolean;
}

/**
 * A schema or action. One written outside the library has these three fields in
 * this order, with anything specific to its kind in `def`, so that every schema
 * shares one hidden class in V8. The comment of `run` says what an object schema
 * hands its entries.
 *
 * The input type defaults to the output's, so a parameter typed
 * `Schema<string>` refuses a schema that takes anything else, as a
 * `with_default` of a `string` takes `undefined`. A function generic over the
 * output of whatever schema it is given takes a `Schema<T, unknown>`.
 */
export interface Schema<
	TOutput = unknown,
	TInput = TOutput,
	TKind extends string = string,
	TDef = unknown
> {
	readonly kind: TKind;
	readonly def: TDef;
	/**
	 * Returns the output for `value`, or reports a failure with `fail` and
	 * returns anything.
	 *
	 * An object schema calls an entry's `run` with all five arguments, so a
	 * schema that accepts `undefined` can tell a missing key from one that is
	 * there. A `run` that needs only the first two works as an entry.
	 *
	 * A `run` that reads `parent` and `key` declares them as plain parameters,
	 * with no default and not as a rest. `nullable`, `union`, `memo_union`,
	 * `message`, and a `pipe` to its first schema pass them on only when what
	 * they hold has a `run` whose `length` is over two, or is a `lazy`. For a
	 * `union` that is any of its options. They look once, when they are made. A
	 * `lazy` passes the two on when it is given them. Every other call gives the
	 * first two arguments only.
	 *
	 * @param parent - the object `value` was read from, when an object schema is running an entry
	 * @param key - the entry's key in `parent`, given with it
	 * @param entry - `1` when this schema is the entry itself or is under a `message` that is, and absent where another schema passes the object and the key on
	 */
	readonly run: (
		value: any,
		ctx: SchemaContext,
		parent?: Record<PropertyKey, unknown>,
		key?: PropertyKey,
		entry?: 1
	) => TOutput;
	/** Type-only, never set at runtime. */
	readonly '~types'?: { readonly input: TInput };
	/**
	 * Type-only, never set at runtime. `true` on a `SchemaRefinement`. It is
	 * declared here as a `boolean` so that any other schema, a `transform`
	 * included, is not assignable to one.
	 */
	readonly '~refines'?: boolean;
}

/**
 * A schema of any types, for code that holds or reads one without typing its
 * output. Every schema is assignable to it, and to a bare `Schema`, whose
 * output, input, and `def` are `unknown` where these are `any`.
 */
export type AnySchema = Schema<any, any, string, any>;

/**
 * What the `def` of each kind of schema holds: the contract for reading a
 * schema as data. `kind` names an entry here, and `def` is that entry's type.
 *
 * Some exports have no kind of their own. `message`, `flavor`, `brand`, and
 * `meta` return the `kind` and `def` of the schema they were given. A
 * `memo_union` is a `union`, which `is_memo_union` tells apart, `void` is a
 * `literal` of `undefined`, and a `check_at` is a `check`.
 *
 * A schema of a kind defined outside this module is typed by adding its
 * entry through declaration merging, which adds it to `SchemaNode` too.
 */
export interface SchemaDefs {
	string: undefined;
	number: undefined;
	boolean: undefined;
	bigint: undefined;
	unknown: undefined;
	literal: SchemaLiteral;
	literals: ReadonlyArray<SchemaLiteral>;
	optional: { readonly schema: SchemaNode };
	nullable: { readonly schema: SchemaNode };
	/** `value` replaces `undefined`, and is returned as it is. */
	with_default: { readonly schema: SchemaNode; readonly value: unknown };
	/** `make` is called for each `undefined`, and what it returns replaces it. */
	with_default_fn: { readonly schema: SchemaNode; readonly make: () => unknown };
	/**
	 * The function given, which returns the schema deferred to. A recursive
	 * schema comes back to itself through it, so a walk that calls it keeps
	 * track of the schemas it has visited.
	 */
	lazy: () => SchemaNode;
	/** The entries, in the order they run. */
	object: Readonly<Record<string, SchemaNode>>;
	loose_object: Readonly<Record<string, SchemaNode>>;
	strip_object: Readonly<Record<string, SchemaNode>>;
	/** The entries, in the order they run, and `rest`, the schema of the other keys' values. */
	object_with_rest: {
		readonly entries: Readonly<Record<string, SchemaNode>>;
		readonly rest: SchemaNode;
	};
	/** The schema of the values. */
	record: SchemaNode;
	/** `key`, the schema of the keys, and `value`, of the values. */
	keyed_record: { readonly key: SchemaNode; readonly value: SchemaNode };
	/** The schema of every item. */
	array: SchemaNode;
	/** The options, in the order they are tried. */
	union: ReadonlyArray<SchemaNode>;
	/** `key` is the discriminator, a `literal` entry of every one of `options`. */
	tagged_union: {
		readonly key: string;
		readonly options: ReadonlyArray<SchemaNode<'object' | 'loose_object' | 'strip_object'>>;
	};
	/** The schema, then the steps after it, each run on the output of the one before. */
	pipe: ReadonlyArray<SchemaNode>;
	min_length: number;
	max_length: number;
	min_value: number | bigint;
	max_value: number | bigint;
	integer: undefined;
	safe_integer: undefined;
	regex: RegExp;
	uuid: undefined;
	iso_datetime: undefined;
	to_lower_case: undefined;
	to_integer: SchemaToIntegerDef;
	check: (value: any) => boolean;
	transform: (value: any) => unknown;
}

/** The `kind` of every schema and action `SchemaDefs` describes. */
export type SchemaKind = keyof SchemaDefs;

/** The type of `def` for the kind `TKind`. */
export type SchemaDef<TKind extends SchemaKind = SchemaKind> = SchemaDefs[TKind];

/**
 * A schema read as data: a union of one member per kind, each pairing its
 * `kind` with its `def`, so checking `kind` narrows `def`. With no argument
 * it is every kind, and with one it is the member of that kind.
 *
 * The schemas inside a `def` are typed as this too, so a walk needs no cast:
 *
 * ```ts
 * const count = (schema: SchemaNode): number => {
 * 	switch (schema.kind) {
 * 		case 'optional':
 * 		case 'nullable':
 * 		case 'with_default':
 * 		case 'with_default_fn':
 * 			return 1 + count(schema.def.schema);
 * 		case 'array':
 * 		case 'record':
 * 			return 1 + count(schema.def);
 * 		default:
 * 			return 1;
 * 	}
 * };
 * ```
 *
 * A schema whose type doesn't name its kind, as `AnySchema` and a bare `Schema`
 * don't, isn't assignable to it. Narrow it with `is_schema`.
 */
export type SchemaNode<TKind extends SchemaKind = SchemaKind> = TKind extends unknown
	? SchemaOfKind<TKind>
	: never;

/**
 * The member of `SchemaNode` of one kind. Exported so a declaration emitted for
 * a function that returns a `SchemaNode` can name it.
 */
export interface SchemaOfKind<TKind extends SchemaKind> extends Schema<
	unknown,
	unknown,
	TKind,
	SchemaDefs[TKind]
> {}

/**
 * The output type of a schema, the type its `run` returns. `Infer<Schema>` is
 * `unknown` and `Infer<AnySchema>` is `any`.
 *
 * A helper generic over the schemas of this library and of others writes
 * `T extends Schema ? Infer<T> : never`. The shorter `Infer<T & Schema>` is
 * `unknown` even where `T` is a schema of this library.
 */
export type Infer<T extends Schema> = ReturnType<T['run']>;

/** The input type a schema accepts. */
export type InferInput<T extends Schema> = NonNullable<T['~types']>['input'];

/**
 * A schema that refines or transforms an already-typed value, for use in `pipe`.
 *
 * Its `run` may trust the type it is given. Outside a `pipe` nothing has
 * checked that type: `min_length(1)` throws on `undefined`, and `regex(/5/)`
 * accepts the number `5`.
 *
 * A `pipe` refuses an action that takes less than the step before it gives:
 * `pipe(nullable(number), min_value(0))` is a type error, as `null` would reach
 * `min_value`. It takes one that takes more, as `check((v: unknown) => ...)`
 * after `string`.
 *
 * Only a step that is itself an action is checked this way. One that holds an
 * action may take less than it is given:
 * `pipe(nullable(string), union([regex(/n/)]))` compiles, and matches `null`,
 * which `regex` reads as `'null'`.
 */
export interface SchemaAction<
	TOutput,
	TInput = TOutput,
	TKind extends string = string,
	TDef = unknown
> extends Schema<TOutput, TInput, TKind, TDef> {
	/** Type-only, never set at runtime: what the action takes, read as a parameter. */
	readonly '~accepts'?: (input: TInput) => void;
	/** Type-only, never set at runtime: `action` has a `pipe` check the step by `~accepts` alone. */
	readonly '~types'?: { readonly input: TInput; readonly action: true };
}

/**
 * An action whose `run` returns the value it is given or fails, so a `pipe`
 * types the step's output as the output of the step before it:
 * `pipe(literals([1, 2]), integer)` outputs `1 | 2`, where `integer` alone is a
 * `number`. Every action the library makes but `transform`, `to_lower_case`,
 * and `to_integer`, which change the value, is typed as one.
 */
export interface SchemaRefinement<
	TOutput,
	TInput = TOutput,
	TKind extends string = string,
	TDef = unknown
> extends SchemaAction<TOutput, TInput, TKind, TDef> {
	/** Type-only, never set at runtime: says `run` returns the value it is given. */
	readonly '~refines'?: true;
}

/**
 * The entries of an object schema: a schema for each key.
 *
 * A type written out for entries is a type alias and not an interface: an
 * interface has no implicit index signature, so it is not assignable to this.
 */
export type SchemaEntries = Record<string, Schema>;

type Flatten<T> = { [K in keyof T]: T[K] } & {};

/**
 * The kinds `SchemaEntryTakesMissing` can answer `true` for. A kind added to its
 * chain of tests goes here too, or it answers `false`.
 *
 * It tests for these first, so that an entry of any other kind is decided by one
 * test, which costs the checker fewer instantiations than the chain alone.
 */
type EntryMayTakeMissing = {
	readonly kind:
		'optional' | 'with_default' | 'with_default_fn' | 'nullable' | 'lazy' | 'union' | 'pipe';
};
/** As `EntryMayTakeMissing`, for `SchemaEntryLeavesMissingOut`. */
type EntryMayLeaveMissingOut = {
	readonly kind: 'optional' | 'nullable' | 'lazy' | 'pipe' | 'union';
};

/**
 * Whether an object schema types the key of the entry `T` as optional in its
 * input. An `optional`, a `with_default`, and a `with_default_fn` make it so, a
 * `nullable`, a `lazy`, and a `pipe` do where what they start with does, and a
 * `union` where an option does. A `check` or a `transform` that is the entry
 * itself doesn't, though a parse hands it the `undefined` of a missing key.
 *
 * An entry typed as a union of schemas makes the key optional where every one
 * does, and `any` makes it optional.
 *
 * Exported so a declaration emitted for a generic function that returns an
 * object schema's input can name it: inlined, it would be written out without
 * end.
 */
export type SchemaEntryTakesMissing<T> = 0 extends 1 & T
	? true
	: T extends EntryMayTakeMissing
		? T extends { readonly kind: 'optional' | 'with_default' | 'with_default_fn' }
			? true
			: T extends { readonly kind: 'nullable'; readonly def: SchemaWrapperDef<infer U> }
				? SchemaEntryTakesMissing<U>
				: T extends { readonly kind: 'lazy'; readonly def: () => infer U }
					? SchemaEntryTakesMissing<U>
					: T extends { readonly kind: 'union'; readonly def: ReadonlyArray<infer U> }
						? true extends SchemaEntryTakesMissing<U>
							? true
							: false
						: T extends { readonly kind: 'pipe'; readonly '~types'?: { readonly first: infer U } }
							? SchemaEntryTakesMissing<U>
							: false
		: false;

/**
 * Whether `T` is an `optional`, or a `pipe` that starts with one, through
 * every pipe it starts with. As an entry, such a `pipe` runs no step for a
 * missing key.
 *
 * Exported for the reason `SchemaEntryTakesMissing` is.
 */
export type SchemaPipeStartsOptional<T> = T extends { readonly kind: 'optional' }
	? true
	: T extends { readonly kind: 'pipe'; readonly '~types'?: { readonly first: infer U } }
		? SchemaPipeStartsOptional<U>
		: false;

/**
 * Whether a missing key can stay out of the output of the entry `T`, which
 * makes the key optional in an object schema's output type:
 *
 * - An `optional` leaves it out, under a `nullable` or a `lazy` too, and a
 *   default fills it in.
 * - A `pipe` that starts with an `optional` leaves it out where the pipe is the
 *   entry itself, as `TEntry` says, since it then runs no step.
 * - Otherwise a `pipe` leaves it out where it takes a missing key and can give
 *   `undefined`, and so does a `union`.
 *
 * A default of `undefined` leaves the key out of the output too, which the types
 * don't say.
 *
 * An entry typed as a union of schemas makes the key optional where one of them
 * does, and so does a `pipe` whose first schema is typed as such a union.
 *
 * Exported for the reason `SchemaEntryTakesMissing` is, for an output.
 */
export type SchemaEntryLeavesMissingOut<T, TEntry extends boolean = true> = 0 extends 1 & T
	? true
	: T extends EntryMayLeaveMissingOut
		? T extends { readonly kind: 'optional' }
			? true
			: T extends { readonly kind: 'nullable'; readonly def: SchemaWrapperDef<infer U> }
				? SchemaEntryLeavesMissingOut<U, false>
				: T extends { readonly kind: 'lazy'; readonly def: () => infer U }
					? SchemaEntryLeavesMissingOut<U, false>
					: T extends { readonly kind: 'pipe' | 'union'; readonly run: (...args: any) => infer O }
						? [TEntry] extends [true]
							? true extends SchemaPipeStartsOptional<T>
								? true
								: EntryGivesUndefined<T, O>
							: EntryGivesUndefined<T, O>
						: false
		: false;

/** Whether `T`, which outputs `O`, takes a missing key and can give `undefined`. */
type EntryGivesUndefined<T, O> = [SchemaEntryTakesMissing<T>] extends [true]
	? undefined extends O
		? true
		: false
	: false;

/**
 * The output of an object schema with the entries `T`, each key optional
 * where its entry can leave a missing key out, and none `readonly`: a
 * `readonly` on the entries is of the entries object, not of the value
 * parsed. Distributes over a union of entries, one output for each.
 *
 * A `loose_object` and an `object_with_rest` add an index signature to this, and
 * to `SchemaEntriesInput`. `Infer` and `InferInput` of the schema have it.
 */
// Both halves map over `keyof T` and remap the key, and not over a set of
// keys worked out beside it: a property of a mapped type over `keyof T` is
// the entry's, so an entry's doc comment and its definition reach the output's
// property, where one over `Exclude<keyof T, ...>` has neither.
// `src/test/schema.docs.test.ts` asks the language service for both.
// Each key is decided by its own entry, in the `as` clause: tested against
// the union of the optional keys, a known key beside an index signature of
// optional entries extends the signature's `string` among them, and would be
// optional too, and one beside an index signature of required entries is lost
// from a union indexed by that `string`.
// Distributed first, as each half of a union of entries would distribute on
// its own and the intersection cross them
export type SchemaEntriesOutput<T extends SchemaEntries> = T extends unknown
	? Flatten<
			{
				-readonly [
					K in keyof T as true extends SchemaEntryLeavesMissingOut<T[K]> ? never : K
				]: Infer<T[K]>;
			} & {
				-readonly [
					K in keyof T as true extends SchemaEntryLeavesMissingOut<T[K]> ? K : never
				]?: Infer<T[K]>;
			}
		>
	: never;

/**
 * The input of an object schema with the entries `T`, each key optional
 * as `SchemaEntryTakesMissing` says, and none `readonly`. Distributes over a
 * union of entries as `SchemaEntriesOutput` does.
 */
// mapped, decided, and distributed for the reasons `SchemaEntriesOutput` is
export type SchemaEntriesInput<T extends SchemaEntries> = T extends unknown
	? Flatten<
			{
				-readonly [
					K in keyof T as [SchemaEntryTakesMissing<T[K]>] extends [true] ? never : K
				]: InferInput<T[K]>;
			} & {
				-readonly [
					K in keyof T as [SchemaEntryTakesMissing<T[K]>] extends [true] ? K : never
				]?: InferInput<T[K]>;
			}
		>
	: never;

/**
 * The output of `object` and `strip_object`: `SchemaEntriesOutput` of the
 * entries, or `Record<string, never>` where there are none, as both output an
 * object with no keys then, and `{}` is any value but `null` and `undefined`.
 * Distributes over a union of entries, as `keyof` of a union is only the shared keys.
 */
export type SchemaObjectOutput<T extends SchemaEntries> = T extends unknown
	? [keyof T] extends [never]
		? Record<string, never>
		: SchemaEntriesOutput<T>
	: never;

/**
 * The input of `object`: `SchemaEntriesInput` of the entries, or
 * `Record<string, never>` where there are none, as it then refuses every key.
 */
export type SchemaObjectInput<T extends SchemaEntries> = T extends unknown
	? [keyof T] extends [never]
		? Record<string, never>
		: SchemaEntriesInput<T>
	: never;

/**
 * The input of `strip_object`: `SchemaEntriesInput` of the entries, or
 * `Record<string, unknown>` where there are none, as it then takes any object
 * that isn't an array.
 */
export type SchemaStripObjectInput<T extends SchemaEntries> = T extends unknown
	? [keyof T] extends [never]
		? Record<string, unknown>
		: SchemaEntriesInput<T>
	: never;

/**
 * What `parse` returns: the output of a value that matches, or the issues of
 * one that doesn't. It holds the first hundred, and nothing says when there
 * were more.
 */
export type SchemaResult<T> = { ok: true; value: T } | { ok: false; issues: Array<SchemaIssue> };

/** A value `literal` and `literals` match: any primitive but a symbol. */
export type SchemaLiteral = string | number | bigint | boolean | null | undefined;

//
// Core
//

/**
 * Runs the entries in order and returns the output, or `undefined` when one
 * failed in probe mode.
 *
 * The output is `value` itself until an entry's output differs from its input,
 * which starts a copy with the entries before it. Values differ by `Object.is`,
 * as in every container: `===` would miss a `0` made `-0`, and would copy for a
 * `NaN` that passes.
 *
 * It is first in the module because the core bundle measured smaller than with
 * it beside the object schemas.
 */
const run_entries = (
	keys: Array<string>,
	schemas: Array<AnySchema>,
	value: Record<string, unknown>,
	ctx: SchemaContext
): Record<string, unknown> | undefined => {
	let output: Record<string, unknown> | undefined;
	for (let i = 0; i < keys.length; i++) {
		const key = keys[i]!;
		const input = value[key];
		const count = ctx.fails;
		// `value` and `key` let an entry tell a missing key from `undefined`, and `1`
		// says it is the entry itself, see `run` of `Schema`
		const v = schemas[i]!.run(input, ctx, value, key, 1);
		if (ctx.fails > count) {
			if (ctx.probe) return;
			prefix_path(ctx.issues!, count, key);
		} else if (output) {
			// a key the input doesn't have stays out of the output
			if (v !== undefined || key in value) output[key] = v;
		} else if (!Object.is(v, input)) {
			output = {};
			// only this schema's keys, in its order
			for (let j = 0; j < i; j++) {
				const k = keys[j]!;
				const u = value[k];
				if (u !== undefined || k in value) output[k] = u;
			}
			output[key] = v;
		}
	}
	return output ?? value;
};

/** The most issues a parse builds, for the reason in `fail`. The Rust crate's `MAX_ISSUES` is kept equal. */
const MAX_ISSUES = 100;

/**
 * Reports a failure from a schema's `run`. Returns `value` so a `run` can fail
 * in expression position.
 *
 * @param expected - describes what was expected, defaulting to `kind`
 * @mutates ctx - increments `ctx.fails`, and outside probe mode, for the first hundred failures of a parse, pushes to `ctx.issues`, creating it on the first
 */
export const fail = (
	ctx: SchemaContext,
	kind: string,
	value: unknown,
	expected: string = kind
): any => {
	// past the hundredth a failure is counted and builds no issue: a path is
	// as long as the failing value is deep, so issues without a bound hold memory in
	// the product of the input's size and its depth. A container's prefix and
	// a `message` read `issues` from a count, so past the cap they find none
	if (ctx.fails++ < MAX_ISSUES && !ctx.probe) {
		const issue: SchemaIssue = {
			kind,
			expected,
			// `get_issue_value` names a type the same way, to compare against this.
			// `isFinite` converts what it is given, and is given only a number
			received:
				value === null
					? 'null'
					: Array.isArray(value)
						? 'array'
						: typeof value === 'number' && !isFinite(value)
							? '' + value
							: typeof value,
			path: [],
			message: undefined
		};
		// the first issue is the array's one element: a push onto an empty array
		// grows it to hold many
		if (ctx.issues) ctx.issues.push(issue);
		else ctx.issues = [issue];
	}
	return value;
};

/**
 * Adds `key` to the path of every issue from the index `from` on. It must
 * not be called in probe mode, where `ctx.issues` can be `undefined`.
 *
 * A path is built innermost first, and `parse` and `parse_or_throw` reverse it as
 * they return it. Copying the path here, or `unshift`, would move every key
 * already there at each level, which is time in the square of the input's depth.
 */
const prefix_path = (issues: Array<SchemaIssue>, from: number, key: PropertyKey): void => {
	// the first key is an array of one: a push onto an empty array grows it to hold many
	for (let i = from; i < issues.length; i++)
		issues[i]!.path.length ? issues[i]!.path.push(key) : (issues[i]!.path = [key]);
};

/**
 * Reports a failure about `key` of `value`, as `fail` does, with `key` added to
 * the issue's path. In probe mode `value[key]` is not read, as nothing would use
 * it, and `fail` is handed `true` in its place.
 */
const fail_at = (
	ctx: SchemaContext,
	kind: string,
	value: Record<PropertyKey, unknown>,
	expected: string,
	key: PropertyKey
): void => {
	const count = ctx.fails;
	fail(ctx, kind, ctx.probe || value[key], expected);
	if (!ctx.probe) prefix_path(ctx.issues!, count, key);
};

/** Whether `value` is not an object. `null`, an array, and a function are not one here. */
const not_object = (value: unknown): boolean =>
	value === null || typeof value !== 'object' || Array.isArray(value);

/**
 * Validates `value`, returning the output or the issues found. If nothing
 * changed, the output is `value` itself. Otherwise it can share parts with it.
 *
 * @throws RangeError when a recursive schema runs out of stack, on input that is
 *   cyclic or nested too deep. Firefox throws its `InternalError` instead.
 */
export const parse = <T extends Schema>(schema: T, value: unknown): SchemaResult<Infer<T>> => {
	const ctx: SchemaContext = { issues: undefined, fails: 0, probe: false };
	const output = schema.run(value, ctx) as Infer<T>;
	if (!ctx.fails) return { ok: true, value: output };
	// each path was built innermost first, and a path of one key or none is its own reverse
	for (const issue of ctx.issues!) if (issue.path.length > 1) issue.path.reverse();
	return { ok: false, issues: ctx.issues! };
};

/**
 * Validates `value` and returns the output, as `parse` gives it.
 *
 * @throws SchemaError when `value` doesn't match
 * @throws RangeError as `parse` does, on input that is cyclic or nested too deep
 */
export const parse_or_throw = <T extends Schema>(schema: T, value: unknown): Infer<T> => {
	const ctx: SchemaContext = { issues: undefined, fails: 0, probe: false };
	const output = schema.run(value, ctx) as Infer<T>;
	if (ctx.fails) {
		for (const issue of ctx.issues!) if (issue.path.length > 1) issue.path.reverse();
		throw new SchemaError(ctx.issues!, ctx.fails);
	}
	return output;
};

/**
 * Checks whether `value` matches `schema`, without building issues
 * and stopping at the first failure.
 * Narrows to the input type because the output is discarded.
 *
 * A failed check narrows too, by removing the input type, which is wrong for a
 * schema that refuses some values of that type. After
 * `if (is(pipe(string, min_length(3)), value)) return`, a `string | number` is
 * typed `number`, though a short string reaches it.
 *
 * @throws RangeError as `parse` does, on input that is cyclic or nested too deep
 */
export const is = <T extends Schema>(schema: T, value: unknown): value is InferInput<T> => {
	const ctx: SchemaContext = { issues: undefined, fails: 0, probe: true };
	schema.run(value, ctx);
	return !ctx.fails;
};

/**
 * Checks whether `value` has the shape of a schema: an object with a string
 * `kind`, a `def`, and a `run` function.
 *
 * It doesn't look at whether `kind` is one `SchemaDefs` describes or whether
 * `def` is what that kind holds, so it doesn't validate a schema that came from
 * elsewhere.
 *
 * A schema typed with its kind keeps its own type, while one typed as a bare
 * `Schema` or `AnySchema` (as recursive schemas usually are) narrows to
 * `SchemaNode`, whose output type is `unknown`.
 */
export const is_schema = (value: unknown): value is SchemaNode =>
	typeof value === 'object' &&
	value !== null &&
	typeof (value as AnySchema).kind === 'string' &&
	typeof (value as AnySchema).run === 'function' &&
	'def' in value;

/**
 * Formats an issue as `path: expected X, received Y`, the path's keys joined
 * with `.`, or as `expected X, received Y` where the root value failed.
 *
 * A key that isn't only word characters is quoted as JSON: `a.b` is two keys
 * and `"a.b"` is one, and a key with a newline or carriage return stays on its
 * line. Text set by `message` replaces `expected X, received Y`, and is not
 * escaped.
 */
export const format_issue = (issue: SchemaIssue): string =>
	(issue.path.length
		? issue.path
				.map(String)
				.map((key) => (/^\w+$/.test(key) ? key : JSON.stringify(key)))
				.join('.') + ': '
		: '') + (issue.message ?? `expected ${issue.expected}, received ${issue.received}`);

/**
 * Reads the value `issue` is about out of `input`, by following `issue.path`
 * through own keys. It refuses where it would have to guess, with `ok` as
 * `false`:
 *
 * - when the path leads through something that isn't an object or array
 * - when what it finds is not of the type the issue received
 *
 * A missing key reads as `undefined`, as it did to the schema, so a missing
 * required key is found with the value `undefined`. An `invalid_key` issue is
 * about a key, so the last key of its path is returned: the key refused, unless
 * the key schema added to the path with a `check_at`.
 *
 * It can return a value other than the one that failed. Where an earlier step of
 * a `pipe` replaced the value with one of the same type, the issue is about the
 * replacement, and the input's value at that path is returned.
 *
 * @param input - the value given to `parse`, unchanged since
 */
export const get_issue_value = (
	issue: SchemaIssue,
	input: unknown
): { ok: true; value: unknown } | { ok: false } => {
	// a key's issue is about the key, the last of the path
	if (issue.kind === 'invalid_key') return { ok: true, value: issue.path[issue.path.length - 1] };
	let value: any = input;
	for (const key of issue.path) {
		if (value === null || typeof value !== 'object') return { ok: false };
		value = Object.hasOwn(value, key) ? value[key] : undefined;
	}
	// the type as `fail` names it
	return (value === null
		? 'null'
		: Array.isArray(value)
			? 'array'
			: typeof value === 'number' && !isFinite(value)
				? '' + value
				: typeof value) === issue.received
		? { ok: true, value }
		: { ok: false };
};

/**
 * Formats an issue as `format_issue` does, with the value that failed in place
 * of its type where `get_issue_value` finds it and it is a string, a number, or
 * a boolean: `kind: expected "function" | "variable", received "funtion"`.
 *
 * The text holds part of the input, so keep it where the input itself could go.
 * It is for where the input is still held, as at the catch site of
 * `parse_or_throw`: `error.issues.map((issue) => format_issue_with_value(issue, input))`.
 *
 * - A string is quoted as JSON, so a `\n` or `\r` can't add a line. One longer
 *   than 32 code units is cut there, with `…` after the closing quote.
 * - An `unknown_key` or a `missing_key` issue is written as `format_issue`
 *   writes it: what failed is whether the key is present, and an unknown key's
 *   value is the one most likely sent by mistake.
 * - An `invalid_key` issue is written with the key `get_issue_value` gives.
 *
 * @param input - the value given to `parse`, unchanged since
 */
export const format_issue_with_value = (issue: SchemaIssue, input: unknown): string => {
	// an `unknown_key` or a `missing_key` is about whether the key is there, so no
	// value is looked up, nor for an issue with a `message`, whose text replaces
	// what was received
	const found =
		issue.message === undefined &&
		issue.kind !== 'unknown_key' &&
		issue.kind !== 'missing_key' &&
		get_issue_value(issue, input);
	const value = found && found.ok ? found.value : undefined;
	const text =
		typeof value === 'string'
			? JSON.stringify(value.slice(0, 32)) + (value.length > 32 ? '…' : '')
			: typeof value === 'number' || typeof value === 'boolean'
				? Object.is(value, -0)
					? '-0'
					: '' + value
				: '';
	return format_issue(text ? { ...issue, received: text } : issue);
};

/**
 * Thrown by `parse_or_throw`. The message lists the first ten issues, one per
 * line, as `format_issue` writes them, and then how many more failures there
 * were. `issues` holds the first hundred, and the message counts every failure:
 * for an input that failed five hundred times it ends `and 490 more`. The error
 * holds no more of the input than its issues do, see `SchemaIssue`.
 *
 * It can also be made from the issues of a failed `parse`, whose result carries
 * no count, so the message then counts only those issues.
 */
export class SchemaError extends Error {
	issues: Array<SchemaIssue>;

	/**
	 * @param fails - how many failures the parse counted, which is more than `issues` holds past the hundredth. Defaults to `issues.length`
	 */
	constructor(issues: Array<SchemaIssue>, fails: number = issues.length) {
		super(
			issues.slice(0, 10).map(format_issue).join('\n') +
				(fails > 10 ? `\nand ${fails - 10} more` : '')
		);
		this.name = 'SchemaError';
		this.issues = issues;
	}
}

//
// Primitives
//

// Every schema but a `pipe` is typed by an interface whose type arguments are
// only what it was given, so a declaration emitted for a schema that holds it
// names it, and doesn't write out an output and an input

/** The type of `string`. */
export interface StringSchema extends Schema<string, string, 'string', undefined> {}

/** The type of `number`. */
export interface NumberSchema extends Schema<number, number, 'number', undefined> {}

/** The type of `boolean`. */
export interface BooleanSchema extends Schema<boolean, boolean, 'boolean', undefined> {}

/** The type of `bigint`. */
export interface BigintSchema extends Schema<bigint, bigint, 'bigint', undefined> {}

/** The type of `unknown`. */
export interface UnknownSchema extends Schema<unknown, unknown, 'unknown', undefined> {}

/** Matches a string. */
export const string: StringSchema = {
	kind: 'string',
	def: undefined,
	run: (value, ctx) => (typeof value === 'string' ? value : fail(ctx, 'string', value))
};

/**
 * Matches a finite number. `NaN` and the infinities fail, and so does a number too
 * large for a double in a JSON text, since `JSON.parse` reads `1e999` as `Infinity`.
 */
export const number: NumberSchema = {
	kind: 'number',
	def: undefined,
	// true of a finite number and of nothing else, so the type is not asked first
	run: (value, ctx) => (Number.isFinite(value) ? value : fail(ctx, 'number', value))
};

/** Matches `true` and `false`. */
export const boolean: BooleanSchema = {
	kind: 'boolean',
	def: undefined,
	run: (value, ctx) => (typeof value === 'boolean' ? value : fail(ctx, 'boolean', value))
};

/** Matches a bigint, which JSON has no form of: `to_json_schema` refuses it. */
export const bigint: BigintSchema = {
	kind: 'bigint',
	def: undefined,
	run: (value, ctx) => (typeof value === 'bigint' ? value : fail(ctx, 'bigint', value))
};

/**
 * Accepts anything.
 *
 * As an object entry it still needs its key: `object({a: unknown})` accepts
 * `{a: undefined}`, and fails `{}` with a `missing_key` issue. An inherited key
 * counts as there. Write `optional(unknown)` to let the key be missing.
 *
 * It needs the key under a wrapper that passes the object and the key on too, such as
 * `nullable` (see `run` of `Schema`). In a `union`, another option can let the
 * key be missing, see `union`. Where it isn't told of a key it accepts
 * `undefined`, as at the top level or as an array's item.
 */
export const unknown: UnknownSchema = {
	kind: 'unknown',
	def: undefined,
	run: (value, ctx, parent, key) =>
		// the key comes with the object
		value === undefined && parent && !((key as string) in parent)
			? fail(ctx, 'missing_key', value, 'a required key')
			: value
};

/**
 * What an option adds to a union's `expected`: one part, or an array of them. `flatMap`
 * and `flat` keep a part that is not in an array as it is.
 *
 * - An object schema, a `record`, a `keyed_record`, or a `tagged_union` is
 *   `object`. So is a kind defined outside the library whose name holds
 *   `object`, `record`, or `tagged`, such as `object_id` or `untagged`.
 * - A `literal` or a `literals` is each of its values, written as
 *   `format_literals` writes them.
 * - A `union` is the parts of its options, at any depth, and a `pipe` is the
 *   parts of its first schema.
 * - A schema that holds another as `def.schema`, as an `optional` does, is the parts
 *   of that one, and a `nullable` adds `null` after them.
 * - Any other schema is its kind. That includes a `lazy`, so a recursive union is
 *   never followed back to itself.
 */
const describe_option = ({ kind, def }: AnySchema): string | Array<string> =>
	// one test for every object schema is fewer bytes than a comparison for each, and
	// `tagged` measured 5 fewer than `tagged_union` in a union's bundle. It comes before
	// the test for a wrapper, as an `object`'s `def` can have an entry named `schema`
	/object|record|tagged/.test(kind)
		? 'object'
		: kind === 'literal' || kind === 'literals'
			? // not a call of `format_literals`, which measured more bytes in a union's bundle
				[def].flat().map((v) => (typeof v === 'string' ? JSON.stringify(v) : String(v)))
			: kind === 'union'
				? (def as Array<AnySchema>).flatMap(describe_option)
				: kind === 'pipe'
					? describe_option((def as Array<AnySchema>)[0]!)
					: def?.schema?.run
						? [describe_option(def.schema), kind === 'nullable' ? 'null' : []].flat()
						: kind;

/**
 * Writes literals for an issue's `expected`, joined by ` | `, with strings quoted.
 * `describe_option` writes each one the same way.
 */
const format_literals = (values: Iterable<unknown>): string =>
	Array.from(values, (v) => (typeof v === 'string' ? JSON.stringify(v) : String(v))).join(' | ');

/** The type of `literal(value)`, where `T` is the type of `value`. */
export interface LiteralSchema<T extends SchemaLiteral> extends Schema<T, T, 'literal', T> {}

/**
 * Matches a single value by `===`, so `0` and `-0` match each other, and
 * matches `NaN` when the value is `NaN`, which `===` alone never would.
 *
 * As an object entry `literal(undefined)` still needs its key, as `unknown` does.
 * Write `optional(literal(undefined))` to let the key be missing.
 */
// @__NO_SIDE_EFFECTS__
export const literal = <const T extends SchemaLiteral>(value: T): LiteralSchema<T> => {
	// built on first failure and kept, so a later miss while probing costs no allocation
	let expected: string | undefined;
	return {
		kind: 'literal',
		def: value,
		// two closures chosen once here, as in `message`. Only `undefined` is what
		// a missing key reads as, so only its literal takes the object and the
		// key: a `run` of four parameters measured slower for every literal
		run:
			value === undefined
				? (v, ctx, parent, key) =>
						v === value
							? // the key comes with the object
								parent && !((key as string) in parent)
								? fail(ctx, 'missing_key', v, 'a required key')
								: v
							: fail(ctx, 'literal', v, (expected ??= format_literals([value])))
				: (v, ctx) =>
						// `NaN` is the one value that isn't itself, and is looked for only after a miss
						// eslint-disable-next-line no-self-compare
						v === value || (v !== v && value !== value)
							? v
							: fail(ctx, 'literal', v, (expected ??= format_literals([value])))
	};
};

/** The type of `void`. */
export interface VoidSchema extends Schema<void, void, 'literal', undefined> {}

/**
 * Matches `undefined`, typed `void`, so a function whose parameter is typed from
 * it can be called with no argument: `(input: Infer<typeof s.void>) => ...` is
 * called as `f()`.
 *
 * It is `literal(undefined)` in all but its types, so its `kind` is `'literal'`.
 * As an object entry it still needs its key, as that literal does. Write
 * `optional(s.void)` to let the key be missing.
 */
const void_: VoidSchema = {
	kind: 'literal',
	def: undefined,
	// the closure `literal(undefined)` has, with its `expected` written out
	run: (v, ctx, parent, key) =>
		v === undefined
			? // the key comes with the object
				parent && !((key as string) in parent)
				? fail(ctx, 'missing_key', v, 'a required key')
				: v
			: fail(ctx, 'literal', v, 'undefined')
};
export { void_ as void };

/** The type of `literals(values)`, where `T` is the type of `values`. */
export interface LiteralsSchema<T extends ReadonlyArray<SchemaLiteral>> extends Schema<
	T[number],
	T[number],
	'literals',
	T
> {}

/**
 * Matches any of `values`, each as `literal` matches one. With `undefined` among
 * them it still needs its key as an object entry, as `literal(undefined)` does.
 *
 * Don't change `values` afterwards: what it matches is read once, when the schema is
 * made, but `def` is the array itself.
 */
// @__NO_SIDE_EFFECTS__
export const literals = <const T extends ReadonlyArray<SchemaLiteral>>(
	values: T
): LiteralsSchema<T> => {
	let expected: string | undefined;
	// built once here and kept in the closure, so `def` stays the array. `has`
	// matches as `includes` does, `NaN` included, in a time the length doesn't
	// set, and the first value is looked at before it. An empty list's first is
	// `NaN`, which `===` never matches, and not the `undefined` it would read as
	const set = new Set(values);
	const first = values.length ? values[0] : NaN;
	return {
		kind: 'literals',
		def: values,
		// two closures chosen once here, as in `literal`
		run: set.has(undefined)
			? (v, ctx, parent, key) =>
					v === undefined
						? parent && !((key as string) in parent)
							? fail(ctx, 'missing_key', v, 'a required key')
							: v
						: v === first || set.has(v)
							? v
							: fail(ctx, 'literals', v, (expected ??= format_literals(values)))
			: (v, ctx) =>
					v === first || set.has(v)
						? v
						: fail(ctx, 'literals', v, (expected ??= format_literals(values)))
	};
};

//
// Wrappers
//

// `optional`, `nullable`, `with_default`, and `with_default_fn` hold their
// schema as `def.schema`

/**
 * The `def` of `optional` and `nullable`, which the `def` of each default extends.
 *
 * It is an interface because an interface has no implicit index signature. A type
 * alias of the same fields would be assignable to `SchemaEntries`, and
 * `tagged_union` would take an `optional` as if it were an object schema.
 */
export interface SchemaWrapperDef<T extends Schema> {
	readonly schema: T;
}

/**
 * The `def` of `with_default`. An interface, since a type alias would be assignable to
 * `SchemaEntries` when `value` is a schema or `any`, see `SchemaWrapperDef`.
 */
export interface SchemaDefaultDef<T extends Schema> extends SchemaWrapperDef<T> {
	readonly value: Infer<T>;
}

/** The `def` of `with_default_fn`. */
export interface SchemaDefaultFnDef<T extends Schema> extends SchemaWrapperDef<T> {
	readonly make: () => Infer<T>;
}

/**
 * The output of a default over `T`, where the default itself is never `undefined`.
 *
 * A default never hands `T` an `undefined`. So where `T` is an `optional`, or a
 * `nullable` of one, the `undefined` the `optional` adds is left out:
 * `with_default(optional(string), 'd')` outputs a `string`. Any other `undefined`
 * in the output of `T` stays, such as one a `transform` can give.
 */
export type SchemaDefaultOutput<T extends Schema> = T extends {
	readonly kind: 'optional';
	readonly def: SchemaWrapperDef<infer U>;
}
	? // not `Infer<U>`, which would lose a `brand` or a `flavor` of the `optional`
		Exclude<Infer<T>, undefined> | Extract<Infer<U>, undefined>
	: T extends {
				readonly kind: 'nullable';
				readonly def: SchemaWrapperDef<
					{ readonly kind: 'optional'; readonly def: SchemaWrapperDef<infer U> } & Schema
				>;
		  }
		? Exclude<Infer<T>, undefined> | Extract<Infer<U>, undefined>
		: Infer<T>;

/** The type of `optional(schema)`, where `T` is the type of `schema`. */
export interface OptionalSchema<T extends Schema> extends Schema<
	Infer<T> | undefined,
	InferInput<T> | undefined,
	'optional',
	SchemaWrapperDef<T>
> {}

/** The type of `nullable(schema)`, where `T` is the type of `schema`. */
export interface NullableSchema<T extends Schema> extends Schema<
	Infer<T> | null,
	InferInput<T> | null,
	'nullable',
	SchemaWrapperDef<T>
> {}

/**
 * Accepts `undefined`. As an object entry it makes the key optional: the
 * input may leave it out, and a key left out stays out of the output.
 *
 * `schema` is never handed that `undefined`, so a default inside doesn't replace it:
 * `optional(with_default(string, 'd'))` gives `undefined` for `undefined`.
 */
// @__NO_SIDE_EFFECTS__
export const optional = <T extends Schema>(schema: T): OptionalSchema<T> => ({
	kind: 'optional',
	def: { schema },
	run: (value, ctx) => (value === undefined ? undefined : (schema.run(value, ctx) as Infer<T>))
});

/**
 * Accepts `null`. As an object entry, a key that `schema` needs is still needed:
 * `nullable(unknown)` fails a missing key and `nullable(optional(string))`
 * accepts one.
 */
// @__NO_SIDE_EFFECTS__
export const nullable = <T extends Schema>(schema: T): NullableSchema<T> => ({
	kind: 'nullable',
	def: { schema },
	// two closures chosen once here, as in `message`
	run:
		schema.run.length > 2 || schema.kind === 'lazy'
			? (value, ctx, parent, key) =>
					value === null ? null : (schema.run(value, ctx, parent, key) as Infer<T>)
			: (value, ctx) => (value === null ? null : (schema.run(value, ctx) as Infer<T>))
});

/** The type of `with_default(schema, value)`, where `T` is the type of `schema`. */
export interface WithDefaultSchema<T extends Schema> extends Schema<
	SchemaDefaultOutput<T>,
	InferInput<T> | undefined,
	'with_default',
	SchemaDefaultDef<T>
> {}

/**
 * The type of `with_default(schema, value)` where `value` may be `undefined`,
 * as one typed by a generic schema's output may: the output of `T` as it is.
 */
export interface WithUndefinedDefaultSchema<T extends Schema> extends Schema<
	Infer<T>,
	InferInput<T> | undefined,
	'with_default',
	SchemaDefaultDef<T>
> {}

/**
 * Replaces `undefined` with `value`. As an object entry it makes the key
 * optional in the input and present in the output, unless `value` is
 * `undefined`, which leaves a missing key out.
 *
 * `value` is not validated, and every parse that fills it in gives the same
 * reference. An array or an object changed in one output is changed in all of them,
 * so use `with_default_fn` for one that may be.
 *
 * Unless `value` may be `undefined`, the output type leaves out the `undefined` of an
 * `optional`, see `SchemaDefaultOutput`.
 */
// @__NO_SIDE_EFFECTS__
export const with_default: {
	// a value of the output without the `undefined` of an `optional` first, which the output then
	// is. A value of a type that may be `undefined`, as one of a generic schema's output is,
	// fails it and takes the second
	<T extends Schema>(schema: T, value: SchemaDefaultOutput<T>): WithDefaultSchema<T>;
	<T extends Schema>(schema: T, value: Infer<T>): WithUndefinedDefaultSchema<T>;
} = (schema: AnySchema, value: unknown): Schema<any, any, 'with_default', any> => ({
	kind: 'with_default',
	def: { schema, value },
	run: (v, ctx) => (v === undefined ? value : schema.run(v, ctx))
});

/** The type of `with_default_fn(schema, make)`, as `WithDefaultSchema` is of `with_default`. */
export interface WithDefaultFnSchema<T extends Schema> extends Schema<
	SchemaDefaultOutput<T>,
	InferInput<T> | undefined,
	'with_default_fn',
	SchemaDefaultFnDef<T>
> {}

/**
 * The type of `with_default_fn(schema, make)` where `make` may return
 * `undefined`, as `WithUndefinedDefaultSchema` is of `with_default`.
 */
export interface WithUndefinedDefaultFnSchema<T extends Schema> extends Schema<
	Infer<T>,
	InferInput<T> | undefined,
	'with_default_fn',
	SchemaDefaultFnDef<T>
> {}

/**
 * Replaces `undefined` with what `make` returns, for a default that must be new on
 * every parse, such as an array or an object that may be changed, or that is
 * computed: `with_default_fn(s.array(s.string), () => [])`.
 *
 * `make` can be called for a parse that then fails, by `is`, and more than once for one
 * value where a `union` tries several options. What it returns is not validated. An object entry's
 * key and the output type are as they are for `with_default`.
 */
// @__NO_SIDE_EFFECTS__
export const with_default_fn: {
	// a `make` that returns what the output is without the `undefined` of an `optional` first,
	// as `with_default` takes a value
	<T extends Schema>(schema: T, make: () => SchemaDefaultOutput<T>): WithDefaultFnSchema<T>;
	<T extends Schema>(schema: T, make: () => Infer<T>): WithUndefinedDefaultFnSchema<T>;
} = (schema: AnySchema, make: () => unknown): Schema<any, any, 'with_default_fn', any> => ({
	kind: 'with_default_fn',
	def: { schema, make },
	run: (v, ctx) => (v === undefined ? make() : schema.run(v, ctx))
});

/** The type of `lazy(get)`, where `get` returns a `T`. */
export interface LazySchema<T extends Schema> extends Schema<
	Infer<T>,
	InferInput<T>,
	'lazy',
	() => T
> {}

/**
 * Defers to the schema returned by `get`, for recursive schemas. The first run to
 * reach it calls `get`, and the schema is kept. If `get` throws, the next run calls it
 * again. Code that reads a schema as data, such as `to_json_schema`, calls it too.
 *
 * As an object entry, a key that the schema needs is still needed:
 * `lazy(() => unknown)` fails a missing key and `lazy(() => optional(string))`
 * accepts one.
 */
// @__NO_SIDE_EFFECTS__
export const lazy = <T extends Schema>(get: () => T): LazySchema<T> => {
	let schema: T | undefined;
	return {
		kind: 'lazy',
		def: get,
		// a method for its `arguments`: the schema isn't known until the first
		// call, so this passes on the object and the key when it is given them, and
		// never the `1`. It declares two parameters, as a third and fourth cost a
		// caller that gives two
		run(value, ctx) {
			schema ??= get();
			return arguments.length > 2
				? // eslint-disable-next-line prefer-rest-params
					(schema.run(value, ctx, arguments[2], arguments[3]) as Infer<T>)
				: (schema.run(value, ctx) as Infer<T>);
		}
	};
};

/**
 * Sets `message` on every issue from the index `count` on that has none, at any
 * path. An inner `message` has already labeled its own, so the innermost wins.
 *
 * `count` is `ctx.fails` from before the schema ran. In probe mode that is never
 * below the length of `issues`, so nothing is labeled: a failure there builds no
 * issue, and a `union` lowers `fails` only to what it was when the union began.
 */
const label_issues = (
	issues: Array<SchemaIssue>,
	count: number,
	message: string | ((issue: SchemaIssue, value: unknown) => string),
	value: unknown
): void => {
	for (let i = count; i < issues.length; i++) {
		const issue = issues[i]!;
		// a function is handed a copy whose path is outermost first, as `parse`
		// returns it, and which no later key is added to
		issue.message ??=
			typeof message === 'string'
				? message
				: message({ ...issue, path: issue.path.toReversed() }, value);
	}
};

/**
 * Sets custom text on every issue `schema` reports, its children's included. An issue
 * that has a message keeps it, so the innermost `message` wins. Actions can be
 * wrapped too: `pipe(string, message(min_length(1), 'required'))`.
 *
 * A failed `union` reports one issue of its own and none of its options'. So put the
 * `message` around the union: one on an option is never seen.
 *
 * A function is called with a copy of the issue and the value `schema` was given:
 *
 * - Around an action, that is the output of the steps before it.
 * - Around a whole `pipe`, it is the pipe's input, whichever step failed.
 * - For a child's issue, it is still the value `schema` was given. The copy's `path`
 *   starts there, so `get_issue_value(issue, value)` looks up the child's value.
 *
 * An issue otherwise holds nothing of the input but keys, so text built from the
 * value puts input where there was none.
 *
 * The result is a new schema with the `kind` and `def` of `schema`, and any metadata
 * `meta` attached to it.
 */
// @__NO_SIDE_EFFECTS__
export const message: {
	// a refinement first, so a pipe keeps the type of the step before it, then an action, so one
	// built inside a `pipe` is typed from the step before it. An action that isn't a refinement
	// fails the first, as its `~refines` is a `boolean`, and any other schema the first two, as
	// its `~types` has no `action`, so the last takes it, unless it is an object literal written
	// in the call without a `~types`, which the first takes as a refinement
	<TInput, TOutput, TKind extends string, TDef>(
		schema: SchemaRefinement<TOutput, TInput, TKind, TDef>,
		message: string | ((issue: SchemaIssue, value: unknown) => string)
	): SchemaRefinement<TOutput, TInput, TKind, TDef>;
	<TInput, TOutput, TKind extends string, TDef>(
		schema: SchemaAction<TOutput, TInput, TKind, TDef>,
		message: string | ((issue: SchemaIssue, value: unknown) => string)
	): SchemaAction<TOutput, TInput, TKind, TDef>;
	<T extends Schema>(
		schema: T,
		message: string | ((issue: SchemaIssue, value: unknown) => string)
	): T;
} = <T extends Schema>(
	schema: T,
	message: string | ((issue: SchemaIssue, value: unknown) => string)
): T => {
	const labeled = {
		kind: schema.kind,
		def: schema.def,
		// two closures that differ only in what they pass on, chosen once here:
		// handing the object and the key to a `run` that doesn't take them
		// measured slower on valid input, and so did choosing on every call
		// and sharing the body below as one call, see `docs/declined.md`. A
		// `lazy` declares two parameters and passes on what it is given, so it
		// is named. The test is written out here and in `nullable`, `union`, and
		// `pipe`: one function for all of them measured larger in the bundle of
		// each alone.
		// What this holds is the entry wherever this is, so `entry` is passed
		// on too
		run:
			schema.run.length > 2 || schema.kind === 'lazy'
				? (value, ctx, parent, key, entry) => {
						const count = ctx.fails;
						const output = schema.run(value, ctx, parent, key, entry);
						if (ctx.issues) label_issues(ctx.issues, count, message, value);
						return output;
					}
				: (value, ctx) => {
						const count = ctx.fails;
						const output = schema.run(value, ctx);
						if (ctx.issues) label_issues(ctx.issues, count, message, value);
						return output;
					}
	} as AnySchema as T;
	// carries `schema`'s metadata over, read from the registry `meta.ts` keeps,
	// by the same key: importing that module would need an export for this
	// alone. When no copy of it has run there is no registry, and no metadata
	// to carry, so none is made here. The metadata object is shared: `meta`
	// replaces an entry with a merged copy and never mutates one
	const registry = (globalThis as unknown as Record<symbol, WeakMap<object, object> | undefined>)[
		Symbol.for('@fuzdev/fuz_schema/meta')
	];
	const meta = registry?.get(schema);
	if (meta) registry!.set(labeled, meta);
	return labeled;
};

//
// Nominal types
//

declare const FlavoredSymbol: unique symbol;
declare const BrandedSymbol: unique symbol;

// `Flavored` and `Branded` are an intersection of the value with a union: the
// marker, and the `null` and `undefined` of the value, which the marker alone
// would drop. With the union on the outside they resolve to the same types
// and print as what they resolve to, not by name. A marker holds its names as
// the keys of an object, so two of them intersect to an object with both keys,
// and a value marked twice is assignable to either mark

/**
 * The marker `Flavored` adds: an optional property, so unmarked values still fit.
 * Its names are keys, each holding itself, so a flavor of a flavor holds both
 * and a wide name like `string` matches no particular one.
 */
export interface Flavor<T extends string> {
	readonly [FlavoredSymbol]?: { readonly [K in T]: K };
}

/**
 * The marker `Branded` adds: a required property, so unmarked values don't fit.
 * Its names are keys, each holding itself, so a brand of a brand holds both
 * and a wide name like `string` matches no particular one.
 */
export interface Brand<T extends string> {
	readonly [BrandedSymbol]: { readonly [K in T]: K };
}

/**
 * Loose nominal typing. A plain value of the base type is assignable to the flavored type,
 * so producing one needs no cast or parse, but two different flavors of the same base type
 * are not assignable to each other. Good for values like ids and units,
 * where mixing them up is the bug to prevent.
 *
 * ```ts
 * type Email = Flavored<string, 'Email'>;
 * type Address = Flavored<string, 'Address'>;
 * const email: Email = 'a@b.c'; // ok
 * const address: Address = email; // error!
 * ```
 *
 * A flavor of a flavored type is assignable to the one it flavors and not the reverse:
 *
 * ```ts
 * type WorkEmail = Flavored<Email, 'WorkEmail'>;
 * const work: WorkEmail = 'a@b.c'; // ok
 * const e: Email = work; // ok
 * const w: WorkEmail = email; // error!
 * ```
 *
 * `null` and `undefined` stay unmarked: `Flavored<string | null, 'Email'>`
 * is the flavored string or `null`. `Flavored<unknown, 'Email'>` is `unknown`.
 *
 * Two flavors of a type parameter can be assignable to each other, as with
 * `T extends string`. To keep them apart, flavor the constraint and not the parameter:
 * `T & Flavored<string, 'Email'>`.
 */
export type Flavored<TValue, TName extends string> = TValue &
	(Flavor<TName> | Extract<TValue, null | undefined> | (unknown extends TValue ? unknown : never));

/**
 * Strict nominal typing. A plain value of the base type is not assignable to the branded type,
 * so getting one takes a schema or a cast.
 * Good for values that must have been validated.
 *
 * ```ts
 * type Uuid = Branded<string, 'Uuid'>;
 * const a: Uuid = 'abc'; // error!
 * const b: Uuid = 'abc' as Uuid; // ok
 * ```
 *
 * A brand of a branded type carries both, so it is assignable to the brand it refines and
 * not the reverse:
 *
 * ```ts
 * type Path = Branded<string, 'Path'>;
 * type DirPath = Branded<Path, 'DirPath'>;
 * const p: Path = 'a/' as DirPath; // ok
 * const d: DirPath = 'a' as Path; // error!
 * ```
 *
 * A union of names marks with all of them: `Branded<string, 'A' | 'B'>` is assignable
 * to `Branded<string, 'A'>` and to `Branded<string, 'B'>`.
 *
 * `null` and `undefined` stay unmarked: `Branded<string | null, 'Uuid'>`
 * is the branded string or `null`, and a plain `null` is assignable to it.
 * `Branded<unknown, 'Uuid'>` is `Brand<'Uuid'> | null | undefined`.
 */
export type Branded<TValue, TName extends string> = TValue &
	(
		| Brand<TName>
		| Extract<TValue, null | undefined>
		| (unknown extends TValue ? null | undefined : never)
	);

/**
 * The type-only `first` of a `pipe`, which a `flavor` or a `brand` of one keeps for
 * the object schemas to read. It is `unknown` for any other schema, which adds nothing
 * to an intersection.
 */
type PipeFirstTypes<T extends Schema> = T extends {
	readonly kind: 'pipe';
	readonly '~types'?: { readonly first: infer U };
}
	? { readonly first: U }
	: unknown;

/**
 * The type of `brand(schema, name)` where `schema`, of type `T`, is not an
 * action: `T` with its output branded `TName`, and its `kind` and `def`.
 */
export interface BrandSchema<T extends Schema, TName extends string> extends Schema<
	Branded<Infer<T>, TName>,
	InferInput<T>,
	T['kind'],
	T['def']
> {
	readonly '~types'?: { readonly input: InferInput<T> } & PipeFirstTypes<T>;
}

/**
 * The type of `flavor(schema, name)` where `schema`, of type `T`, is not an
 * action: `T` with its output flavored `TName`, and its `kind` and `def`.
 */
export interface FlavorSchema<T extends Schema, TName extends string> extends Schema<
	Flavored<Infer<T>, TName>,
	InferInput<T>,
	T['kind'],
	T['def']
> {
	readonly '~types'?: { readonly input: InferInput<T> } & PipeFirstTypes<T>;
}

/**
 * Flavors the output type of `schema` with `name`, see `Flavored`. The input type is
 * unchanged. It returns `schema` itself, so the flavor exists only in the types.
 *
 * A step of a `pipe` that outputs a type of its own drops the flavor of a step
 * before it, as `to_lower_case` does. So flavor the whole pipe:
 * `flavor(pipe(string, uuid, to_lower_case), 'Uuid')`.
 */
// @__NO_SIDE_EFFECTS__
export const flavor: {
	// an action first, so one built inside a `pipe` is typed from the step before it. Any other
	// schema fails the first, as its `~types` has no `action`, so the second takes it, unless it is
	// an object literal written in the call without a `~types`, which the first takes as an action.
	// A `name` of type `any` makes `TName` `any` and still passes it
	<TInput, TOutput, TKind extends string, TDef, const TName extends string>(
		schema: SchemaAction<TOutput, TInput, TKind, TDef>,
		name: TName
	): SchemaAction<Flavored<TOutput, TName>, TInput, TKind, TDef>;
	<T extends Schema, const TName extends string>(schema: T, name: TName): FlavorSchema<T, TName>;
} = <T extends AnySchema>(schema: T): T => schema;

/**
 * Brands the output type of `schema` with `name`, see `Branded`. The input type is
 * unchanged. It returns `schema` itself, so the brand exists only in the types.
 *
 * A step of a `pipe` that outputs a type of its own drops the brand of a step
 * before it, as `to_lower_case` does. So brand the whole pipe:
 * `brand(pipe(string, uuid, to_lower_case), 'Uuid')`.
 */
// @__NO_SIDE_EFFECTS__
export const brand: {
	// an action first, so one built inside a `pipe` is typed from the step before it. Any other
	// schema fails the first, as its `~types` has no `action`, so the second takes it, unless it is
	// an object literal written in the call without a `~types`, which the first takes as an action.
	// A `name` of type `any` makes `TName` `any` and still passes it
	<TInput, TOutput, TKind extends string, TDef, const TName extends string>(
		schema: SchemaAction<TOutput, TInput, TKind, TDef>,
		name: TName
	): SchemaAction<Branded<TOutput, TName>, TInput, TKind, TDef>;
	<T extends Schema, const TName extends string>(schema: T, name: TName): BrandSchema<T, TName>;
} = <T extends AnySchema>(schema: T): T => schema;

//
// Containers
//

/**
 * The type of `object(entries)`, where `T` is the type of `entries`.
 *
 * A library that exports an object schema names its type by extending this
 * with its entries, `interface UserSchema extends ObjectSchema<typeof UserEntries> {}`,
 * so the declaration of a schema that holds it refers to it by that name. The types
 * of the other object schemas are extended the same way.
 */
export interface ObjectSchema<T extends SchemaEntries> extends Schema<
	SchemaObjectOutput<T>,
	SchemaObjectInput<T>,
	'object',
	T
> {}

/**
 * Matches an object with `entries`, failing on unknown keys. An unknown key is an
 * enumerable string key that `entries` doesn't name, the input's own or inherited.
 * Symbol keys and non-enumerable keys don't count as unknown.
 *
 * A key the input neither has nor inherits reads as `undefined`, so it fails unless
 * its entry accepts that. `unknown`, `literal(undefined)`, and a `literals` with
 * `undefined` among its values accept `undefined` and still need their key,
 * failing as a `missing_key` without it. This holds for the entries of the
 * other object schemas too.
 *
 * The output is the input itself when no entry changed. Otherwise it is a copy, a
 * plain object with the schema's keys in the order of `entries`.
 *
 * An array is not an object to this or to any other object schema.
 */
// @__NO_SIDE_EFFECTS__
export const object = <T extends SchemaEntries>(entries: T): ObjectSchema<T> => {
	const keys = Object.keys(entries);
	const schemas = Object.values(entries);
	return {
		kind: 'object',
		def: entries,
		run: (value, ctx): any => {
			if (not_object(value)) return fail(ctx, 'object', value);
			const output = run_entries(keys, schemas, value, ctx);
			// a failed probe has nothing more to find
			if (output) {
				let i = 0;
				for (const key in value) {
					// a key in the schema's order is known without a lookup
					if (key === keys[i]) i++;
					else if (!Object.hasOwn(entries, key)) {
						fail_at(ctx, 'unknown_key', value, 'no unknown keys', key);
						if (ctx.probe) break;
					}
				}
			}
			return output;
		}
	};
};

/** The type of `loose_object(entries)`, where `T` is the type of `entries`. */
export interface LooseObjectSchema<T extends SchemaEntries> extends Schema<
	SchemaEntriesOutput<T> & Record<string, unknown>,
	SchemaEntriesInput<T> & Record<string, unknown>,
	'loose_object',
	T
> {}

/**
 * Matches an object with `entries`, keeping unknown keys as they are.
 *
 * The output is the input itself when no entry changed. The unknown keys are then never
 * looked at, which makes this the cheapest object schema on such an input. Otherwise the
 * output is a copy: the schema's keys in the order of `entries`, then the input's other
 * own enumerable string keys in the input's order, but for a `__proto__` key.
 */
// @__NO_SIDE_EFFECTS__
export const loose_object = <T extends SchemaEntries>(entries: T): LooseObjectSchema<T> => {
	const keys = Object.keys(entries);
	const schemas = Object.values(entries);
	return {
		kind: 'loose_object',
		def: entries,
		// its own loop, so keeping unknown keys costs the other object schemas nothing
		run: (value, ctx): any => {
			if (not_object(value)) return fail(ctx, 'loose_object', value, 'object');
			let output: Record<string, unknown> | undefined;
			for (let i = 0; i < keys.length; i++) {
				const key = keys[i]!;
				const input = value[key];
				const count = ctx.fails;
				// the object, the key, and `1` too, as in `run_entries`
				const v = schemas[i]!.run(input, ctx, value, key, 1);
				if (ctx.fails > count) {
					if (ctx.probe) return undefined;
					prefix_path(ctx.issues!, count, key);
				} else if (output) {
					// a key the input doesn't have stays out of the output
					if (v !== undefined || key in value) output[key] = v;
				} else if (!Object.is(v, input)) {
					output = {};
					// this schema's keys first, in its order, as `run_entries` copies them
					for (let j = 0; j < i; j++) {
						const k = keys[j]!;
						const u = value[k];
						if (u !== undefined || k in value) output[k] = u;
					}
					output[key] = v;
				}
			}
			// only a copy looks at the unknown keys, which follow the schema's
			if (output) {
				let i = 0;
				for (const key in value) {
					// a key in the schema's order is known without a lookup
					if (key === keys[i]) i++;
					else if (
						Object.hasOwn(value, key) &&
						!Object.hasOwn(entries, key) &&
						// assigning a `__proto__` key would set the prototype, so it's dropped
						key !== '__proto__'
					) {
						output[key] = value[key];
					}
				}
			}
			return output ?? value;
		}
	};
};

/**
 * The `def` of `object_with_rest`. An interface, since a type alias would be assignable
 * to `SchemaEntries` when `entries` is `any`, see `SchemaWrapperDef`.
 */
export interface SchemaObjectWithRestDef<T extends SchemaEntries, R extends Schema> {
	readonly entries: T;
	readonly rest: R;
}

/**
 * The type of `object_with_rest(entries, rest)`, where `T` is the type of
 * `entries` and `R` of `rest`.
 */
export interface ObjectWithRestSchema<T extends SchemaEntries, R extends Schema> extends Schema<
	SchemaEntriesOutput<T> & Record<string, Infer<R>>,
	SchemaEntriesInput<T> & Record<string, InferInput<R>>,
	'object_with_rest',
	SchemaObjectWithRestDef<T, R>
> {}

/**
 * Matches an object with `entries`, and the value of every other own enumerable string
 * key with `rest`: `object_with_rest({_: array(string)}, number)`
 * matches `{_: [], a: 1}` and refuses `{_: [], a: 'x'}`, at the key `a`.
 *
 * - The entries run first, then `rest` on each other key in the input's order.
 *   `parse` runs `rest` even when an entry failed, and reports the issues in that order.
 * - An inherited key that `entries` doesn't name is not validated. A copy leaves it
 *   out, but it can still be read through an input that comes back as the output.
 * - An own `__proto__` key that `entries` doesn't name is not validated, and is left out
 *   of the output, since assigning it would set the prototype.
 * - The output is the input itself when nothing changed and there was no `__proto__`
 *   key to leave out. Otherwise it is a copy: the schema's keys in the order of
 *   `entries`, then the other keys in the input's order.
 */
// @__NO_SIDE_EFFECTS__
export const object_with_rest = <T extends SchemaEntries, R extends Schema>(
	entries: T,
	rest: R
): ObjectWithRestSchema<T, R> => {
	const keys = Object.keys(entries);
	const schemas = Object.values(entries);
	return {
		kind: 'object_with_rest',
		def: { entries, rest },
		// its own loop over the other keys, so validating them costs the other
		// object schemas nothing
		run: (value, ctx): any => {
			if (not_object(value)) return fail(ctx, 'object_with_rest', value, 'object');
			// a failed entry outside probe mode still gives an output, so the
			// other keys are validated after it
			let output = run_entries(keys, schemas, value, ctx);
			if (!output) return;
			let i = 0;
			for (const key in value) {
				// a key in the schema's order is known without a lookup
				if (key === keys[i]) i++;
				else if (Object.hasOwn(value, key) && !Object.hasOwn(entries, key)) {
					const input = value[key];
					// assigning a `__proto__` key would set the prototype, so it's dropped unread
					const keep = key !== '__proto__';
					const count = ctx.fails;
					const v = keep ? rest.run(input, ctx) : input;
					if (ctx.fails > count) {
						if (ctx.probe) return;
						prefix_path(ctx.issues!, count, key);
					} else if (output !== value) {
						if (keep) output[key] = v;
					} else if (!keep || !Object.is(v, input)) {
						// the schema's keys, as `run_entries` copies them, then the other
						// own keys before this one, none of them `__proto__`, which
						// would have begun the copy
						output = {};
						for (let j = 0; j < keys.length; j++) {
							const k = keys[j]!;
							const u = value[k];
							if (u !== undefined || k in value) output[k] = u;
						}
						for (const k in value) {
							if (k === key) break;
							if (Object.hasOwn(value, k) && !Object.hasOwn(entries, k)) output[k] = value[k];
						}
						if (keep) output[key] = v;
					}
				}
			}
			return output;
		}
	};
};

/** The type of `strip_object(entries)`, where `T` is the type of `entries`. */
export interface StripObjectSchema<T extends SchemaEntries> extends Schema<
	SchemaObjectOutput<T>,
	SchemaStripObjectInput<T>,
	'strip_object',
	T
> {}

/**
 * Matches an object with `entries`, dropping unknown keys from the output. The
 * unknown keys are the ones `object` fails on. The output is the input itself when no entry changed
 * and there was nothing to drop. Otherwise it is a copy with only the schema's keys.
 *
 * Symbol keys and non-enumerable keys are not among them, so they stay on an input that
 * comes back as the output.
 */
// @__NO_SIDE_EFFECTS__
export const strip_object = <T extends SchemaEntries>(entries: T): StripObjectSchema<T> => {
	const keys = Object.keys(entries);
	const schemas = Object.values(entries);
	return {
		kind: 'strip_object',
		def: entries,
		run: (value, ctx): any => {
			if (not_object(value)) return fail(ctx, 'strip_object', value, 'object');
			const count = ctx.fails;
			const output = run_entries(keys, schemas, value, ctx);
			// a copy has only this schema's keys already, and a failure's output is unused
			if (output !== value || ctx.fails > count) return output;
			let i = 0;
			for (const key in value) {
				// a key in the schema's order is known without a lookup
				if (key === keys[i]) i++;
				else if (!Object.hasOwn(entries, key)) {
					const copy: Record<string, unknown> = {};
					for (let j = 0; j < keys.length; j++) {
						const k = keys[j]!;
						const u = value[k];
						if (u !== undefined || k in value) copy[k] = u;
					}
					return copy;
				}
			}
			return value;
		}
	};
};

/** The type of `record(schema)`, where `T` is the type of `schema`. */
export interface RecordSchema<T extends Schema> extends Schema<
	Record<string, Infer<T>>,
	Record<string, InferInput<T>>,
	'record',
	T
> {}

/**
 * Matches an object where the value of every own enumerable string key matches `schema`.
 * An array is refused, and any other object is taken, such as a `Map` or a `Date`. A key that is
 * not one of those, such as an inherited key or a symbol, isn't looked at: it stays on an input that comes back as the output, and a copy leaves it out.
 *
 * The output is the input itself when no value changed and there is no own `__proto__` key.
 * That key's value is validated as any other's, and the key is then left out of the output,
 * since assigning it would set the prototype.
 */
// @__NO_SIDE_EFFECTS__
export const record = <T extends Schema>(schema: T): RecordSchema<T> => ({
	kind: 'record',
	def: schema,
	run: (value, ctx): any => {
		if (not_object(value)) return fail(ctx, 'record', value, 'object');
		let output: Record<string, unknown> | undefined;
		for (const key in value) {
			if (!Object.hasOwn(value, key)) continue;
			const input = value[key];
			const count = ctx.fails;
			const v = schema.run(input, ctx);
			// assigning a `__proto__` key would set the prototype, so it's dropped
			const keep = key !== '__proto__';
			if (ctx.fails > count) {
				if (ctx.probe) break;
				prefix_path(ctx.issues!, count, key);
			} else if (output) {
				if (keep) output[key] = v;
			} else if (!Object.is(v, input) || !keep) {
				output = {};
				for (const k in value) {
					if (k === key) break;
					// a `__proto__` key before this one failed, or it would have begun the copy
					if (Object.hasOwn(value, k) && k !== '__proto__') output[k] = value[k];
				}
				if (keep) output[key] = v;
			}
		}
		return output ?? value;
	}
});

/**
 * The `def` of `keyed_record`. An interface, as `SchemaWrapperDef` is,
 * so it is not mistaken for the entries of an object schema.
 */
export interface SchemaKeyedRecordDef<K extends Schema, V extends Schema> {
	readonly key: K;
	readonly value: V;
}

/** Whether two types are the same type, not only assignable both ways. */
type SchemaSame<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** The marker of the names `N`: a `Brand` where `TBrand` is `true`, and otherwise a `Flavor`. */
type SchemaMark<TBrand extends boolean, N extends string> = TBrand extends true
	? Brand<N>
	: Flavor<N>;

/**
 * `M` with one round of its marks taken off, brands or flavors as `TBrand` says. `N` is the
 * names of those marks. The result is a union with one member for each name: `M` without the
 * mark of that name, or `M` as it is where that mark holds other names too. A mark of several
 * names comes off whole where it is the only brand, or the only flavor.
 */
type SchemaMarkOff<M, N extends string, TBrand extends boolean> = (N extends unknown
	? M extends infer L & SchemaMark<TBrand, N>
		? L
		: M
	: never) extends infer R
	? SchemaSame<R, M> extends true
		? M extends infer L & SchemaMark<TBrand, N>
			? L
			: M
		: R
	: M;
type SchemaUnmarkOnce<M> =
	M extends Brand<infer N>
		? SchemaMarkOff<M, N, true>
		: M extends Flavor<infer N>
			? [N] extends [never]
				? M
				: SchemaMarkOff<M, N, false>
			: M;

/**
 * `M`, a string, with its brands and flavors taken off, in at most four rounds. A string with
 * more nested marks than that keeps some, and so does one with a mark of several names beside
 * another mark of its sort.
 */
type SchemaUnmarked<M, D extends Array<1> = []> = D['length'] extends 4
	? M
	: M extends unknown
		? SchemaUnmarkOnce<M> extends infer L
			? SchemaSame<L, M> extends true
				? M
				: SchemaUnmarked<L, [...D, 1]>
			: M
		: never;

/**
 * Each member of `K` that is a literal with a mark as the literal alone, as a property name
 * can't carry a mark, and every other member as it is.
 */
type SchemaKeyedRecordKeys<K> = K extends unknown
	? SchemaUnmarked<K> extends infer L extends string
		? Partial<Record<L, unknown>> extends Record<L, unknown>
			? K
			: L
		: K
	: never;

/**
 * An object of the keys `K` and the values `V`. Where `K` holds a literal every key is
 * optional, as `keyed_record` needs no key. Otherwise it is `Record<K, V>`.
 *
 * A literal key loses a brand or a flavor, as a property name can't carry one:
 * `keyed_record(brand(literals(['a', 'b']), 'L'), number)` outputs `{a?: number; b?: number}`,
 * where `keyed_record(Uuid, number)` outputs `Record<Uuid, number>`. A literal intersected
 * with any other type gives no key.
 */
export type SchemaKeyedRecord<K extends string, V> =
	// a record of the keys whose every key is optional needs none of them only
	// where no key is a literal. A literal with a mark is no key of a record,
	// and stays beside the literal alone, so `K` keys it where it is generic
	Partial<Record<K | SchemaKeyedRecordKeys<K>, unknown>> extends Record<
		K | SchemaKeyedRecordKeys<K>,
		unknown
	>
		? Record<K | SchemaKeyedRecordKeys<K>, V>
		: Partial<Record<K | SchemaKeyedRecordKeys<K>, V>>;

/**
 * The type of `keyed_record(key, value)`, where `K` is the type of `key` and
 * `V` of `value`.
 */
export interface KeyedRecordSchema<
	K extends Schema<string, string>,
	V extends Schema
> extends Schema<
	SchemaKeyedRecord<Infer<K>, Infer<V>>,
	SchemaKeyedRecord<InferInput<K>, InferInput<V>>,
	'keyed_record',
	SchemaKeyedRecordDef<K, V>
> {}

/**
 * Matches an object where every own enumerable string key matches `key` and its value matches
 * `value`: `keyed_record(pipe(string, regex(/^[a-z]+$/)), number)` matches `{a: 1}` and refuses
 * `{A: 1}`. What `record` says of arrays and of other keys holds here too.
 *
 * - No key is needed. Where `key` is a `literal` or a `literals`, `{}` still matches, and the
 *   output's keys are typed as optional.
 * - The output's key is what `key` gives, so `pipe(string, to_lower_case)` makes `{a: 1}` of
 *   `{A: 1}`. When two keys give the same one, the last one's value is kept.
 * - When `key` gives `__proto__`, the key and its value are left out, since assigning it would
 *   set the prototype.
 * - A key that `key` refuses is an `invalid_key` issue, and `value` isn't run on its value.
 * - The output is the input itself when every key gives itself, no value changed, and no key
 *   was left out.
 */
// @__NO_SIDE_EFFECTS__
export const keyed_record = <K extends Schema<string, string>, V extends Schema>(
	key: K,
	value: V
): KeyedRecordSchema<K, V> => ({
	kind: 'keyed_record',
	def: { key, value },
	// a loop of its own, so checking keys costs `record` nothing
	run: (input, ctx): any => {
		if (not_object(input)) return fail(ctx, 'keyed_record', input, 'object');
		let output: Record<string, unknown> | undefined;
		for (const k in input) {
			if (!Object.hasOwn(input, k)) continue;
			const count = ctx.fails;
			const name = key.run(k, ctx);
			const bad = ctx.fails > count;
			// the value of a key that failed is not read here, nor run
			const v_in = bad || input[k];
			const v = bad ? v_in : value.run(v_in, ctx);
			// assigning a `__proto__` key would set the prototype, so it's dropped
			const keep = name !== '__proto__';
			if (ctx.fails > count) {
				if (ctx.probe) break;
				// the key's own issue is about the key. Past the cap none was built
				if (bad && ctx.issues![count]) ctx.issues![count].kind = 'invalid_key';
				prefix_path(ctx.issues!, count, k);
			} else if (output) {
				if (keep) output[name] = v;
			} else if (name !== k || !Object.is(v, v_in) || !keep) {
				output = {};
				for (const j in input) {
					if (j === k) break;
					// every key before this one gave itself, and a `__proto__` key
					// before it failed, or it would have begun the copy
					if (Object.hasOwn(input, j) && j !== '__proto__') output[j] = input[j];
				}
				if (keep) output[name] = v;
			}
		}
		return output ?? input;
	}
});

/** The type of `array(schema)`, where `T` is the type of `schema`. */
export interface ArraySchema<T extends Schema> extends Schema<
	Array<Infer<T>>,
	Array<InferInput<T>>,
	'array',
	T
> {}

/**
 * Matches an array whose items all match `schema`.
 * The output is the input itself when no item changed.
 */
// @__NO_SIDE_EFFECTS__
export const array = <T extends Schema>(schema: T): ArraySchema<T> => ({
	kind: 'array',
	def: schema,
	run: (value, ctx): any => {
		if (!Array.isArray(value)) return fail(ctx, 'array', value);
		let output: Array<unknown> | undefined;
		// the length is read once, so every item of a copy is one that was run
		const { length } = value;
		for (let i = 0; i < length; i++) {
			const input = value[i];
			const count = ctx.fails;
			const v = schema.run(input, ctx);
			if (ctx.fails > count) {
				if (ctx.probe) break;
				prefix_path(ctx.issues!, count, i);
			} else if (output) output[i] = v;
			else if (!Object.is(v, input)) {
				// one allocation of the whole length, where a prefix would be regrown,
				// with both bounds given: the no-argument form would copy items past
				// the length read, which no schema ran, and measured slower on the
				// valid path
				output = value.slice(0, length);
				output[i] = v;
			}
		}
		return output ?? value;
	}
});

/**
 * The type of `union(options)` and of `memo_union(options)`, where `T` is the
 * type of `options`.
 */
export interface UnionSchema<T extends ReadonlyArray<Schema>> extends Schema<
	Infer<T[number]>,
	InferInput<T[number]>,
	'union',
	T
> {}

/**
 * Matches the first of `options` that accepts the value. When none does, it reports one issue
 * of its own and none of the options'. Its `expected` names what the options take, such as
 * `number | "a" | object`, where any object schema or record is `object`.
 *
 * As an object entry, a missing key matches where an option lets the key be missing, as an
 * `optional` does and an `unknown` doesn't. When none does, the issue is the union's and not a
 * `missing_key`.
 *
 * An option that fills a missing key in, as a `with_default` does, gives way to an option
 * before it that accepts `undefined`, even one that needs its key. So
 * `union([unknown, with_default(string, 'd')])` leaves the key out. To fill the key in, put the
 * default first, or around the union. Options before it can be run again to find this out, so
 * a `transform` in one can run more than once in a parse, and a `with_default_fn` can call its
 * `make` for a value that isn't used.
 *
 * A recursive union can take time exponential in the input's depth. It does where the options
 * walk a node's children before an entry tells them apart, since each option walks them again
 * at every level. On untrusted input, use `tagged_union`, put the `literal` entries that tell
 * the options apart first in each, or use `memo_union`.
 */
// @__NO_SIDE_EFFECTS__
export const union = <const T extends ReadonlyArray<Schema>>(options: T): UnionSchema<T> => {
	// built on first failure and kept, as in `literal`: a union that misses
	// inside another that matches describes itself once. Each part is named
	// once, where it first appears
	let expected: string | undefined;
	return {
		kind: 'union',
		def: options,
		// two closures chosen once here, as in `message`. Options are only
		// probed, so a failed one costs no allocation
		run: options.some((o) => o.run.length > 2 || o.kind === 'lazy')
			? (value, ctx, parent, key) => {
					const { probe } = ctx;
					const count = ctx.fails;
					ctx.probe = true;
					for (let i = 0; i < options.length; i++) {
						const output = options[i]!.run(value, ctx, parent, key);
						if (ctx.fails === count) {
							// an option that fills a missing key in makes it optional, and the
							// key is then the `undefined` it reads as to every option. Of the
							// options before this one, only one that takes the object and the
							// key can have failed for the key, so each such is tried again
							// without them, and the first that matches is the union's. A key
							// that isn't in the object is missing, and its value `undefined`
							if (output !== undefined && parent && !((key as string) in parent)) {
								for (let j = 0; j < i; j++) {
									if (options[j]!.run.length > 2 || options[j]!.kind === 'lazy') {
										const v = options[j]!.run(value, ctx);
										if (ctx.fails === count) {
											ctx.probe = probe;
											return v;
										}
									}
									ctx.fails = count;
								}
							}
							ctx.probe = probe;
							return output;
						}
						ctx.fails = count;
					}
					ctx.probe = probe;
					return fail(
						ctx,
						'union',
						value,
						(expected ??= [...new Set(options.flatMap(describe_option))].join(' | '))
					);
				}
			: (value, ctx) => {
					const { probe } = ctx;
					const count = ctx.fails;
					ctx.probe = true;
					for (let i = 0; i < options.length; i++) {
						const output = options[i]!.run(value, ctx);
						if (ctx.fails === count) {
							ctx.probe = probe;
							return output;
						}
						ctx.fails = count;
					}
					ctx.probe = probe;
					return fail(
						ctx,
						'union',
						value,
						(expected ??= [...new Set(options.flatMap(describe_option))].join(' | '))
					);
				}
	};
};

/**
 * A `union` for recursive schemas, which keeps what it gave for each object or array during a
 * parse, and gives it back when it is tried on the same one again. A `union` whose options walk
 * a node's children before an entry tells them apart can take exponential time, see `union`.
 * This one walks them once.
 *
 * Use it where two options could take the same object or array and reach a `lazy` before a
 * `literal` entry tells them apart, as in
 * `lazy(() => memo_union([object({args: array(Node), op: literal('a')}), ...]))`. A
 * `tagged_union`, or `literal` entries put first, is cheaper where the options allow it.
 *
 * Avoid two things that leave the time exponential:
 *
 * - An option reads into another recursive union that is a plain `union`. Make each one a
 *   `memo_union`.
 * - A step before the union returns a new object, as a `transform` that copies does. What is
 *   kept is found by the object's identity, so put such a step inside an option, and have
 *   it keep the children as they are.
 *
 * Its verdicts and issues are those of a `union` as long as the answer for an object depends on
 * that object alone. A getter, a `Proxy`, or a `check` with state can break that, and `is` and
 * `parse` can then differ. Where a kept answer is given back:
 *
 * - A `transform`, a `check`, or a `with_default_fn`'s `make` under the union isn't run again.
 * - An input that holds one object in two places gets one output object in both.
 *
 * Its `kind` and `def` are those of a `union`, and `is_memo_union` tells it apart.
 */
// @__NO_SIDE_EFFECTS__
export const memo_union = <const T extends ReadonlyArray<Schema>>(options: T): UnionSchema<T> => {
	const { run } = union(options);
	// a memo for each parse, by its context, so none outlives it. The map of
	// memos is the mark of a failure, which no output can be
	const memos = new WeakMap<SchemaContext, WeakMap<object, unknown>>();
	const memo_run = (
		value: unknown,
		ctx: SchemaContext,
		parent?: Record<PropertyKey, unknown>,
		key?: PropertyKey
	): any => {
		// an object's verdict doesn't depend on the object and the key it was
		// read from: they matter only to a missing key, which is `undefined`
		if (!ctx.probe || value === null || typeof value !== 'object') {
			return run(value, ctx, parent, key);
		}
		let memo = memos.get(ctx);
		if (!memo) memos.set(ctx, (memo = new WeakMap()));
		let output = memo.get(value);
		if (output === memos) {
			// what `fail` does in probe mode
			ctx.fails++;
			return value;
		}
		// an output of `undefined` is kept too
		if (output === undefined && !memo.has(value)) {
			const count = ctx.fails;
			output = run(value, ctx, parent, key);
			memo.set(value, ctx.fails > count ? memos : output);
		}
		return output;
	};
	// what tells a reader it is a `memo_union`, see `is_memo_union`: its
	// options, in a registry beside the schemas, so the schema stays its three fields.
	// Every copy of this module in the JS realm shares the registry, so its shape is a
	// contract between versions, and one that changes it takes a new key
	(
		(globalThis as unknown as Record<symbol, WeakSet<object> | undefined>)[
			Symbol.for('@fuzdev/fuz_schema/memo_union')
		] ??= new WeakSet()
	).add(options);
	return {
		kind: 'union',
		def: options,
		// two closures as the union has, so what holds this one passes the
		// object and the key on exactly where it would to the union
		run: run.length > 2 ? memo_run : (value, ctx) => memo_run(value, ctx)
	};
};

/**
 * Whether `schema` was made by `memo_union`, whose `kind` is `'union'` too. It is for a reader
 * that runs a schema by code of its own, as `compile.ts` does. Such a reader has to keep what a
 * `memo_union` keeps, or its time can be exponential.
 *
 * The mark is on the options array, which is the schema's `def`. So a `flavor`, a `brand`, a
 * `meta`, or a `message` of a `memo_union` is one too. So is a `union` made from the same array:
 * give it its own, as `union([...options])`, to keep the two apart.
 *
 * It also tells a `memo_union` made through another copy of this module.
 */
export const is_memo_union = (schema: AnySchema): boolean =>
	!!(globalThis as unknown as Record<symbol, WeakSet<object> | undefined>)[
		Symbol.for('@fuzdev/fuz_schema/memo_union')
	]?.has(schema.def);

/**
 * The type of `tagged_union(key, options)`, where `TKey` is the type of `key` and
 * `T` of `options`. A `tagged_union` over exported object schemas whose types have
 * names, as `ObjectSchema` gives them, needs no annotation of its own: its
 * declaration names its options.
 */
export interface TaggedUnionSchema<
	TKey extends string,
	T extends ReadonlyArray<Schema<any, any, string, SchemaEntries>>
> extends Schema<
	Infer<T[number]>,
	InferInput<T[number]>,
	'tagged_union',
	{ readonly key: TKey; readonly options: T }
> {}

/**
 * Matches the object schema in `options` whose `key` literal equals the value's,
 * a discriminated union with constant-time dispatch.
 *
 * An input without the key reads as `undefined` there, so it selects an option
 * whose literal is `undefined`, and that option's entry then fails it as a
 * `missing_key`. A value no option has is one issue at `key`.
 *
 * Of two options with the same literal, the later is the one selected.
 *
 * @param key - the discriminator, which must be a `literal` entry in every option. One that is a `literals` or an `optional` compiles, and its option never matches
 */
// @__NO_SIDE_EFFECTS__
export const tagged_union = <
	TKey extends string,
	const T extends ReadonlyArray<Schema<any, any, string, SchemaEntries>>
>(
	key: TKey,
	options: T
): TaggedUnionSchema<TKey, T> => {
	const by_value: Map<unknown, AnySchema> = new Map();
	for (const option of options) by_value.set(option.def[key]!.def, option);
	let expected: string | undefined;
	return {
		kind: 'tagged_union',
		def: { key, options },
		run: (value, ctx) => {
			if (not_object(value)) return fail(ctx, 'tagged_union', value, 'object');
			const option = by_value.get(value[key]);
			if (option) return option.run(value, ctx);
			fail_at(ctx, 'tagged_union', value, (expected ??= format_literals(by_value.keys())), key);
			return value;
		}
	};
};

//
// Pipe
//

/**
 * The `def` of a `pipe`: its schema, then its steps. An interface, so a
 * declaration that holds one names it and doesn't write out `SchemaNode`, the
 * union of every kind.
 */
export interface SchemaPipeDef extends ReadonlyArray<SchemaNode> {}

/**
 * The type of a `pipe` that starts with `T` and outputs `TOutput`. Its type-only `first` is what
 * a value reaches first: `T`, or the `first` of `T` where `T` is itself a pipe. The object
 * schemas read it to tell whether a missing key can match.
 */
export type PipeSchema<TOutput, T extends Schema> = Schema<
	TOutput,
	InferInput<T>,
	'pipe',
	SchemaPipeDef
> & { readonly '~types'?: { readonly input: InferInput<T>; readonly first: PipeHead<T> } };

/**
 * What a value reaches first in a pipe that starts with `T`: the `first` of a pipe, which is
 * never a pipe, and `T` itself otherwise.
 */
type PipeHead<T> = T extends {
	readonly kind: 'pipe';
	readonly '~types'?: { readonly first: infer U };
}
	? U
	: T;

/**
 * What a `pipe` takes as a step given a `TInput`. `TRefines` is `true` for a `SchemaRefinement`.
 *
 * An action, whose `~types` says `action`, is checked by its `~accepts` alone, as a parameter
 * is, so one that takes more than it is given is taken.
 *
 * Any other schema is checked by its input, as a property is, so its input must be assignable
 * to `TInput`. A wider one is refused though it would match. A narrower one is taken, such as
 * that of a `union` or a `lazy` that holds an action, or of a `pipe` that starts with one.
 */
interface PipeStep<TInput, TOutput, TRefines> {
	readonly kind: string;
	readonly def: unknown;
	readonly run: Schema<TOutput>['run'];
	readonly '~types'?:
		{ readonly input: TInput } | { readonly input: unknown; readonly action: true };
	readonly '~accepts'?: (input: TInput) => void;
	readonly '~refines'?: TRefines;
}

/**
 * What a step given `TInput` outputs: `TInput` itself for a refinement, and otherwise `TOutput`.
 *
 * Only the pipe's own output is worked out this way. Each step is given the declared output of
 * the step before it, so in `pipe(literals([1, 2]), integer, check(...))` the `check` is given a
 * `number`, and the pipe outputs `1 | 2`.
 */
type PipeStepOutput<TInput, TOutput, TRefines> = [TRefines] extends [true] ? TInput : TOutput;

/** The overloads of `pipe`, for a schema and one to four steps. */
export interface SchemaPipeFactory {
	<T extends Schema, O1, R1>(
		schema: T,
		a1: PipeStep<Infer<T>, O1, R1>
	): PipeSchema<Uninferred<PipeStepOutput<Infer<T>, O1, R1>>, T>;
	<T extends Schema, O1, R1, O2, R2>(
		schema: T,
		a1: PipeStep<Infer<T>, O1, R1>,
		a2: PipeStep<O1, O2, R2>
	): PipeSchema<Uninferred<PipeStepOutput<PipeStepOutput<Infer<T>, O1, R1>, O2, R2>>, T>;
	<T extends Schema, O1, R1, O2, R2, O3, R3>(
		schema: T,
		a1: PipeStep<Infer<T>, O1, R1>,
		a2: PipeStep<O1, O2, R2>,
		a3: PipeStep<O2, O3, R3>
	): PipeSchema<
		Uninferred<PipeStepOutput<PipeStepOutput<PipeStepOutput<Infer<T>, O1, R1>, O2, R2>, O3, R3>>,
		T
	>;
	<T extends Schema, O1, R1, O2, R2, O3, R3, O4, R4>(
		schema: T,
		a1: PipeStep<Infer<T>, O1, R1>,
		a2: PipeStep<O1, O2, R2>,
		a3: PipeStep<O2, O3, R3>,
		a4: PipeStep<O3, O4, R4>
	): PipeSchema<
		Uninferred<
			PipeStepOutput<
				PipeStepOutput<PipeStepOutput<PipeStepOutput<Infer<T>, O1, R1>, O2, R2>, O3, R3>,
				O4,
				R4
			>
		>,
		T
	>;
}

/**
 * Runs `schema`, then each step on the output of the one before, stopping at the first failure.
 * It takes one to four steps, each an action or another schema. A longer one starts with a
 * pipe, `pipe(pipe(schema, a, b, c, d), e)`, which runs as one.
 *
 * As an object entry, a pipe that starts with an `optional` runs no step when the key is
 * missing, and the key stays out of the output. So
 * `object({a: pipe(optional(string), check(...))})` accepts `{}` whatever the check says, and a
 * `transform` there can't fill the key in: use `with_default` for that. When the key is there
 * every step runs, on `undefined` too.
 *
 * That is for a pipe that is the entry itself, or is under a `message` that is. Inside a
 * `nullable`, a `lazy`, or a `union` its steps run on the `undefined` a missing key reads as.
 * So do the steps of a pipe that starts with one of those around an `optional`.
 *
 * A pipe that starts with an `unknown` fails a missing key, as `unknown` does.
 */
// @__NO_SIDE_EFFECTS__
export const pipe: SchemaPipeFactory = (
	...schemas: Array<AnySchema>
): PipeSchema<any, AnySchema> => {
	// what a value reaches first, through every pipe this one starts with.
	// The kind is read, as `message`, `flavor`, `brand`, and `meta` keep it
	let first = schemas[0]!;
	while (first.kind === 'pipe') first = first.def[0];
	// the steps in order, handed no object or key. The first is called apart
	// from the rest, as the closure that passes them on calls it: one loop from
	// the first measured slower in a program of one pipe, whether or not it
	// starts with an `optional`
	const run = (value: any, ctx: SchemaContext): any => {
		const count = ctx.fails;
		let output = schemas[0]!.run(value, ctx);
		for (let i = 1; i < schemas.length && ctx.fails === count; i++) {
			output = schemas[i]!.run(output, ctx);
		}
		return output;
	};
	return {
		kind: 'pipe',
		// the overloads take any schema, and `def` is typed as the contract has it
		def: schemas as Array<SchemaNode>,
		// three closures chosen once here, as in `message`: one for a pipe that
		// starts with an `optional`, one that passes the object and the key on to
		// its first schema, and `run`, the closure of two. The one for an
		// `optional`: as the entry itself, a key that isn't in the object is
		// missing, so it gives `undefined`, which keeps the key out, and nothing
		// runs. Not the value it was handed, which is `undefined` for every object
		// but a `Proxy` that says the key is missing and gives a value for it, and
		// which would reach the output unchecked. With the key it runs the steps
		// in a loop of its own, its first schema handed neither the object nor
		// the key: a call to `run` there measured slower in a process of many
		// schemas, and level in one that timed the pipe apart
		run:
			first.kind === 'optional'
				? (value, ctx, parent, key, entry) => {
						if (entry && !((key as string) in parent!)) return;
						const count = ctx.fails;
						let output = schemas[0]!.run(value, ctx);
						for (let i = 1; i < schemas.length && ctx.fails === count; i++) {
							output = schemas[i]!.run(output, ctx);
						}
						return output;
					}
				: schemas[0]!.run.length > 2 || schemas[0]!.kind === 'lazy'
					? (value, ctx, parent, key) => {
							const count = ctx.fails;
							let output = schemas[0]!.run(value, ctx, parent, key);
							for (let i = 1; i < schemas.length && ctx.fails === count; i++) {
								output = schemas[i]!.run(output, ctx);
							}
							return output;
						}
					: run
	};
};

//
// Actions
//

/**
 * Resolves to `T`, in a form TypeScript infers nothing through. The outputs of a `pipe` and of
 * the refinements with a type parameter are written in it, so that a step is typed by the step
 * before it and not by what the code around the `pipe` expects. Without it an unannotated
 * `check` in a `message` at the end of a `pipe` can be given `unknown` or `any`.
 *
 * The `extends T` bound keeps the result assignable to `T` while `T` is generic, so a function
 * that pipes its own generic action or schema can return the pipe as its declared type.
 *
 * Exported so a declaration emitted for such a function can name it: inlined, the bound would
 * refer to a type parameter the emitted file doesn't declare.
 */
export type Uninferred<T> = [T] extends [infer U extends T] ? U : never;

/** Fails a value whose `length` is less than `min`, in UTF-16 code units for a string. */
// @__NO_SIDE_EFFECTS__
export const min_length = <T extends { length: number }>(
	min: number
): SchemaRefinement<Uninferred<T>, T, 'min_length', number> => {
	let expected: string | undefined;
	return {
		kind: 'min_length',
		def: min,
		run: (value, ctx) =>
			value.length >= min
				? value
				: fail(ctx, 'min_length', value, (expected ??= `length >= ${min}`))
	};
};

/** Fails a value whose `length` is more than `max`, in UTF-16 code units for a string. */
// @__NO_SIDE_EFFECTS__
export const max_length = <T extends { length: number }>(
	max: number
): SchemaRefinement<Uninferred<T>, T, 'max_length', number> => {
	let expected: string | undefined;
	return {
		kind: 'max_length',
		def: max,
		run: (value, ctx) =>
			value.length <= max
				? value
				: fail(ctx, 'max_length', value, (expected ??= `length <= ${max}`))
	};
};

/** Fails a number or a bigint that is not `>= min`, so `NaN` fails. */
// @__NO_SIDE_EFFECTS__
export const min_value = <T extends number | bigint>(
	// the bound isn't typed `T`, here and in `max_value`: TypeScript would infer its literal type
	// as the value's
	min: T extends bigint ? bigint : number
): SchemaRefinement<Uninferred<T>, T, 'min_value', number | bigint> => {
	let expected: string | undefined;
	return {
		kind: 'min_value',
		def: min,
		run: (value, ctx) =>
			value >= min ? value : fail(ctx, 'min_value', value, (expected ??= `>= ${min}`))
	};
};

/** Fails a number or a bigint that is not `<= max`, so `NaN` fails. */
// @__NO_SIDE_EFFECTS__
export const max_value = <T extends number | bigint>(
	max: T extends bigint ? bigint : number
): SchemaRefinement<Uninferred<T>, T, 'max_value', number | bigint> => {
	let expected: string | undefined;
	return {
		kind: 'max_value',
		def: max,
		run: (value, ctx) =>
			value <= max ? value : fail(ctx, 'max_value', value, (expected ??= `<= ${max}`))
	};
};

/**
 * Fails a number that isn't an integer. One past the safe range passes, such as `1e300`, which
 * `safe_integer` refuses.
 */
export const integer: SchemaRefinement<number, number, 'integer', undefined> = {
	kind: 'integer',
	def: undefined,
	run: (value, ctx) => (Number.isInteger(value) ? value : fail(ctx, 'integer', value))
};

/**
 * Fails a number that isn't an integer from `Number.MIN_SAFE_INTEGER` to
 * `Number.MAX_SAFE_INTEGER`, where each integer is the only one that rounds to its double.
 */
export const safe_integer: SchemaRefinement<number, number, 'safe_integer', undefined> = {
	kind: 'safe_integer',
	def: undefined,
	run: (value, ctx) => (Number.isSafeInteger(value) ? value : fail(ctx, 'safe_integer', value))
};

/**
 * Fails a string that `pattern` doesn't match. For a UUID or a date and time in UTC, use `uuid`
 * or `iso_datetime`: `to_schema_json` can write those, and refuses a `regex`.
 *
 * @param expected - describes what was expected, defaulting to the pattern as `String` writes it
 * @throws TypeError when `pattern` has the `g` or `y` flag, under which a test starts where the last one ended
 */
// @__NO_SIDE_EFFECTS__
export const regex = <T extends string>(
	pattern: RegExp,
	expected: string = String(pattern)
): SchemaRefinement<Uninferred<T>, T, 'regex', RegExp> => {
	// either keeps a `lastIndex` between parses, so a test starts where the last match ended
	if (pattern.global || pattern.sticky) throw TypeError('g or y flag');
	return {
		kind: 'regex',
		def: pattern,
		run: (value, ctx) => (pattern.test(value) ? value : fail(ctx, 'regex', value, expected))
	};
};

/** Matches the nil and the max UUID, of a string that already has the layout of a UUID. */
const NIL_OR_MAX = /^[-0]+$|^[-f]+$/i;

/**
 * Whether `value` is a UUID by the grammar in `docs/formats.md`. That grammar is also in
 * `json_schema.ts` and in the Rust crate's `format.rs`, and a change to one is a change to all.
 * It reads char codes, which takes less time than a `RegExp`.
 *
 * Each mask is shifted by a position or a char code, a count that a shift takes modulo 32, and
 * the low bit of the result is the answer. The first mask has the positions of the dashes, 8,
 * 13, 18, and 23. The last two have the versions, 1 to 8, and the variants, 8, 9, a, and b of
 * either case. No other hex digit takes a set bit of theirs, and by then both chars are known
 * to be hex digits.
 */
const is_uuid = (value: string): boolean => {
	if (value.length !== 36) return false;
	for (let i = 0; i < 36; i++) {
		const c = value.charCodeAt(i);
		if ((0x842100 >>> i) & 1 ? c !== 45 : (c - 48) >>> 0 > 9 && ((c | 32) - 97) >>> 0 > 5) {
			return false;
		}
	}
	return (
		((0x1fe0000 >>> value.charCodeAt(14)) & (0x3000006 >>> value.charCodeAt(19)) & 1) === 1 ||
		NIL_OR_MAX.test(value)
	);
};

/**
 * The grammar of `iso_datetime`, from `docs/formats.md`. It is also in `json_schema.ts` and in
 * the Rust crate's `format.rs`, and a change to one is a change to all.
 */
const ISO_DATETIME =
	/^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/;

/**
 * Fails a string that isn't a UUID of RFC 9562: five groups of hex digits, 8-4-4-4-12, with a
 * version from 1 to 8 and the RFC's variant, or the nil or the max UUID. Hex digits of either
 * case pass, and the output keeps their case.
 *
 * It fails any value that isn't a string, where a `regex` would convert it.
 */
export const uuid: SchemaRefinement<string, string, 'uuid', undefined> = {
	kind: 'uuid',
	def: undefined,
	run: (value, ctx) =>
		typeof value === 'string' && is_uuid(value) ? value : fail(ctx, 'uuid', value)
};

/**
 * Fails a string that isn't a date and time of RFC 3339 in UTC, as
 * `2024-02-29T23:59:59.123Z`: a real date of a four-digit year, a `T`, the
 * time with its seconds, a fraction of 1 to 9 digits or none, and a `Z`.
 * No offset, no lowercase `t` or `z`, and no leap second. Fails any value
 * that isn't a string.
 */
export const iso_datetime: SchemaRefinement<string, string, 'iso_datetime', undefined> = {
	kind: 'iso_datetime',
	def: undefined,
	run: (value, ctx) =>
		typeof value === 'string' && ISO_DATETIME.test(value) ? value : fail(ctx, 'iso_datetime', value)
};

/**
 * Replaces a string with its `toLowerCase()`, which can be of another length: a `min_length`
 * after it in a `pipe` reads the length of the lowercase.
 *
 * It outputs a plain `string`, so a literal type or a brand from a step before it is lost. Brand
 * the whole pipe instead, see `brand`.
 */
export const to_lower_case: SchemaAction<string, string, 'to_lower_case', undefined> = {
	kind: 'to_lower_case',
	def: undefined,
	run: (value) => value.toLowerCase()
};

/** The `def` of `to_integer`: its `ToIntegerOptions`, with each default filled in. */
export interface SchemaToIntegerDef {
	readonly unsigned: boolean;
	readonly trim: boolean;
}

/** Options of `to_integer`. */
export interface ToIntegerOptions {
	/**
	 * Whether to refuse a `-`, as Rust's `str::parse::<u64>` does. A `+` is still taken.
	 * @default false
	 */
	unsigned?: boolean;
	/**
	 * Whether to take and drop white space around the integer, as Rust's `str::trim` drops it.
	 * It is Unicode's `White_Space`: JS's `\s` with U+0085 and without U+FEFF.
	 * @default false
	 */
	trim?: boolean;
}

/**
 * The grammars of `to_integer`, indexed by `unsigned + 2 * trim`. The white space is Unicode's
 * `White_Space`, which is `\s` without U+FEFF and with U+0085.
 */
const INTEGER_PATTERNS = [
	/^[+-]?\d+$/,
	/^\+?\d+$/,
	/^(?:[^\S\ufeff]|\x85)*[+-]?\d+(?:[^\S\ufeff]|\x85)*$/,
	/^(?:[^\S\ufeff]|\x85)*\+?\d+(?:[^\S\ufeff]|\x85)*$/
];
const INTEGER_EXPECTED = 'a safe integer in decimal digits';
const UNSIGNED_INTEGER_EXPECTED = 'an unsigned safe integer in decimal digits';

/**
 * Replaces a string of decimal digits with the integer it spells, a `number`:
 * `pipe(string, to_integer(), min_value(1), max_value(1000))`. It fails a string in any other
 * form, and one that spells an integer past the safe range.
 *
 * By default the grammar is that of Rust's `str::parse::<i64>`: an optional `+` or `-`, then one
 * or more ASCII digits, with leading zeros allowed. So `''`, `'1e3'`, `'1.0'`, and `'0x10'`
 * fail, all of which `Number` reads as an integer. `'-0'` gives `0`.
 *
 * It fails any value that isn't a string.
 */
// @__NO_SIDE_EFFECTS__
export const to_integer = (
	options?: ToIntegerOptions
): SchemaAction<number, string, 'to_integer', SchemaToIntegerDef> => {
	const unsigned = !!options?.unsigned;
	const trim = !!options?.trim;
	const pattern = INTEGER_PATTERNS[+unsigned + 2 * +trim]!;
	const expected = unsigned ? UNSIGNED_INTEGER_EXPECTED : INTEGER_EXPECTED;
	return {
		kind: 'to_integer',
		def: { unsigned, trim },
		run: (value, ctx) => {
			let n;
			if (typeof value === 'string' && pattern.test(value)) {
				n = +value;
				// `Number` reads the digits inside every white space the pattern takes
				// but U+0085, which only `trim` takes
				// eslint-disable-next-line no-self-compare
				if (n !== n) n = +value.replace(/\x85/g, '');
			}
			// `|| 0` makes a `-0` a `0`, and gives any other integer as it is
			return Number.isSafeInteger(n) ? n || 0 : fail(ctx, 'to_integer', value, expected);
		}
	};
};

/**
 * Fails when `fn` returns `false`.
 *
 * @param expected - describes what was expected, defaulting to `'check'`
 */
// @__NO_SIDE_EFFECTS__
export const check = <V extends T, T = V>(
	fn: (value: T) => boolean,
	expected: string = 'check'
): SchemaRefinement<Uninferred<V>, V, 'check', (value: T) => boolean> => ({
	kind: 'check',
	def: fn,
	run: (value, ctx) => (fn(value) ? value : fail(ctx, 'check', value, expected))
});

/**
 * What `TPath`, keys from a value of type `T` in, outermost first, leads to, and `never` where
 * a key isn't one of the value's.
 *
 * - A key of an array or a tuple is any number.
 * - A key of a union is one that every member has.
 * - `null` and `undefined` are skipped, as `check_at` reads `undefined` through them.
 * - Any key of `unknown` or `any` leads to `unknown`, as nothing says it isn't one.
 */
type SchemaPathValue<T, TPath extends ReadonlyArray<PropertyKey>> = TPath extends readonly []
	? T
	: unknown extends T
		? unknown
		: TPath extends readonly [infer K, ...infer R extends ReadonlyArray<PropertyKey>]
			? [NonNullable<T>] extends [ReadonlyArray<infer I>]
				? K extends number
					? SchemaPathValue<I, R>
					: never
				: K extends keyof NonNullable<T>
					? SchemaPathValue<NonNullable<T>[K], R>
					: never
			: never;

/** A key of a value of type `T`, and any key where `T` is `unknown` or `any`. */
type SchemaKeyOf<T> = unknown extends T ? PropertyKey : keyof NonNullable<T>;

/** `TPath` where it leads somewhere in a `T`, and `never` where it doesn't. */
type SchemaPathOf<T, TPath extends ReadonlyArray<PropertyKey>> = [
	SchemaPathValue<T, TPath>
] extends [never]
	? never
	: TPath;

/**
 * A `check` that reports its issue at `path` below the value, for a check of an object that is
 * about one of its fields: `check_at('confirm', (v) => v.password === v.confirm)`. A `pipe`
 * stops at its first failure, so of several `check_at`s in one only the first to fail reports.
 *
 * `path` is checked against the value's type, and a key that type doesn't have fails to compile.
 * Where the type is generic, an array of keys compiles only when `fn` annotates its parameter
 * with a type that isn't, which the path is then checked against.
 *
 * The issue's `received` is the type of the value at `path`, and `undefined` where the path
 * leads through something that isn't an object.
 *
 * Its `kind` is `'check'` and its `def` is `fn`, so code that reads a schema as data can't see
 * `path`.
 *
 * @param path - a key, or the keys from the value in, outermost first
 * @param expected - describes what was expected, defaulting to `'check'`
 */
// @__NO_SIDE_EFFECTS__
export const check_at: {
	<V extends T, T = V, const K extends SchemaKeyOf<T> = SchemaKeyOf<T>>(
		path: K,
		fn: (value: T) => boolean,
		expected?: string
	): SchemaRefinement<Uninferred<V>, V, 'check', (value: T) => boolean>;
	<V extends T, T = V, const TPath extends ReadonlyArray<PropertyKey> = ReadonlyArray<PropertyKey>>(
		path: TPath & SchemaPathOf<T, TPath>,
		fn: (value: T) => boolean,
		expected?: string
	): SchemaRefinement<Uninferred<V>, V, 'check', (value: T) => boolean>;
} = (
	path: PropertyKey | ReadonlyArray<PropertyKey>,
	fn: (value: any) => boolean,
	expected: string = 'check'
): SchemaRefinement<any, any, 'check', (value: any) => boolean> => {
	const keys: ReadonlyArray<PropertyKey> = Array.isArray(path) ? [...path] : [path as PropertyKey];
	return {
		kind: 'check',
		def: fn,
		run: (value, ctx) => {
			if (fn(value)) return value;
			const count = ctx.fails;
			// whether `fail` builds an issue, the only use of the value at the path,
			// so no getter on the way is called where none is
			const builds = count < MAX_ISSUES && !ctx.probe;
			let at: any = value;
			if (builds) {
				for (const key of keys) at = at !== null && typeof at === 'object' ? at[key] : undefined;
			}
			fail(ctx, 'check', at, expected);
			// innermost first, as every path is while a parse unwinds
			if (builds) for (let i = keys.length; i--;) prefix_path(ctx.issues!, count, keys[i]!);
			return value;
		}
	};
};

/**
 * Replaces the value with what `fn` returns. It reports no failure, and an error `fn` throws is
 * thrown by the parse.
 */
// @__NO_SIDE_EFFECTS__
export const transform = <T, O>(
	fn: (value: T) => O
): SchemaAction<O, T, 'transform', (value: T) => O> => ({
	kind: 'transform',
	def: fn,
	run: (value) => fn(value)
});

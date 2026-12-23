/**
 * Compiles a schema to a function of straight-line code: `compile_guard` to what `is` answers, and
 * `compile_parse` to what `parse` returns. `to_guard_source` writes the guard as the text of an ES
 * module, for a build to write to a file.
 *
 * The compiler reads each schema's `kind` and `def`, emits JS source, and makes a function of it
 * with `new Function`. The interpreter, which is the library's own `run`s, is the oracle: a
 * difference from it is a bug unless `docs/design.md` §Compiling lists it.
 *
 * - **Compiled code builds no issues.** On an input that fails, a compiled parse calls `parse`.
 * - **A schema of a kind defined outside the library is run in place**, by its own `run`, and the
 *   code around it is compiled. One with a library kind's name and `def` is compiled as that kind,
 *   so a `run` of its own may not be called.
 * - **A recursive `union` or `pipe` is refused** when two or more of its options or steps can walk
 *   one value on into the recursion, which can take time exponential in the input's depth. A failed
 *   parse and a subtree run in place are the interpreter's walk, so compiled code couldn't bound
 *   it. A `memo_union` is never refused. The same section of `docs/design.md` has the exact rule,
 *   and the bound on what compiles.
 *
 * @module
 */

import {
	is,
	is_memo_union,
	is_schema,
	parse,
	type AnySchema,
	type Infer,
	type InferInput,
	type Schema,
	type SchemaContext,
	type SchemaResult
} from './schema.ts';

/**
 * The most schemas around one, counted through every `lazy`, that a compile follows before it
 * throws. It is what stops the compile of a schema built anew at each level, such as `node()` of
 * `const node = () => lazy(() => array(node()))`.
 */
export const COMPILE_MAX_DEPTH = 127;

/**
 * Where a value was read from, as the emitted expressions of the object and of the key. A schema is
 * handed one where the library's `run`s pass the object and the key on.
 */
interface Key {
	object: string;
	key: string;
	/** Whether the schema is the entry itself, which the library says with a `1`. */
	entry: boolean;
}

/**
 * What `handoff`, and an emitted function that gives an output, return for a value that failed,
 * which no output is.
 */
const FAIL = {};

/**
 * The context that a `uuid`, an `iso_datetime`, and a `to_integer` are run in, and every subtree
 * run in place where the root holds no `memo_union` and nothing that could hold one
 * (`shares_context`). It outlives a call, and a `memo_union`
 * keeps its memo by context, so one run in it would answer from an earlier call. It is probing, as
 * only the verdict and the output are wanted.
 */
const PROBE: SchemaContext = { issues: undefined, fails: 0, probe: true };

/**
 * Runs a subtree in place, by `schema`'s own `run`, giving its output or `FAIL`. It puts
 * `ctx.fails` back after a failure. `to_guard_source` writes the same function as text, without the
 * object and the key.
 */
const handoff = (
	schema: AnySchema,
	value: unknown,
	ctx: SchemaContext,
	parent?: Record<PropertyKey, unknown>,
	key?: PropertyKey,
	entry?: 1
): unknown => {
	const { fails } = ctx;
	const output = parent ? schema.run(value, ctx, parent, key, entry) : schema.run(value, ctx);
	if (ctx.fails === fails) return output;
	ctx.fails = fails;
	return FAIL;
};

const LINE_SEPARATORS = new RegExp(`[${String.fromCharCode(0x2028, 0x2029)}]`, 'g');

/**
 * A string as source text. JSON is ECMAScript, and the two line separators, which only a string
 * literal of ES2019 takes, are escaped as well.
 */
const quote = (text: string): string =>
	JSON.stringify(text).replace(LINE_SEPARATORS, (c) => '\\u' + c.charCodeAt(0).toString(16));

const is_record = (value: unknown): value is Record<string, any> =>
	value !== null && typeof value === 'object' && !Array.isArray(value);

/** The most values a `literals` is tested against one by one. More are looked up in a `Set`. */
const LITERALS_INLINE_MAX = 12;

const OBJECT_KIND = /^(object|loose_object|strip_object)$/;
const WRAPPER_KIND = /^(optional|nullable|with_default|with_default_fn)$/;
/**
 * The kinds that match no array and no object. One missing here is taken to match either, which can
 * only refuse more unions.
 */
const SCALAR_KIND =
	/^(string|number|boolean|bigint|literal|literals|integer|safe_integer|uuid|iso_datetime|to_integer|to_lower_case)$/;
/**
 * The kinds whose output can differ from their input though nothing they hold changes a value: a
 * `record` copies to leave an own `__proto__` key out. The empty kind is a schema run in place, see
 * `kind_of` in `to_source`. A `with_default` is not here, as `may_change` reads its value.
 */
const CHANGER_KIND =
	/^(|with_default_fn|transform|to_lower_case|to_integer|strip_object|record|keyed_record|object_with_rest)$/;
/**
 * The kinds called by a function of their own where more than one place holds the schema, and not
 * written at each. An option of a `tagged_union` is written in place all the same.
 */
const SHARED_KIND =
	/^(object|loose_object|strip_object|object_with_rest|array|record|keyed_record|union|tagged_union)$/;

const every_schema = (values: Array<unknown>): boolean => values.every((value) => is_schema(value));

/**
 * Whether `def` is what the library's schema of `kind` holds, as far as the compiler reads it: the
 * shape, and a schema wherever the kind holds one. A kind with no case here is run in place.
 */
const is_def_of = (kind: string, def: any): boolean => {
	switch (kind) {
		case 'string':
		case 'number':
		case 'boolean':
		case 'bigint':
		case 'unknown':
		case 'literal':
		case 'integer':
		case 'safe_integer':
		case 'uuid':
		case 'iso_datetime':
		case 'to_lower_case':
		case 'min_length':
		case 'max_length':
		case 'min_value':
		case 'max_value':
			return true;
		case 'record':
		case 'array':
			return is_schema(def);
		case 'literals':
			return Array.isArray(def);
		case 'union':
			return Array.isArray(def) && every_schema(def);
		case 'pipe':
			return Array.isArray(def) && def.length > 0 && every_schema(def);
		case 'optional':
		case 'nullable':
		case 'with_default':
			return is_record(def) && is_schema(def.schema);
		case 'with_default_fn':
			return is_record(def) && is_schema(def.schema) && typeof def.make === 'function';
		case 'keyed_record':
			return is_record(def) && is_schema(def.key) && is_schema(def.value);
		case 'to_integer':
			return is_record(def);
		case 'object':
		case 'loose_object':
		case 'strip_object':
			return is_record(def) && every_schema(Object.values(def));
		case 'object_with_rest':
			return (
				is_record(def) &&
				is_record(def.entries) &&
				every_schema(Object.values(def.entries)) &&
				is_schema(def.rest)
			);
		case 'lazy':
		case 'check':
		case 'transform':
			return typeof def === 'function';
		case 'regex':
			return def instanceof RegExp;
		case 'tagged_union':
			return (
				is_record(def) &&
				typeof def.key === 'string' &&
				Array.isArray(def.options) &&
				def.options.every(
					(option: any) =>
						is_schema(option) &&
						OBJECT_KIND.test(option.kind) &&
						is_def_of(option.kind, option.def) &&
						Object.hasOwn(option.def as object, def.key)
				)
			);
		default:
			return false;
	}
};

interface CompiledSource {
	/** The body of a factory of `(c, handoff, P, FAIL, fallback)` that returns the function. */
	body: string;
	/** What the body reads as `c[i]`: every value that is not written as text. */
	captures: Array<unknown>;
	/** The part of `body` that declares the state of a call and the functions beside the root's. */
	rest: string;
	/** The body of the root's function, which takes `v`. */
	main: string;
}

/**
 * Writes a captured value as text for a module, and throws where it has none. It is called once for
 * each value, in the order they are captured.
 *
 * @param kind - the value's kind where it is a schema, by `kind_of`, and otherwise `''`
 * @param text - what the emitter would write the value as, where it made the value
 * @param at - the kind of the schema being emitted
 * @param path - where that schema is
 */
type WriteCaptured = (
	value: any,
	kind: string,
	text: string | undefined,
	at: string,
	path: string
) => void;

/**
 * Emits the source of `root` as a guard, or with `output` as a parse.
 *
 * Emitted source is built only from parts that can't break out of it or meet one another:
 *
 * - A name the emitter makes, of a variable, a label, or a function, is `_` and a number, from
 *   `fresh`.
 * - A captured value is `c` and its index, from `capture`. It is what is not written as text, such
 *   as a regex, a function, or a schema run in place.
 * - The names written out here (`v`, `p`, `k`, `c`, `ctx`, `keep`, `kept`, `r`, `X`, and the
 *   factory's parameters) are of neither form.
 * - A string of the schema's goes through `quote`, and a number or a bigint is printed once
 *   `typeof` says it is one.
 *
 * With `write`, the source is for a module, which `to_guard_source` puts together. `write` gives
 * each captured value a text or throws, and with no interpreter behind the code there is no catch.
 */
const to_source = (root: AnySchema, output: boolean, write?: WriteCaptured): CompiledSource => {
	const captures: Map<unknown, number> = new Map();
	/** The schema being emitted, which a refusal to write names. */
	let emitting = root;
	const fns: Array<string> = [];
	/** The variables a call writes to, declared beside `fns`, with what each is as a call starts. */
	const state: Array<[name: string, initial: string]> = [];
	/**
	 * What each `lazy` defers to, by the function it holds, which is called once. A `message` of the
	 * `lazy` holds the same function.
	 */
	const targets: Map<unknown, AnySchema> = new Map();
	const kinds: Map<AnySchema, string> = new Map();
	/**
	 * The names of the functions emitted for a schema, by form: `g` gives whether a value passes, `o`
	 * its output or `FAIL`, and `u` the verdict a `memo_union` keeps, each with a `k` after it where
	 * the function takes the object and the key.
	 */
	const names: Map<AnySchema, Map<string, string>> = new Map();
	const changes: Map<AnySchema, boolean> = new Map();
	const cycles: Map<AnySchema, boolean> = new Map();
	/** The schema whose function body is about to be emitted, which `is_called` clears. */
	let body_of: AnySchema | undefined;
	let ids = 0;

	const fresh = (): string => `_${ids++}`;

	/**
	 * Captures `value` and gives the name the code reads it under.
	 *
	 * `text` makes what a module writes for a value the emitter made. It is called only for a module,
	 * and before `value` is numbered, so a value it captures in turn is declared first.
	 */
	const capture = (value: unknown, text?: () => string): string => {
		let i = captures.get(value);
		if (i === undefined) {
			const written = write && text?.();
			captures.set(value, (i = captures.size));
			write?.(
				value,
				is_schema(value) ? kind_of(value) : '',
				written,
				emitting.kind,
				paths.get(emitting)!
			);
		}
		return `c${i}`;
	};

	/**
	 * The kind of `schema` where its `def` is what the library's schema of that kind holds, and `''`
	 * for any other: a kind defined outside the library, or a `def` that is not the kind's. Such a
	 * schema is run in place, by its own `run`.
	 */
	const kind_of = (schema: AnySchema): string => {
		let kind = kinds.get(schema);
		if (kind === undefined) {
			kinds.set(schema, (kind = is_def_of(schema.kind, schema.def) ? schema.kind : ''));
		}
		return kind;
	};

	const target_of = (schema: AnySchema): AnySchema => {
		if (!targets.has(schema.def)) targets.set(schema.def, schema.def());
		return targets.get(schema.def)!;
	};

	/**
	 * The schemas `schema` holds, each with its path from there. The array is new each call, so a
	 * caller can empty it: a `union`'s and a `pipe`'s own `def` is never handed out.
	 */
	const children = (schema: AnySchema): Array<[at: string, child: AnySchema]> => {
		const def: any = schema.def;
		switch (kind_of(schema)) {
			case 'optional':
			case 'nullable':
			case 'with_default':
			case 'with_default_fn':
				return [['/def/schema', def.schema]];
			case 'lazy':
				return [['/def()', target_of(schema)]];
			case 'object':
			case 'loose_object':
			case 'strip_object':
				return Object.keys(def).map((name) => [`/def/${name}`, def[name]]);
			case 'object_with_rest':
				return [
					...Object.keys(def.entries).map((name): [string, AnySchema] => [
						`/def/entries/${name}`,
						def.entries[name]
					]),
					['/def/rest', def.rest]
				];
			case 'record':
			case 'array':
				return [['/def', def]];
			case 'keyed_record':
				return [
					['/def/key', def.key],
					['/def/value', def.value]
				];
			case 'union':
			case 'pipe':
				return def.map((child: AnySchema, i: number) => [`/def/${i}`, child]);
			case 'tagged_union':
				return def.options.map((child: AnySchema, i: number) => [`/def/options/${i}`, child]);
			default:
				return [];
		}
	};

	/**
	 * Every schema the root reaches, each with how many places hold it. A wrapper, a pipe, and an
	 * option of a `tagged_union` are written where they are held, so what they hold is counted again
	 * for each place that holds them.
	 */
	const held: Map<AnySchema, number> = new Map();
	const paths: Map<AnySchema, string> = new Map();
	/** How many schemas are around each on the first path to it. */
	const depths: Map<AnySchema, number> = new Map();
	/** The schemas met anywhere but as an option of a `tagged_union`. It holds no wrapper and no pipe. */
	const met: Set<AnySchema> = new Set();
	/**
	 * Fills `held`, `paths`, `depths`, and `met`. It throws on a value that is no schema, which only
	 * the root and what a `lazy`'s function gives can be here, and on a schema past
	 * `COMPILE_MAX_DEPTH`. The depth of a schema is that of the first path to it, but a wrapper or a
	 * pipe is tested at each place that holds it.
	 *
	 * @param option - whether a `tagged_union` holds `schema`, as an option
	 */
	const visit = (schema: AnySchema, path: string, depth: number, option = false): void => {
		if (!is_schema(schema)) throw Error(`cannot compile at ${path || '/'}: not a schema`);
		const count = held.get(schema);
		held.set(schema, (count ?? 0) + 1);
		if (count === undefined) {
			paths.set(schema, path || '/');
			depths.set(schema, depth);
		}
		let around = depth;
		if (!WRAPPER_KIND.test(kind_of(schema)) && kind_of(schema) !== 'pipe') {
			// what is under it is walked once for all the places but those that hold it as an option
			if (!option) {
				if (met.has(schema)) return;
				met.add(schema);
			}
			around = depths.get(schema)!;
		}
		if (around > COMPILE_MAX_DEPTH) {
			throw Error(
				`cannot compile \`${schema.kind}\` at ${path}: more than ${COMPILE_MAX_DEPTH} schemas around it, through every lazy`
			);
		}
		for (const [at, child] of children(schema)) {
			visit(child, path + at, around + 1, kind_of(schema) === 'tagged_union');
		}
	};
	visit(root, '', 0);
	const all = [...held.keys()];
	/** The unions that keep their verdicts, as the library's `memo_union` does. */
	const memos: Set<AnySchema> = new Set(
		all.filter((x) => kind_of(x) === 'union' && is_memo_union(x))
	);

	/**
	 * Every schema `from` reaches below itself, through every `lazy`, and `from` too where it is on a
	 * cycle. With `walked`, only what a walk of one value can come to again and again: not what a
	 * `memo_union` holds, which is asked of a value once and then read back.
	 */
	const reach_of = (from: AnySchema, walked?: boolean): Set<AnySchema> => {
		const seen: Set<AnySchema> = new Set();
		const stack = children(from);
		let next;
		while ((next = stack.pop())) {
			if (seen.has(next[1])) continue;
			seen.add(next[1]);
			if (!(walked && memos.has(next[1]))) stack.push(...children(next[1]));
		}
		return seen;
	};

	/**
	 * Whether the output of `schema` can differ from its input: whether it, or anything it reaches,
	 * is a kind that changes a value or is run in place.
	 */
	const may_change = (schema: AnySchema): boolean => {
		let known = changes.get(schema);
		if (known === undefined) {
			known = [schema, ...reach_of(schema)].some(
				(x) =>
					CHANGER_KIND.test(kind_of(x)) ||
					(kind_of(x) === 'with_default' && x.def.value !== undefined)
			);
			changes.set(schema, known);
		}
		return known;
	};

	/**
	 * Each `lazy` that is on a cycle, which only a `lazy` closes. A cycle a `memo_union` is on is
	 * none, as its verdict on a value is kept.
	 */
	const looping: Set<AnySchema> = new Set(
		all.filter((x) => kind_of(x) === 'lazy' && reach_of(x, true).has(x))
	);
	/** Whether `schema` is or reaches a `lazy` of `looping`. A `memo_union` reaches none. */
	const reaches_cycle = (schema: AnySchema): boolean => {
		let known = cycles.get(schema);
		if (known === undefined) {
			known = !memos.has(schema) && [schema, ...reach_of(schema, true)].some((x) => looping.has(x));
			cycles.set(schema, known);
		}
		return known;
	};

	/**
	 * Every step of a pipe in order, through the pipes it holds: a pipe that starts with a pipe runs
	 * as one, and a pipe as a later step is called with the value alone, as any step is. Any other
	 * schema is a pipe of one.
	 */
	const steps_of = (schema: AnySchema): Array<AnySchema> =>
		kind_of(schema) === 'pipe' ? schema.def.flatMap(steps_of) : [schema];

	/**
	 * What `is_handed` gave, kept by schema: one held in several places is asked once, where asking
	 * at each place walks every path to it.
	 */
	const handed: Map<AnySchema, boolean> = new Map();
	/**
	 * Whether what holds `schema` hands it the object and the key, where it has them: the library's
	 * `run.length > 2 || kind === 'lazy'`. That is read of a library kind from its `kind` and `def`,
	 * by which the library chose its closure, and of a schema run in place from its `run`.
	 */
	const is_handed = (schema: AnySchema): boolean => {
		let known = handed.get(schema);
		if (known === undefined) handed.set(schema, (known = handed_of(schema)));
		return known;
	};
	const handed_of = (schema: AnySchema): boolean => {
		const def: any = schema.def;
		switch (kind_of(schema)) {
			case '':
				return schema.run.length > 2 || schema.kind === 'lazy';
			case 'unknown':
			case 'lazy':
				return true;
			case 'literal':
				return def === undefined;
			case 'literals':
				return def.includes(undefined);
			case 'nullable':
				return is_handed(def.schema);
			case 'union':
				return def.some(is_handed);
			case 'pipe':
				return kind_of(steps_of(schema)[0]!) === 'optional' || is_handed(def[0]);
			default:
				return false;
		}
	};

	/**
	 * Whether the object and the key, handed to `schema`, can matter to it where it is not the entry
	 * itself: whether they reach a schema that reads them.
	 */
	const reads_key = (schema: AnySchema, seen: Set<AnySchema> = new Set()): boolean => {
		if (seen.has(schema)) return false;
		seen.add(schema);
		const def: any = schema.def;
		switch (kind_of(schema)) {
			case '':
			case 'unknown':
				return true;
			case 'literal':
				return def === undefined;
			case 'literals':
				return def.includes(undefined);
			case 'nullable':
				return is_handed(def.schema) && reads_key(def.schema, seen);
			case 'lazy':
				return reads_key(target_of(schema), seen);
			case 'union':
				return def.some(is_handed) && def.some((option: AnySchema) => reads_key(option, seen));
			case 'pipe': {
				const first = steps_of(schema)[0]!;
				return kind_of(first) !== 'optional' && is_handed(first) && reads_key(first, seen);
			}
			default:
				return false;
		}
	};

	/**
	 * Whether `schema` could match an array, and whether it could an object, by its kind, looked
	 * through wrappers, a `lazy`, the first schema of a pipe, and the options of a union. A kind that
	 * says neither, such as a `check` or one run in place, could match both.
	 */
	const holds = (schema: AnySchema, seen: Set<AnySchema> = new Set()): [boolean, boolean] => {
		if (seen.has(schema)) return [false, false];
		seen.add(schema);
		const kind = kind_of(schema);
		const def: any = schema.def;
		if (kind === 'array') return [true, false];
		if (/object|record|tagged_union/.test(kind)) return [false, true];
		if (SCALAR_KIND.test(kind)) return [false, false];
		const through: Array<AnySchema> | undefined =
			kind === 'lazy'
				? [target_of(schema)]
				: kind === 'pipe'
					? [def[0]]
					: kind === 'union'
						? def
						: WRAPPER_KIND.test(kind)
							? [def.schema]
							: undefined;
		if (!through) return [true, true];
		let array = false;
		let object = false;
		for (const next of through) {
			const [a, o] = holds(next, seen);
			array ||= a;
			object ||= o;
		}
		return [array, object];
	};

	/** The object schema `schema` is, looked through wrappers and `lazy`s. */
	const object_of = (schema: AnySchema): AnySchema | undefined => {
		let at = schema;
		for (let depth = 0; depth <= COMPILE_MAX_DEPTH; depth++) {
			const kind = kind_of(at);
			if (OBJECT_KIND.test(kind)) return at;
			if (WRAPPER_KIND.test(kind)) at = at.def.schema;
			else if (kind === 'lazy') at = target_of(at);
			else return undefined;
		}
		return undefined;
	};

	/**
	 * Whether one key tells `options` apart before any of them walks on: each, looked through its
	 * wrappers and `lazy`s, is an object schema with a `literal` at the key, their values distinct,
	 * and the entry comes before every entry that reaches a cycle. The library runs an object's
	 * entries in their order and a probe stops at the first that fails, so of the options asked of
	 * one object at most one gets past the key.
	 *
	 * It is `told_apart` of the Rust crate's `builder.rs`, and a change to one is a change to both.
	 */
	const told_apart = (options: Array<AnySchema>): boolean => {
		const firsts = options.map((option) => {
			const found: Map<string, unknown> = new Map();
			const object = object_of(option);
			if (!object) return found;
			for (const name of Object.keys(object.def)) {
				const entry: AnySchema = object.def[name];
				if (reaches_cycle(entry)) break;
				if (kind_of(entry) === 'literal') found.set(name, entry.def);
			}
			return found;
		});
		return [...firsts[0]!.keys()].some((name) => {
			const values: Set<unknown> = new Set();
			return firsts.every(
				(found) => found.has(name) && values.size < values.add(found.get(name)).size
			);
		});
	};

	// Refuses what the library walks in time exponential in the depth of an
	// input, before anything is emitted, as compiled code can't bound it: a
	// parse that fails is the library's, and so is every subtree run in place.
	// The rule is the Rust crate's for the unions that keep their verdicts,
	// `union_memoized` in `builder.rs`, asked of a `union` on a cycle: two or
	// more of its options reach a cycle and could take the same array, or the
	// same object unless a `literal` tells those options apart first. And of a
	// `pipe` on a cycle: two or more of its steps reach a cycle. A `memo_union`
	// is never refused
	for (const schema of all) {
		const kind = kind_of(schema);
		if (memos.has(schema) || !/^(union|pipe)$/.test(kind)) continue;
		const walking = reach_of(schema, true).has(schema)
			? (schema.def as Array<AnySchema>).filter(reaches_cycle)
			: [];
		const of_pipe = kind === 'pipe';
		const objects = walking.filter((option) => holds(option)[1]);
		if (
			of_pipe
				? walking.length > 1
				: walking.filter((option) => holds(option)[0]).length > 1 ||
					(objects.length > 1 && !told_apart(objects))
		) {
			throw Error(
				`cannot compile \`${kind}\` at ${paths.get(schema)}: two or more of its ${of_pipe ? 'steps walk the value' : 'options can walk one array or object'} on into a cycle, and an input is walked again at every level: make it ${of_pipe ? 'the one option of a memo_union' : 'a memo_union, or where each option is an object schema, a tagged_union, or put the literal entry that tells them apart first in each'}`
			);
		}
	}

	/**
	 * Whether the subtrees run in place share a context made for each call, as the library's is for a
	 * parse, since a `memo_union` keeps its memo by context. They do where the schema holds a
	 * `memo_union`, or a schema the compiler can't read, which could hold one. Any other schema runs
	 * them in `PROBE`.
	 */
	const shares_context = memos.size > 0 || all.some((x) => kind_of(x) === '');
	// a written module runs no subtree in place: an action of the library probes alone
	if (shares_context && !write) state.push(['ctx', 'undefined']);
	/**
	 * The context a subtree is run in place with, as an expression. A context made for a call is
	 * made where it is first needed, and is probing where the library would be: everywhere in a guard, and in a
	 * parse inside a union's options.
	 */
	const context = shares_context
		? `(ctx ??= { issues: undefined, fails: 0, probe: ${!output} })`
		: 'P';

	/**
	 * Whether `schema` has a function of its own because more than one place holds it. A `memo_union`
	 * has one already.
	 */
	const is_shared = (schema: AnySchema): boolean =>
		held.get(schema)! > 1 && SHARED_KIND.test(kind_of(schema)) && !memos.has(schema);

	/** A primitive but a symbol as source text, and anything else captured. */
	const literal = (value: unknown): string => {
		switch (typeof value) {
			case 'string':
				return quote(value);
			case 'number':
				return Object.is(value, -0) ? '-0' : String(value);
			case 'bigint':
				return `${value}n`;
			case 'boolean':
				return String(value);
			case 'undefined':
				return 'void 0';
			default:
				return value === null ? 'null' : capture(value);
		}
	};

	/** `v === value`, and `NaN` by the one value that isn't itself, as `literal` matches. */
	const equals = (v: string, value: unknown): string =>
		// eslint-disable-next-line no-self-compare
		value !== value ? `${v} !== ${v}` : `${v} === ${literal(value)}`;

	const read = (v: string, name: string): string => `${v}[${quote(name)}]`;

	/** `a || b`, in parentheses so it can sit in a `&&`. */
	const any_of = (conds: Array<string>): string =>
		conds.length === 0 ? 'false' : conds.length === 1 ? conds[0]! : `(${conds.join(' || ')})`;

	const all_of = (conds: Array<string>): string =>
		conds.filter((c) => c !== 'true').join(' && ') || 'true';

	const not_object = (v: string): string =>
		`typeof ${v} !== "object" || ${v} === null || Array.isArray(${v})`;

	/**
	 * The object and the key as arguments, and with `entry` the `1` where `key` is the entry's own.
	 */
	const key_args = (key: Key | null, entry = false): string =>
		key ? `, ${key.object}, ${key.key}${entry && key.entry ? ', 1' : ''}` : '';

	/**
	 * The object and the key as what holds `schemas` hands them on: to all of them where any takes
	 * them, by the library's rule, and never with the `1`.
	 */
	const key_for = (key: Key | null, ...schemas: Array<AnySchema>): Key | null =>
		key && schemas.some(is_handed) ? { ...key, entry: false } : null;

	const unknown_key = (k: string, entries: Record<string, AnySchema>): string => {
		const all_names = Object.keys(entries);
		return all_names.length
			? `!(${all_names.map((n) => `${k} === ${quote(n)}`).join(' || ')})`
			: 'true';
	};

	/**
	 * The name of a function of `schema`, emitting it the first time. It is named before its body is
	 * emitted, which is how a recursive schema ends.
	 *
	 * @param tagged_union - the form of the function, as `names` has it
	 */
	const fn_of = (
		schema: AnySchema,
		tagged_union: string,
		emit_fn: (name: string, key: Key | null) => string
	): string => {
		let of_schema = names.get(schema);
		if (!of_schema) names.set(schema, (of_schema = new Map()));
		let name = of_schema.get(tagged_union);
		if (!name) {
			of_schema.set(tagged_union, (name = fresh()));
			fns.push(
				emit_fn(name, tagged_union.endsWith('k') ? { object: 'p', key: 'k', entry: false } : null)
			);
		}
		return name;
	};

	/**
	 * A call of the function of `schema`, what a `lazy` defers to or a schema held in more than one
	 * place, which gives whether `v` passes, or with `out` its output or `FAIL`.
	 */
	const call_of = (schema: AnySchema, v: string, key: Key | null, out: boolean): string => {
		const keyed = !!key && reads_key(schema);
		const name = fn_of(schema, (out ? 'o' : 'g') + (keyed ? 'k' : ''), (fn, of_fn) => {
			const params = `v${keyed ? ', p, k' : ''}`;
			body_of = schema;
			if (out) {
				const [code, o] = emit_out(schema, 'v', of_fn, 'return FAIL;');
				return `function ${fn}(${params}) {\n${code}return ${o};\n}`;
			}
			return `function ${fn}(${params}) {\n${emit(schema, 'v', of_fn, 'return false;')}return true;\n}`;
		});
		return `${name}(${v}${keyed ? key_args(key) : ''})`;
	};

	/**
	 * Whether `schema` is to be called by its function here, and not written: one held in more than
	 * one place, except as the body of that function. It clears `body_of` there, so the next place
	 * that holds the schema gets a call.
	 */
	const is_called = (schema: AnySchema): boolean => {
		if (schema === body_of) {
			body_of = undefined;
			return false;
		}
		return is_shared(schema);
	};

	/**
	 * The map each `memo_union` keeps its verdicts in, by its `run`, which a `meta` of it shares. The
	 * function that is handed the object and the key and the one that isn't keep in the same map, as
	 * the library keeps one memo for both.
	 */
	// TODO a `message` of a `memo_union` has a `run` of its own, so it gets a map of its own here,
	// where the library's shares the memo of what it wraps
	const verdicts: Map<AnySchema['run'], string> = new Map();
	/**
	 * A call of the function of a `memo_union`, which reads the verdict it kept for an array or an
	 * object this call, or runs its options and keeps it. It keeps from the first value, where the
	 * library's keeps only while it probes.
	 */
	const union_call = (schema: AnySchema, v: string, key: Key | null): string => {
		const keyed = !!key && reads_key(schema);
		const name = fn_of(schema, keyed ? 'uk' : 'u', (fn, of_fn) => {
			let map = verdicts.get(schema.run);
			if (!map) {
				verdicts.set(schema.run, (map = fresh()));
				state.push([map, 'undefined']);
			}
			return (
				`function ${fn}(v${keyed ? ', p, k' : ''}) {\nconst keep = typeof v === "object" && v !== null;\n` +
				`if (keep) {\nconst kept = (${map} ??= new WeakMap()).get(v);\nif (kept !== undefined) return kept;\n}\n` +
				`let r = false;\nX: {\n${emit_union(schema, 'v', of_fn, 'break X;')}r = true;\n}\n` +
				`if (keep) ${map}.set(v, r);\nreturn r;\n}`
			);
		});
		return `${name}(${v}${keyed ? key_args(key) : ''})`;
	};

	/**
	 * What `cond` gave, kept by the schema and what it is written about: a `union` and a wrapper ask
	 * for it and then emit what they hold, which asks again at each level below, and each asking of a
	 * long `literals` would capture a `Set` of its own. A schema that is called is not kept: inside
	 * its own function the same `v` has to give the body's expression, not the call.
	 */
	const conds: Map<AnySchema, Map<string, string | undefined>> = new Map();
	/**
	 * A boolean expression that is true where `v` passes `schema`, or `undefined` where the schema
	 * needs statements, such as a loop.
	 */
	const cond = (schema: AnySchema, v: string, key: Key | null): string | undefined => {
		if (is_called(schema)) return call_of(schema, v, key, false);
		emitting = schema;
		let of_schema = conds.get(schema);
		if (!of_schema) conds.set(schema, (of_schema = new Map()));
		const at = key ? `${v} ${key.object} ${key.key} ${key.entry}` : v;
		if (of_schema.has(at)) return of_schema.get(at);
		const made = cond_of(schema, v, key);
		of_schema.set(at, made);
		return made;
	};
	const cond_of = (schema: AnySchema, v: string, key: Key | null): string | undefined => {
		const kind = kind_of(schema);
		const def: any = schema.def;
		// present, where a missing key is what `undefined` could be
		const present = key ? `${key.key} in ${key.object}` : 'true';
		switch (kind) {
			case '':
				// run in place, by its own `run`, handed what the library hands it
				return `handoff(${capture(schema)}, ${v}, ${context}${key_args(key, true)}) !== FAIL`;
			case 'string':
			case 'boolean':
			case 'bigint':
				return `typeof ${v} === "${kind}"`;
			case 'number':
				return `Number.isFinite(${v})`;
			case 'unknown':
				return key ? `(${v} !== undefined || ${present})` : 'true';
			case 'literal':
				return def === undefined ? all_of([`${v} === undefined`, present]) : equals(v, def);
			case 'literals': {
				const values = [...new Set(def as Array<unknown>)].filter((x) => x !== undefined);
				const tests =
					values.length > LITERALS_INLINE_MAX
						? [
								`${capture(new Set(values), () => `new Set([${values.map(literal).join(', ')}])`)}.has(${v})`
							]
						: values.map((x) => equals(v, x));
				if (def.includes(undefined)) tests.push(all_of([`${v} === undefined`, present]));
				return any_of(tests);
			}
			case 'optional': {
				const inner = cond(def.schema, v, null);
				return inner && any_of([`${v} === undefined`, inner]);
			}
			case 'nullable': {
				const inner = cond(def.schema, v, key_for(key, def.schema));
				return inner && any_of([`${v} === null`, inner]);
			}
			case 'with_default': {
				const inner = cond(def.schema, v, null);
				return inner && any_of([`${v} === undefined`, inner]);
			}
			case 'lazy':
				return call_of(target_of(schema), v, key, false);
			case 'union': {
				if (memos.has(schema)) return union_call(schema, v, key);
				const conds: Array<string> = [];
				for (const option of def) {
					const c = cond(option, v, key_for(key, ...def));
					if (c === undefined) return undefined;
					conds.push(c);
				}
				return any_of(conds);
			}
			case 'pipe': {
				// a step that makes a value needs statements
				if (may_change(schema)) return undefined;
				const steps = steps_of(schema);
				const starts_optional = kind_of(steps[0]!) === 'optional';
				const conds: Array<string> = [];
				for (let i = 0; i < steps.length; i++) {
					const c = cond(steps[i]!, v, i || starts_optional ? null : key_for(key, steps[0]!));
					if (c === undefined) return undefined;
					conds.push(c);
				}
				const every = all_of(conds);
				// as the entry itself, a pipe that starts with an `optional` runs no step for a missing key
				return starts_optional && key?.entry ? any_of([`!(${present})`, every]) : every;
			}
			case 'min_length':
				return `${v}.length >= ${literal(def)}`;
			case 'max_length':
				return `${v}.length <= ${literal(def)}`;
			case 'min_value':
				return `${v} >= ${literal(def)}`;
			case 'max_value':
				return `${v} <= ${literal(def)}`;
			case 'integer':
				return `Number.isInteger(${v})`;
			case 'safe_integer':
				return `Number.isSafeInteger(${v})`;
			case 'regex':
				return `${capture(def)}.test(${v})`;
			case 'check':
				return `${capture(def)}(${v})`;
			case 'uuid':
			case 'iso_datetime':
				// the grammar is the library's, reached by the action's own `run`
				return `handoff(${capture(schema)}, ${v}, P) !== FAIL`;
			default:
				return undefined;
		}
	};

	const emit_union = (schema: AnySchema, v: string, key: Key | null, bail: string): string => {
		const done = fresh();
		const options: Array<AnySchema> = schema.def;
		let code = `${done}: {\n`;
		for (const option of options) {
			const miss = fresh();
			code += `${miss}: {\n${emit(option, v, key_for(key, ...options), `break ${miss};`)}break ${done};\n}\n`;
		}
		return `${code}${bail}\n}\n`;
	};

	/** An object schema as a guard. With `is_object`, `v` is already known to be an object. */
	const emit_object = (schema: AnySchema, v: string, bail: string, is_object: boolean): string => {
		const kind = kind_of(schema);
		const def: any = schema.def;
		const entries: Record<string, AnySchema> = kind === 'object_with_rest' ? def.entries : def;
		let code = is_object ? '' : `if (${not_object(v)}) ${bail}\n`;
		for (const name of Object.keys(entries)) {
			const e = fresh();
			code += `const ${e} = ${read(v, name)};\n`;
			code += emit(entries[name]!, e, { object: v, key: quote(name), entry: true }, bail);
		}
		const k = fresh();
		if (kind === 'object') {
			// an enumerable key, own or inherited, that no entry names
			code += `for (const ${k} in ${v}) if (${unknown_key(k, entries)}) ${bail}\n`;
		} else if (kind === 'object_with_rest') {
			// every other own enumerable string key through `rest`, but an own
			// `__proto__` key, which is dropped unread
			const e = fresh();
			code +=
				`for (const ${k} in ${v}) {\n` +
				`if (${unknown_key(k, entries)} && Object.hasOwn(${v}, ${k}) && ${k} !== "__proto__") {\n` +
				`const ${e} = ${v}[${k}];\n${emit(def.rest, e, null, bail)}}\n}\n`;
		}
		return code;
	};

	/**
	 * The guard: statements that fall through where `v` passes `schema`, and run `bail` where it
	 * doesn't.
	 */
	const emit = (schema: AnySchema, v: string, key: Key | null, bail: string): string => {
		const c = cond(schema, v, key);
		if (c !== undefined) {
			return c === 'true' ? '' : c === 'false' ? `${bail}\n` : `if (!(${c})) ${bail}\n`;
		}
		const kind = kind_of(schema);
		const def: any = schema.def;
		switch (kind) {
			case 'optional':
				return `if (${v} !== undefined) {\n${emit(def.schema, v, null, bail)}}\n`;
			case 'nullable':
				return `if (${v} !== null) {\n${emit(def.schema, v, key_for(key, def.schema), bail)}}\n`;
			case 'with_default':
				return `if (${v} !== undefined) {\n${emit(def.schema, v, null, bail)}}\n`;
			case 'with_default_fn':
				// `make` is called and what it gives dropped, as `is` does
				return `if (${v} === undefined) ${capture(def.make)}();\nelse {\n${emit(def.schema, v, null, bail)}}\n`;
			case 'object':
			case 'loose_object':
			case 'strip_object':
			case 'object_with_rest':
				return emit_object(schema, v, bail, false);
			case 'record':
			case 'keyed_record': {
				const k = fresh();
				const e = fresh();
				// every own enumerable string key, an own `__proto__` key among them. A
				// key that fails its schema has its value left unread
				return (
					`if (${not_object(v)}) ${bail}\n` +
					`for (const ${k} in ${v}) {\nif (!Object.hasOwn(${v}, ${k})) continue;\n` +
					(kind === 'keyed_record' ? emit(def.key, k, null, bail) : '') +
					`const ${e} = ${v}[${k}];\n${emit(kind === 'record' ? def : def.value, e, null, bail)}}\n`
				);
			}
			case 'array': {
				const i = fresh();
				const n = fresh();
				const e = fresh();
				// the length is read once, as the library reads it
				return (
					`if (!Array.isArray(${v})) ${bail}\n` +
					`for (let ${i} = 0, ${n} = ${v}.length; ${i} < ${n}; ${i}++) {\nconst ${e} = ${v}[${i}];\n` +
					`${emit(def, e, null, bail)}}\n`
				);
			}
			case 'union':
				return emit_union(schema, v, key, bail);
			case 'tagged_union': {
				const d = fresh();
				let code = `if (${not_object(v)}) ${bail}\nconst ${d} = ${read(v, def.key)};\nswitch (${d}) {\n`;
				let of_nan = `${bail}\n`;
				for (const [value, option] of options_of(def)) {
					// written before the option's body, which leaves `emitting` on the
					// last schema it emitted: a value with no text is the tagged union's
					emitting = schema;
					const of_value = literal(value);
					const body = emit_object(option, v, bail, true);
					// eslint-disable-next-line no-self-compare
					if (value !== value) of_nan = `if (${d} === ${d}) ${bail}\n${body}`;
					else code += `case ${of_value}: {\n${body}break;\n}\n`;
				}
				return `${code}default: {\n${of_nan}}\n}\n`;
			}
			default: {
				// a pipe, or an action that makes a value, alone
				if (may_change(schema)) return emit_out(schema, v, key, bail, true)[0];
				const steps = steps_of(schema);
				const starts_optional = kind_of(steps[0]!) === 'optional';
				const code = steps
					.map((step, i) =>
						emit(step, v, i || starts_optional ? null : key_for(key, steps[0]!), bail)
					)
					.join('');
				// as the entry itself, a pipe that starts with an `optional` runs no step for a missing key
				return starts_optional && key?.entry
					? `if (${key.key} in ${key.object}) {\n${code}}\n`
					: code;
			}
		}
	};

	/** The option of each discriminator value, the last of two alike, as the library's map has it. */
	const options_of = (def: any): Map<unknown, AnySchema> => {
		const by_value: Map<unknown, AnySchema> = new Map();
		for (const option of def.options) by_value.set(option.def[def.key].def, option);
		return by_value;
	};

	/**
	 * Whether a valid output of `schema` is known to never be `undefined`, so a copy writes its key
	 * without a test. `false` is always safe.
	 */
	const is_definite = (schema: AnySchema): boolean => {
		const kind = kind_of(schema);
		const def: any = schema.def;
		return (
			/^(string|number|boolean|bigint|array|tagged_union)$|object|record/.test(kind) ||
			(kind === 'literal' && def !== undefined) ||
			(kind === 'literals' && !def.includes(undefined)) ||
			(kind === 'pipe' && !may_change(schema) && is_definite(def[0])) ||
			(kind === 'with_default' && def.value !== undefined && is_definite(def.schema))
		);
	};

	const emit_handoff = (
		schema: AnySchema,
		v: string,
		key: Key | null,
		bail: string
	): [code: string, out: string] => {
		const o = fresh();
		emitting = schema;
		return [
			`const ${o} = handoff(${capture(schema)}, ${v}, ${context}${key_args(key, true)});\nif (${o} === FAIL) ${bail}\n`,
			o
		];
	};

	/**
	 * How many of a pipe's steps a guard runs, whose output nothing reads: all but the
	 * `to_lower_case` steps it ends with, where a `string` step before them makes the value a string
	 * and only a `to_lower_case` changes it after. Elsewhere the library's `run` throws where the
	 * value is no string, so the step is kept.
	 */
	const unread_lower_case = (steps: Array<AnySchema>): number => {
		let ran = steps.length;
		while (ran && kind_of(steps[ran - 1]!) === 'to_lower_case') ran--;
		for (let i = ran; i--;) {
			const kind = kind_of(steps[i]!);
			if (kind === 'string') return ran;
			if (kind !== 'to_lower_case' && may_change(steps[i]!)) break;
		}
		return steps.length;
	};

	/**
	 * The parse: statements that run `bail` where `v` fails `schema`, and the variable they leave its
	 * output in. That variable is `v` where nothing under the schema can change a value, and the
	 * statements are then the guard's. Elsewhere a container is copied only where the output has to
	 * differ, as the library copies.
	 *
	 * @param discard - whether nothing reads the output, as in a guard, which can then skip steps of a pipe by `unread_lower_case`
	 */
	const emit_out = (
		schema: AnySchema,
		v: string,
		key: Key | null,
		bail: string,
		discard = false
	): [code: string, out: string] => {
		if (!may_change(schema)) return [emit(schema, v, key, bail), v];
		const kind = kind_of(schema);
		const def: any = schema.def;
		const o = fresh();
		const called = (target: AnySchema): [string, string] => [
			`const ${o} = ${call_of(target, v, key, true)};\nif (${o} === FAIL) ${bail}\n`,
			o
		];
		if (is_called(schema)) return called(schema);
		switch (kind) {
			case 'optional':
			case 'nullable': {
				const [code, out] = emit_out(
					def.schema,
					v,
					kind === 'optional' ? null : key_for(key, def.schema),
					bail
				);
				return [
					`let ${o} = ${v};\nif (${v} !== ${kind === 'optional' ? 'undefined' : 'null'}) {\n${code}${o} = ${out};\n}\n`,
					o
				];
			}
			case 'with_default':
			case 'with_default_fn': {
				const [code, out] = emit_out(def.schema, v, null, bail);
				emitting = schema;
				// the value as it is, the same on every parse, or what `make` gives this one
				const filled = kind === 'with_default' ? literal(def.value) : `${capture(def.make)}()`;
				return [
					`let ${o};\nif (${v} === undefined) ${o} = ${filled};\nelse {\n${code}${o} = ${out};\n}\n`,
					o
				];
			}
			case 'lazy':
				return called(target_of(schema));
			case 'object':
			case 'loose_object':
			case 'strip_object':
				return emit_object_out(schema, v, bail, false);
			case 'array': {
				const i = fresh();
				const n = fresh();
				const e = fresh();
				const [code, out] = emit_out(def, e, null, bail);
				// one `slice` of the whole length at the first item that changed
				return [
					`if (!Array.isArray(${v})) ${bail}\nlet ${o} = ${v};\n` +
						`for (let ${i} = 0, ${n} = ${v}.length; ${i} < ${n}; ${i}++) {\nconst ${e} = ${v}[${i}];\n${code}` +
						`if (${o} !== ${v}) ${o}[${i}] = ${out};\nelse if (!Object.is(${out}, ${e})) {\n${o} = ${v}.slice(0, ${n});\n${o}[${i}] = ${out};\n}\n}\n`,
					o
				];
			}
			case 'record': {
				const k = fresh();
				const j = fresh();
				const e = fresh();
				const [code, out] = emit_out(def, e, null, bail);
				// an own `__proto__` key is validated and left out, which starts a copy
				return [
					`if (${not_object(v)}) ${bail}\nlet ${o} = ${v};\n` +
						`for (const ${k} in ${v}) {\nif (!Object.hasOwn(${v}, ${k})) continue;\nconst ${e} = ${v}[${k}];\n${code}` +
						`if (${o} !== ${v}) {\nif (${k} !== "__proto__") ${o}[${k}] = ${out};\n} else if (${k} === "__proto__" || !Object.is(${out}, ${e})) {\n${o} = {};\n` +
						`for (const ${j} in ${v}) {\nif (${j} === ${k}) break;\nif (Object.hasOwn(${v}, ${j}) && ${j} !== "__proto__") ${o}[${j}] = ${v}[${j}];\n}\n` +
						`if (${k} !== "__proto__") ${o}[${k}] = ${out};\n}\n}\n`,
					o
				];
			}
			case 'tagged_union': {
				const d = fresh();
				let code = `if (${not_object(v)}) ${bail}\nlet ${o};\nconst ${d} = ${read(v, def.key)};\nswitch (${d}) {\n`;
				let of_nan = `${bail}\n`;
				for (const [value, option] of options_of(def)) {
					// as the guard's: before the body, for the tagged union's own path
					emitting = schema;
					const of_value = literal(value);
					const [body, out] = emit_object_out(option, v, bail, true);
					// eslint-disable-next-line no-self-compare
					if (value !== value) of_nan = `if (${d} === ${d}) ${bail}\n${body}${o} = ${out};\n`;
					else code += `case ${of_value}: {\n${body}${o} = ${out};\nbreak;\n}\n`;
				}
				return [`${code}default: {\n${of_nan}}\n}\n`, o];
			}
			case 'union': {
				// The first option that matches gives the output. Left to the
				// interpreter: a `memo_union`, whose memo of outputs is the library's,
				// and a union whose options are handed the object and the key, which
				// the library may try again without them where a later option fills
				// a missing key in
				if (memos.has(schema) || key_for(key, ...def)) {
					return emit_handoff(schema, v, key, bail);
				}
				const done = fresh();
				// A subtree run in place under an option is probed, as the library
				// probes a union's options. Where every option fails, what follows is
				// an option of a union around this one, still probed, or the parse's end
				const was = fresh();
				const probes = shares_context && output;
				let code = `let ${o};\n${probes ? `const ${was} = ${context}.probe;\nctx.probe = true;\n` : ''}${done}: {\n`;
				for (const option of def) {
					const miss = fresh();
					const [of_option, out] = emit_out(option, v, null, `break ${miss};`);
					code += `${miss}: {\n${of_option}${o} = ${out};\nbreak ${done};\n}\n`;
				}
				return [`${code}${bail}\n}\n${probes ? `ctx.probe = ${was};\n` : ''}`, o];
			}
			case 'pipe':
			case 'to_lower_case':
			case 'to_integer':
			case 'transform': {
				const steps = steps_of(schema);
				const starts_optional = kind === 'pipe' && kind_of(steps[0]!) === 'optional';
				const ran = discard ? unread_lower_case(steps) : steps.length;
				let code = '';
				let current = v;
				steps.forEach((step, i) => {
					if (i >= ran) return;
					const t = fresh();
					const of_step = kind_of(step);
					emitting = step;
					if (of_step === 'to_lower_case') code += `const ${t} = ${current}.toLowerCase();\n`;
					else if (of_step === 'transform') {
						code += `const ${t} = ${capture(step.def)}(${current});\n`;
					} else if (of_step === 'to_integer') {
						code += `const ${t} = handoff(${capture(step)}, ${current}, P);\nif (${t} === FAIL) ${bail}\n`;
					} else {
						const [of_it, out] = emit_out(
							step,
							current,
							i || starts_optional ? null : key_for(key, steps[0]!),
							bail
						);
						code += of_it;
						current = out;
						return;
					}
					current = t;
				});
				// as the entry itself, a pipe that starts with an `optional` runs no step for
				// a missing key and gives `undefined` for it
				return starts_optional && key?.entry
					? [`let ${o};\nif (${key.key} in ${key.object}) {\n${code}${o} = ${current};\n}\n`, o]
					: [code, current];
			}
			default:
				// a `keyed_record`, an `object_with_rest`, and a schema run in place
				return emit_handoff(schema, v, key, bail);
		}
	};

	/**
	 * An object schema's output: `v`, or a copy where an entry's output differs from what was read or
	 * a key is to be dropped. A copy has the schema's keys in its order, each written from the output
	 * its entry gave, a key the input lacks left out unless its entry gave a value. Then for a
	 * `loose_object` it has the input's other own keys in their order, but `__proto__`.
	 *
	 * @param is_object - whether `v` is already known to be an object
	 */
	const emit_object_out = (
		schema: AnySchema,
		v: string,
		bail: string,
		is_object: boolean
	): [code: string, out: string] => {
		if (!may_change(schema)) return [emit_object(schema, v, bail, is_object), v];
		const kind = kind_of(schema);
		const def: Record<string, AnySchema> = schema.def;
		const all_names = Object.keys(def);
		// by entry: the variable it was read to, and the one its output is in.
		// Maps, as an entry may be named anything, `__proto__` too
		const read_of: Map<string, string> = new Map();
		const out_of: Map<string, string> = new Map();
		let code = is_object ? '' : `if (${not_object(v)}) ${bail}\n`;
		for (const name of all_names) {
			const e = fresh();
			const [of_entry, out] = emit_out(
				def[name]!,
				e,
				{ object: v, key: quote(name), entry: true },
				bail
			);
			code += `const ${e} = ${read(v, name)};\n${of_entry}`;
			read_of.set(name, e);
			out_of.set(name, out);
		}
		const k = fresh();
		if (kind === 'object') code += `for (const ${k} in ${v}) if (${unknown_key(k, def)}) ${bail}\n`;
		const o = fresh();
		code += `let ${o} = ${v};\n`;
		let changed =
			all_names
				.filter((n) => out_of.get(n) !== read_of.get(n))
				.map((n) => `!Object.is(${out_of.get(n)}, ${read_of.get(n)})`)
				.join(' || ') || 'false';
		if (kind === 'strip_object') {
			// a key to drop is looked for only where no entry changed
			const dropped = fresh();
			code += `let ${dropped} = ${changed};\nif (!${dropped}) for (const ${k} in ${v}) if (${unknown_key(k, def)}) {\n${dropped} = true;\nbreak;\n}\n`;
			changed = dropped;
		}
		// one literal where every key is always written, and else an empty
		// object and a write for each key, as the library makes a copy
		const literal_form = all_names.every((n) => is_definite(def[n]!));
		code += `if (${changed}) {\n${o} = { ${literal_form ? all_names.map((n) => `${quote(n)}: ${out_of.get(n)}`).join(', ') : ''} };\n`;
		if (!literal_form) {
			for (const n of all_names) {
				const write = `${o}[${quote(n)}] = ${out_of.get(n)};\n`;
				code += is_definite(def[n]!)
					? write
					: `if (${out_of.get(n)} !== undefined || ${quote(n)} in ${v}) ${write}`;
			}
		}
		if (kind === 'loose_object') {
			code += `for (const ${k} in ${v}) if (${unknown_key(k, def)} && Object.hasOwn(${v}, ${k}) && ${k} !== "__proto__") ${o}[${k}] = ${v}[${k}];\n`;
		}
		return [`${code}}\n`, o];
	};

	let main: string;
	// where an input or a chain of schemas can nest compiled calls deep, the root catches any
	// `RangeError`, or Firefox's `InternalError`, and the interpreter answers, or
	// throws its own: a schema with a lazy, a `memo_union`, or a schema of a kind
	// the compiler has no code for, or one of enough schemas that some may be
	// deeper than `visit` counted
	const deep = targets.size > 0 || shares_context || all.length > COMPILE_MAX_DEPTH;
	if (output) {
		const [code, out] = emit_out(root, 'v', null, deep ? 'break X;' : 'return fallback(v);');
		main = `${deep ? 'X: {\n' : ''}${code}return { ok: true, value: ${out} };\n${deep ? '}\n' : ''}`;
	} else {
		main = `${emit(root, 'v', null, 'return false;')}return true;\n`;
	}
	// The state of a call is this call's own: what it was is kept as the root
	// is entered and put back as it is left, a throw included, so a call made
	// from a `check` this one is running leaves this one's state as it was.
	// Emitted only for a schema that has such state. A written module has no
	// interpreter to ask, and no catch
	const catches = deep && !write;
	if (catches || state.length) {
		const saved = state.map(() => fresh());
		const error = fresh();
		main =
			(state.length
				? `const ${state.map(([name], i) => `${saved[i]} = ${name}`).join(', ')};\n`
				: '') +
			state.map(([name, initial]) => `${name} = ${initial};\n`).join('') +
			`try {\n${main}}` +
			(catches
				? ` catch (${error}) {\nif (!(${error} instanceof RangeError || (typeof InternalError === 'function' && ${error} instanceof InternalError))) throw ${error};\n}`
				: '') +
			(state.length
				? ` finally {\n${state.map(([name], i) => `${name} = ${saved[i]};\n`).join('')}}`
				: '') +
			(catches ? `\nreturn fallback(v);\n` : '\n');
	}
	const rest =
		state.map(([name, initial]) => `let ${name} = ${initial};\n`).join('') +
		fns.map((fn) => fn + '\n').join('');
	return {
		body:
			[...captures.values()].map((i) => `const c${i} = c[${i}];\n`).join('') +
			rest +
			`return function (v) {\n${main}};\n`,
		captures: [...captures.keys()],
		rest,
		main
	};
};

/**
 * The function of `source`, or `undefined` where the environment refuses to make one from text,
 * which is an `EvalError`.
 */
const to_function = (source: CompiledSource, fallback: (value: unknown) => unknown): any => {
	try {
		// eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
		return new Function('c', 'handoff', 'P', 'FAIL', 'fallback', source.body)(
			source.captures,
			handoff,
			PROBE,
			FAIL,
			fallback
		);
	} catch (error) {
		if (error instanceof EvalError) return undefined;
		throw error;
	}
};

/**
 * Compiles `schema` to a guard, a function that answers as `is(schema, value)` does. Nothing is
 * kept on the schema and each call compiles again, so call it once for a schema and keep the guard.
 *
 * It calls the function of every `lazy` it reaches, so the schemas those refer to must be defined
 * by then.
 *
 * Where `new Function` is refused, as under a content security policy without `unsafe-eval`, the
 * guard returned calls `is`.
 *
 * `docs/design.md` §Compiling has what may differ from `is`, such as how often a `check` runs.
 *
 * @throws Error saying where in the schema. It throws on a recursive `union` or `pipe` it can't tell is safe from time exponential in an input's depth, with what to write instead. It throws on a schema past `COMPILE_MAX_DEPTH`, and where `schema` or what a `lazy`'s function returns is not a schema.
 * @example
 * ```ts
 * const User = s.object({name: s.string, tags: s.array(s.string)});
 * const is_user = compile_guard(User);
 * is_user({name: 'Ada', tags: []}); // => true
 * is_user({name: 'Ada'}); // => false
 * ```
 */
// @__NO_SIDE_EFFECTS__
export const compile_guard = <T extends Schema>(
	schema: T
): ((value: unknown) => value is InferInput<T>) => {
	const fallback = (value: unknown): value is InferInput<T> => is(schema, value);
	return to_function(to_source(schema, false), fallback) ?? fallback;
};

/**
 * Compiles `schema` to a parse, a function that returns what `parse(schema, value)` does: the same
 * issues, or an equal output, which is `value` itself where `parse` gives `value` itself. As
 * `compile_guard` does, each call compiles again, and calls the function of every `lazy` it
 * reaches.
 *
 * On an input that fails, the function calls `parse` for the issues. So a `check`, a `transform`,
 * or the `make` of a `with_default_fn` that ran before the failure runs again. Where `new Function`
 * is refused, it calls `parse` for every input.
 *
 * `docs/design.md` §Compiling has what else may differ from `parse`, such as how often it reads an
 * input's getters.
 *
 * @throws Error on all that `compile_guard` throws on
 * @example
 * ```ts
 * const Settings = s.object({theme: s.with_default(s.string, 'dark')});
 * const parse_settings = compile_parse(Settings);
 * parse_settings({}); // => {ok: true, value: {theme: 'dark'}}
 * parse_settings({theme: 1}); // => {ok: false, issues: [...]}
 * ```
 */
// @__NO_SIDE_EFFECTS__
export const compile_parse = <T extends Schema>(
	schema: T
): ((value: unknown) => SchemaResult<Infer<T>>) => {
	const fallback = (value: unknown): SchemaResult<Infer<T>> => parse(schema, value);
	return to_function(to_source(schema, true), fallback) ?? fallback;
};

/**
 * Writes `schema` as the text of an ES module that exports a guard, for a build to write to a file.
 * The guard answers as `is(schema, value)` does, with no `new Function`. The module imports the
 * library only where the schema holds a `uuid`, an `iso_datetime`, or a `to_integer`.
 *
 * Unlike a guard of `compile_guard`, it has no interpreter to fall back on. On input nested too
 * deep for the stack it throws, and for a recursive schema whose object has many entries, that can
 * be at a depth where `is` answers.
 *
 * The text is JS that starts with a `@ts-nocheck` comment and an `eslint-disable` one, so it can be
 * written to a TypeScript file as it is. The guard returns a plain `boolean`. For a type predicate,
 * cast it where it is imported, to `(value: unknown) => value is InferInput<typeof User>`.
 *
 * @param name - the name the guard is exported as, an identifier in ASCII. A reserved word works, `default` makes it the default export, and `then` is refused
 * @param library - the specifier the module imports the library from
 * @throws Error on what can't be written as text, such as a `check`, a `transform`, a `with_default_fn`, or a kind defined outside the library, on a `name` that is refused, and on all that `compile_guard` throws on
 * @example
 * ```ts
 * const User = s.object({name: s.string, tags: s.array(s.string)});
 * to_guard_source(User, 'is_user'); // => a module that ends in `export { _ as is_user };`
 * ```
 */
// @__NO_SIDE_EFFECTS__
export const to_guard_source = (
	schema: Schema,
	name: string,
	library: string = '@fuzdev/fuz_schema/schema.js'
): string => {
	if (typeof name !== 'string' || !/^[A-Za-z_$][\w$]*$/.test(name)) {
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-conversion
		throw Error(`cannot write a guard named ${quote(String(name))}: not an identifier`);
	}
	if (name === 'then') {
		throw Error(
			'cannot write a guard named "then": the module would be a thenable, which a dynamic import never settles'
		);
	}
	if (typeof library !== 'string') {
		throw Error(`cannot import the format actions from ${quote(String(library))}: not a string`);
	}
	const imports: Set<string> = new Set();
	/** What each captured value is written as, in the order the code numbers them. */
	const texts: Array<string> = [];
	const { rest, main } = to_source(schema, false, (value, kind, text, at, path) => {
		let written = text;
		// an action of the library is the library's, by its kind and `def`
		if (/^(uuid|iso_datetime|to_integer)$/.test(kind)) {
			imports.add(kind);
			written =
				kind === 'to_integer'
					? `to_integer({ unsigned: ${!!value.def.unsigned}, trim: ${!!value.def.trim} })`
					: kind;
		} else if (
			at === 'regex' &&
			value instanceof RegExp &&
			Object.getPrototypeOf(value) === RegExp.prototype &&
			Reflect.ownKeys(value).length < 2
		) {
			// a `regex`'s pattern and no more: one with a prototype or a property
			// of its own can test as its pattern alone doesn't. It is read through
			// its own `source` and `flags`, so a `Proxy` is written as it says
			written = `new RegExp(${quote(value.source)}, ${quote(value.flags)})`;
		}
		if (written === undefined) {
			throw Error(
				`cannot write \`${at}\` at ${path}: it is run by a function, or holds a value, that can't be written as source` +
					// a default no step after it reads is never written
					(at === 'with_default'
						? ', a default a later step is given: put the default outside the `pipe`, as `with_default(pipe(schema, ...steps), value)`'
						: '')
			);
		}
		texts.push(written);
	});
	return (
		'// @ts-nocheck\n/* eslint-disable */\n' +
		(imports.size ? `import { ${[...imports].join(', ')} } from ${quote(library)};\n` : '') +
		((rest + main).includes('FAIL') ? 'const FAIL = {};\n' : '') +
		// the action's `run`, called as `handoff` calls it: one probing context,
		// and the value of a failure
		(imports.size
			? 'const P = { issues: undefined, fails: 0, probe: true };\n' +
				'const handoff = (schema, value) => {\nconst fails = P.fails;\nconst output = schema.run(value, P);\n' +
				'if (P.fails === fails) return output;\nP.fails = fails;\nreturn FAIL;\n};\n'
			: '') +
		texts.map((text, i) => `const c${i} = ${text};\n`).join('') +
		rest +
		// `_` alone is no name the emitter makes, and `name` is only what it is exported as
		`function _(v) {\n${main}}\nexport { _ as ${name} };\n`
	);
};

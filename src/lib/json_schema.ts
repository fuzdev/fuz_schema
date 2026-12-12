/**
 * Writes a schema as JSON Schema, draft 2020-12, in the shapes zod's
 * `toJSONSchema` writes where the two libraries express the same schema.
 *
 * What a schema does that JSON Schema can't say is unrepresentable: a
 * `bigint`, a `check`, a `transform` on the output side, a `literal` of
 * `undefined`, a `bigint`, or a number past the finite ones, an action outside
 * a `pipe` or of another type than its step, a step after a `transform` on
 * the input side, a step but a `uuid` after a `to_lower_case` on the input
 * side and before one on the output side, a step that asserts something of
 * the string before a `to_integer` on the output side, a `regex` with flags
 * beyond `d` and `u` or whose source is no pattern under `u` or means
 * something else there, a bound that isn't finite, a length that isn't whole,
 * a default that isn't JSON, a `tagged_union` option whose discriminator is no
 * `literal` entry, and a kind defined outside the library.
 * By default it throws, naming the kind and where in the document, and with
 * `unrepresentable: 'any'` it writes `{}` there, or leaves the keyword out, or
 * keeps the `tagged_union` option, under `anyOf`.
 * Some things are refused in both modes, as they are the schema's author's
 * mistakes: an entry named like a member of `Object.prototype`, a schema that
 * comes back to itself without reading into the value, metadata that isn't
 * JSON, and a metadata key that is a keyword of JSON Schema other than an
 * annotation.
 *
 * It is a module of its own, so a bundle that writes no JSON Schema carries
 * none of it. It reads schemas and makes none, and calls nothing but a
 * `lazy`'s function, once each.
 *
 * @module
 */

import { is_schema, type AnySchema, type SchemaNode } from './schema.ts';
import { get_meta } from './meta.ts';
import { SCHEMA_JSON_REFUSED_KEYS } from './schema_json.ts';

/** The values of the keyword `type`. */
export type JsonSchemaType =
	'string' | 'number' | 'integer' | 'boolean' | 'null' | 'object' | 'array';

/**
 * A JSON Schema document or subschema, typed by the keywords `to_json_schema`
 * writes. Metadata adds any other key.
 */
export interface JsonSchema {
	$schema?: string;
	$ref?: string;
	$defs?: Record<string, JsonSchema>;
	type?: JsonSchemaType | Array<JsonSchemaType>;
	const?: unknown;
	enum?: Array<unknown>;
	not?: JsonSchema;
	anyOf?: Array<JsonSchema>;
	oneOf?: Array<JsonSchema>;
	allOf?: Array<JsonSchema>;
	properties?: Record<string, JsonSchema>;
	required?: Array<string>;
	additionalProperties?: JsonSchema | false;
	propertyNames?: JsonSchema;
	items?: JsonSchema;
	minLength?: number;
	maxLength?: number;
	minItems?: number;
	maxItems?: number;
	minimum?: number;
	maximum?: number;
	format?: string;
	pattern?: string;
	default?: unknown;
	[key: string]: unknown;
}

/** Options of `to_json_schema`. */
export interface JsonSchemaOptions {
	/**
	 * Which side of a parse to describe: `'output'`, what it returns, or
	 * `'input'`, what it accepts. They differ where a default fills a key in,
	 * which is required of the output and optional in the input, where
	 * `strip_object` drops unknown keys, where a `transform` runs, which has
	 * no output to write and whose input is the steps before it, where a
	 * `to_lower_case` runs, whose steps before it are of the input and those
	 * after it of the output, and where a `to_integer` reads a string, an
	 * `integer` of the output and a `pattern` of the input.
	 *
	 * @default 'output'
	 */
	io?: 'input' | 'output';
	/**
	 * What to do with what JSON Schema can't say: `'throw'`, or `'any'`, which
	 * writes `{}` for it, or leaves out the keyword for a step of a `pipe`.
	 *
	 * @default 'throw'
	 */
	unrepresentable?: 'throw' | 'any';
}

// the grammars of `uuid` and `iso_datetime`, which a test holds to
// `docs/formats.md` and to the source of `schema.ts`
const UUID_PATTERN =
	/^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|[fF]{8}-[fF]{4}-[fF]{4}-[fF]{4}-[fF]{12})$/
		.source;
const ISO_DATETIME_PATTERN =
	/^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?Z$/
		.source;

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

// Unicode `White_Space`, written out, as a validator's `\s` is its engine's
const WHITE_SPACE =
	'[\\t-\\r \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]*';

// pushes to `out` the alternatives of the digit strings from `lo` to `hi`,
// both of one length, each after `before` and the digits they share
const span = (lo: string, hi: string, before: string, out: Array<string>): void => {
	let p = 0;
	while (lo[p] !== undefined && lo[p] === hi[p]) p++;
	const prefix = before + lo.slice(0, p);
	const n = lo.length - p - 1;
	if (n < 0) return void out.push(prefix);
	let a = +lo[p]!;
	let b = +hi[p]!;
	const low = lo.slice(p + 1);
	const high = hi.slice(p + 1);
	// a digit whose rest is of every digit string is one of a class
	if (/[1-9]/.test(low)) span(low, '9'.repeat(n), prefix + a++, out);
	const top = /[0-8]/.test(high);
	if (top) b--;
	if (a <= b) out.push(prefix + (a === b ? a : a || b < 9 ? `[${a}-${b}]` : '\\d') + digits(n, n));
	if (top) span('0'.repeat(n), high, prefix + (b + 1), out);
};

// from `m` to `n` digits
const digits = (m: number, n: number): string =>
	n ? `\\d${m < n ? `{${m},${n}}` : n > 1 ? `{${n}}` : ''}` : '';

// the alternatives of the decimal of every integer from `lo` to `hi`, with no
// leading zero, `0 <= lo <= hi`: of `lo`'s length unless it is a power of
// ten, of every length from there to the one before `hi`'s, and of `hi`'s
const range = (lo: number, hi: number): string => {
	const a = String(lo);
	const b = String(hi);
	const out: Array<string> = [];
	let m = a.length;
	if (m === b.length) span(a, b, '', out);
	else {
		if (lo !== 10 ** (m - 1)) span(a, '9'.repeat(m), '', out);
		else m--;
		if (b.length > m + 1) out.push('[1-9]' + digits(m, b.length - 2));
		span('1' + '0'.repeat(b.length - 1), b, '', out);
	}
	return out.join('|');
};

// what a run can do with the `undefined` of a missing key, as bits of a set
const REFUSES = 1;
const LEAVES_OUT = 2;
const FILLS = 4;

// read at an index by `lastIndex`: what follows a `\` that means something else
// under `u`, and an `(` that opens a group folding case
const ESCAPE_ELSE = /[upP]\{|u[dD][89a-fA-F]/y;
const GROUP_I = /\(\?[ms]*i/y;

/**
 * Whether a regex source that compiles with and without the flag `u` matches
 * other strings under it, beyond the astral characters each reads otherwise:
 * a `\u{`, `\p{`, or `\P{`, in a class or out of one, is a code point or a
 * property under `u` and letters and a quantifier or braces without it, an
 * `(?i:` group folds case by Unicode's tables under `u` only, where `k` also
 * matches the Kelvin sign, and a surrogate, written or escaped, can be half of
 * an astral character, which under `u` a quantifier or a range takes whole.
 */
const reads_else_under_u = (source: string): boolean => {
	let in_class = false;
	for (let i = 0; i < source.length; i++) {
		const c = source[i]!;
		if (c >= '\uD800' && c <= '\uDFFF') return true;
		if (c === '\\') {
			ESCAPE_ELSE.lastIndex = ++i;
			if (ESCAPE_ELSE.test(source)) return true;
		} else if (in_class) {
			in_class = c !== ']';
		} else if (c === '[') {
			in_class = true;
		} else if (c === '(') {
			GROUP_I.lastIndex = i;
			if (GROUP_I.test(source)) return true;
		}
	}
	return false;
};

/** A key as a reference token of a JSON Pointer. */
const token = (key: string): string => key.replaceAll('~', '~0').replaceAll('/', '~1');

/** Why `value` is not JSON, when it is not. */
const json_refusal = (value: unknown, open: Set<unknown> = new Set()): string | undefined => {
	if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
	if (typeof value === 'number')
		return Number.isFinite(value) ? undefined : 'a number past the finite ones';
	if (typeof value !== 'object')
		return value === undefined ? 'an `undefined`' : `a ${typeof value}`;
	if (open.has(value)) return 'a value that holds itself';
	const proto = Object.getPrototypeOf(value);
	const array = Array.isArray(value);
	if (!array && proto !== Object.prototype && proto !== null) return 'an object that is not plain';
	open.add(value);
	const keys = Object.keys(value);
	// a hole reads as `undefined`, and a key that isn't an item is dropped
	if (array && (keys.length !== value.length || keys.some((k, i) => k !== String(i)))) {
		return 'an array with a hole, or a key that is not an item';
	}
	for (const key of keys) {
		const v = (value as Record<string, unknown>)[key];
		const refusal = v === undefined ? 'an `undefined`' : json_refusal(v, open);
		if (refusal) return refusal;
	}
	open.delete(value);
	return undefined;
};

/** Whether `s` is a `literal` the emitter writes as a `const`. */
const json_literal = (s: SchemaNode | undefined): boolean => {
	if (s?.kind !== 'literal') return false;
	const v = s.def;
	return (
		v === null ||
		typeof v === 'string' ||
		typeof v === 'boolean' ||
		(typeof v === 'number' && Number.isFinite(v))
	);
};

// whether two options of a `tagged_union` have one discriminator, as its `Map` reads them
const same_discriminator = (a: SchemaNode, b: SchemaNode, key: string): boolean => {
	const x = (a.def as Record<string, SchemaNode>)[key]?.def;
	const y = (b.def as Record<string, SchemaNode>)[key]?.def;
	// eslint-disable-next-line no-self-compare
	return x === y || (x !== x && y !== y);
};

type Node = JsonSchema;

// the keys of `JsonSchema` that aren't its index signature
type WrittenKey = keyof { [K in keyof JsonSchema as string extends K ? never : K]: 0 };

/**
 * The keywords of JSON Schema that metadata can't write, in either mode: each
 * that asserts, applies a subschema, or is the document's structure, in draft
 * 2020-12, and those of an older draft or OpenAPI that some validators still apply
 * in a 2020-12 document, as each changes what the document accepts.
 * Annotations, such as `title`, `description`, `examples`, and `default`, and
 * every other key are copied. Every keyword this module writes is one, but
 * `default`.
 */
const KEYWORDS = {
	$schema: 1,
	$id: 1,
	$ref: 1,
	$defs: 1,
	$anchor: 1,
	$dynamicRef: 1,
	$dynamicAnchor: 1,
	$vocabulary: 1,
	$recursiveRef: 1,
	$recursiveAnchor: 1,
	type: 1,
	enum: 1,
	const: 1,
	not: 1,
	anyOf: 1,
	oneOf: 1,
	allOf: 1,
	if: 1,
	then: 1,
	else: 1,
	properties: 1,
	required: 1,
	additionalProperties: 1,
	propertyNames: 1,
	patternProperties: 1,
	dependentRequired: 1,
	dependentSchemas: 1,
	dependencies: 1,
	unevaluatedProperties: 1,
	minProperties: 1,
	maxProperties: 1,
	items: 1,
	prefixItems: 1,
	additionalItems: 1,
	unevaluatedItems: 1,
	contains: 1,
	minContains: 1,
	maxContains: 1,
	minItems: 1,
	maxItems: 1,
	uniqueItems: 1,
	minLength: 1,
	maxLength: 1,
	pattern: 1,
	format: 1,
	minimum: 1,
	maximum: 1,
	exclusiveMinimum: 1,
	exclusiveMaximum: 1,
	multipleOf: 1,
	// OpenAPI's, which validators such as Ajv apply beside `type`
	nullable: 1
} satisfies Record<Exclude<WrittenKey, 'default'>, 1> & Record<string, 1>;

// sets an own key, a `__proto__` one included, which an assignment would make the prototype
const put = (node: Node, key: string, value: unknown): void => {
	Object.defineProperty(node, key, { value, enumerable: true, writable: true, configurable: true });
};

/**
 * Writes `schema` as a JSON Schema document, with `$schema` naming draft
 * 2020-12.
 *
 * - An object schema is `{type: 'object', properties, required}`: `object`
 *   closes it with `additionalProperties: false`, `strip_object` too on the
 *   output side, `loose_object` writes `{}` there, and `object_with_rest`
 *   its `rest`. A key is optional where the parse can do without it: on the
 *   input side where a missing key passes, and on the output side where the
 *   parse can leave it out, read as the library runs the entry on a missing
 *   key, through a `nullable`, a `lazy`, a `pipe` and its steps, and a
 *   `union`'s options in the order it tries them.
 * - A `record` is `{type: 'object', propertyNames, additionalProperties}`, and
 *   a `keyed_record` the same with its key schema's node as `propertyNames`.
 * - A `nullable` and a `union` are `anyOf`, folded into a `type` array where
 *   every option is a bare `type`, and a `tagged_union` is `oneOf` of the options
 *   it can pick, or `anyOf` where a discriminator is written as other than a
 *   `const`.
 * - The actions of a `pipe` are keywords of its first schema's node: lengths,
 *   bounds, `integer`, formats, and patterns, the tightest bound winning. A
 *   `to_lower_case` writes none, and the keyword of a step that reads another
 *   string than the document's, after it on the input side or before it on
 *   the output side, is unrepresentable, but a `uuid`'s, which holds of both.
 * - A `to_integer` is an `integer` within the bounds after it on the output
 *   side, with nothing of the string, its metadata included, and on the input
 *   side a `pattern` of exactly the strings it reads within them, `not: {}`
 *   where none is. On the output side a step before it
 *   that asserts something of the string is unrepresentable, as the output
 *   can't be narrowed by it, and on the input side its default is left out,
 *   as for a `transform`.
 * - A `with_default` writes `default`, unless its schema transforms on the
 *   input side. A `with_default_fn` writes none, as its `make` is never called,
 *   and drops one of the schema it holds.
 * - A `lazy` is written in place, unless the schema comes back to itself, when
 *   it is in `$defs` and referred to, or is `#` when it is the root.
 * - The metadata of every layer is copied into the node it is written in,
 *   the outer layer winning, a `with_default`'s `default` included, and
 *   `undefined` clearing a key. A key that is a keyword of JSON Schema, but
 *   an annotation, is refused, as it would change what the document accepts.
 *
 * @param schema - the schema to write
 * @param options - which side of a parse, and what to do with what can't be written
 * @throws Error naming the kind and the place in the document of what can't be written, or is refused
 */
export const to_json_schema = (schema: AnySchema, options?: JsonSchemaOptions): JsonSchema => {
	const input = options?.io === 'input';
	const any = options?.unrepresentable === 'any';
	// what each schema object was written as, the ones being written, the
	// order they were first met in, and the ones that came back to themselves
	const done: Map<SchemaNode, Node> = new Map();
	const open: Set<SchemaNode> = new Set();
	const order: Array<SchemaNode> = [];
	const recursive: Set<SchemaNode> = new Set();
	// the object each `$ref` holds until the end, and the schema it is of
	const markers: Map<SchemaNode, object> = new Map();
	// what each `lazy`'s function returned, which is called once
	const targets: Map<unknown, unknown> = new Map();
	// the schemas being written for the value the innermost open one is for,
	// which reading into the value starts again
	let chain: Set<SchemaNode> = new Set();
	const root = schema as SchemaNode;

	const error = (kind: string, path: string, reason: string): never => {
		throw Error(`cannot express \`${kind}\` at ${path}: ${reason}`);
	};
	// returns only with `unrepresentable: 'any'`
	const unrepresentable = (kind: string, path: string, reason: string): void => {
		if (!any) error(kind, path, reason);
	};

	// a copy of `node`, which may be another's
	const copy = (node: Node): Node => {
		const c: Node = {};
		for (const key of Object.keys(node)) put(c, key, node[key]);
		return c;
	};

	// copies the metadata of `s` into `node`, over what inner layers wrote,
	// and a `default` over the keyword, as zod does
	const with_meta = (inner: Node, s: SchemaNode, path: string): Node => {
		const m = get_meta(s);
		if (!m) return inner;
		const node = copy(inner);
		const drop = input && transforms(s);
		for (const key of Object.keys(m)) {
			const value: unknown = (m as Record<string, unknown>)[key];
			if (Object.hasOwn(KEYWORDS, key)) {
				error(s.kind, path, `the metadata key ${JSON.stringify(key)} is a keyword of JSON Schema`);
			}
			if (value === undefined) {
				Reflect.deleteProperty(node, key);
				continue;
			}
			const refusal = json_refusal(value);
			if (refusal) error(s.kind, path, `the metadata ${JSON.stringify(key)} holds ${refusal}`);
			// as zod does, the input of a transform has no output's examples or default
			if (drop && (key === 'examples' || key === 'default')) continue;
			put(node, key, value);
		}
		return node;
	};

	const target = (s: SchemaNode<'lazy'>): unknown => {
		if (!targets.has(s.def)) targets.set(s.def, s.def());
		return targets.get(s.def);
	};

	// whether a parse of `s` runs a `transform`, as zod reads it, or a
	// `to_integer`, whose output is no string, so its default is of no input
	const transforms = (s: SchemaNode, seen: Set<SchemaNode> = new Set()): boolean => {
		if (!is_schema(s) || seen.has(s)) return false;
		seen.add(s);
		const t = (x: unknown): boolean => transforms(x as SchemaNode, seen);
		switch (s.kind) {
			case 'transform':
			case 'to_integer':
				return true;
			case 'optional':
			case 'nullable':
			case 'with_default':
			case 'with_default_fn':
				return t(s.def.schema);
			case 'lazy':
				return t(target(s));
			case 'array':
			case 'record':
				return t(s.def);
			case 'keyed_record':
				return t(s.def.key) || t(s.def.value);
			case 'pipe':
			case 'union':
				return s.def.some(t);
			case 'tagged_union':
				return s.def.options.some(t);
			case 'object':
			case 'loose_object':
			case 'strip_object':
				return Object.values(s.def).some(t);
			case 'object_with_rest':
				return Object.values(s.def.entries).some(t) || t(s.def.rest);
			default:
				return false;
		}
	};

	// what a run of `s` can do with the `undefined` of a missing key, a set of
	// `REFUSES`, `LEAVES_OUT` (it matches and gives `undefined`, so the key stays
	// out), and `FILLS` (it matches and gives a value). `keyed` says `s` is handed
	// the object and the key, which `unknown`, the `literal` of `undefined`, and a
	// `literals` holding `undefined` read, and `entry` the `1`, which only a `pipe`
	// that starts with an `optional` reads. Where the walk can't tell, as of what
	// a `check` says, in a `pipe` or not, it gives every outcome that can be. A
	// `transform` and a `with_default_fn` are taken to give a value, as zod
	// takes a `transform`, though either can give `undefined` and leave the key out
	const missing = (
		s: SchemaNode,
		keyed: boolean,
		entry: boolean,
		seen: Set<SchemaNode> = new Set()
	): number => {
		// a schema that comes back to itself on the same value is refused elsewhere
		if (!is_schema(s) || seen.has(s)) return REFUSES;
		seen.add(s);
		const m = (x: unknown, k: boolean = keyed, e: boolean = false): number =>
			missing(x as SchemaNode, k, e, seen);
		let outcomes: number;
		switch (s.kind) {
			case 'optional':
				outcomes = LEAVES_OUT;
				break;
			case 'with_default':
				// a default of `undefined` leaves the key out
				outcomes = s.def.value === undefined ? LEAVES_OUT : FILLS;
				break;
			case 'with_default_fn':
			case 'transform':
				outcomes = FILLS;
				break;
			case 'check':
				outcomes = REFUSES | LEAVES_OUT;
				break;
			case 'regex':
				// it converts `undefined` to the string `'undefined'`; a `lastIndex` makes it unknowable
				outcomes = /[gy]/.test(s.def.flags)
					? REFUSES | LEAVES_OUT
					: new RegExp(s.def.source, s.def.flags).test('undefined')
						? LEAVES_OUT
						: REFUSES;
				break;
			case 'unknown':
				outcomes = keyed ? REFUSES : LEAVES_OUT;
				break;
			case 'literal':
				outcomes = s.def === undefined && !keyed ? LEAVES_OUT : REFUSES;
				break;
			case 'literals':
				outcomes = s.def.includes(undefined) && !keyed ? LEAVES_OUT : REFUSES;
				break;
			case 'nullable':
				outcomes = m(s.def.schema);
				break;
			case 'lazy':
				outcomes = m(target(s));
				break;
			case 'pipe': {
				let head = s.def[0]!;
				while (head.kind === 'pipe') head = head.def[0]!;
				// as the entry, a missing key runs no step
				if (head.kind === 'optional' && keyed && entry) {
					outcomes = LEAVES_OUT;
					break;
				}
				outcomes = m(s.def[0]);
				for (let i = 1; i < s.def.length && outcomes & ~REFUSES; i++) {
					const step = s.def[i]!;
					// a step handed `undefined` does what it does with it, and one
					// handed a value can refuse it, and a `transform` replaces it
					outcomes =
						(outcomes & REFUSES) |
						(outcomes & LEAVES_OUT
							? step.kind === 'check'
								? LEAVES_OUT | REFUSES
								: m(step, false)
							: 0) |
						(outcomes & FILLS ? (step.kind === 'transform' ? FILLS : FILLS | REFUSES) : 0);
				}
				break;
			}
			case 'union':
				outcomes = union_missing(s.def, keyed, seen);
				break;
			default:
				outcomes = REFUSES;
		}
		seen.delete(s);
		return outcomes;
	};

	// a `union`'s outcomes, as its `run` in `schema.ts` tries the options: the
	// first that matches is the union's, and when it fills a missing key in,
	// each option before it that takes the object and the key is run again
	// without them, and the first of those that matches is the union's
	const union_missing = (
		options: ReadonlyArray<SchemaNode>,
		keyed: boolean,
		seen: Set<SchemaNode>
	): number => {
		// the union hands the object and the key on only when an option takes them
		const takes = (o: SchemaNode): boolean => o.run.length > 2 || o.kind === 'lazy';
		const passes = keyed && options.some(takes);
		let outcomes = 0;
		// whether every option so far can have refused, so the next is reached
		let reached = true;
		for (let i = 0; i < options.length && reached; i++) {
			const o = options[i]!;
			const own = missing(o, passes, false, seen);
			outcomes |= own & LEAVES_OUT;
			if (own & FILLS) {
				if (passes) {
					// the options before that take the object and the key, run again
					let again = true;
					for (let j = 0; j < i && again; j++) {
						if (!takes(options[j]!)) continue;
						const retried = missing(options[j]!, false, false, seen);
						outcomes |= retried & ~REFUSES;
						again = (retried & REFUSES) !== 0;
					}
					if (again) outcomes |= FILLS;
				} else {
					outcomes |= FILLS;
				}
			}
			reached = (own & REFUSES) !== 0;
		}
		return reached ? outcomes | REFUSES : outcomes;
	};

	// whether an entry of `s` lets its key be missing on this side: on the input
	// side where the parse can take it, and on the output side where the parse
	// can leave it out of what it returns
	const optional_key = (s: SchemaNode): boolean =>
		(missing(s, true, true) & (input ? LEAVES_OUT | FILLS : LEAVES_OUT)) !== 0;

	// folds `anyOf` options that are each a bare `type` into one `type`, as zod does
	// TODO: an error names the path of an option, `anyOf/N`, which the document
	// written with `unrepresentable: 'any'` folds away when the option is left bare
	const compact = (node: Node): Node => {
		const types: Array<unknown> = [];
		for (const option of node.anyOf!) {
			const keys = Object.keys(option);
			if (keys.length !== 1 || keys[0] !== 'type') return node;
			for (const t of ([] as Array<unknown>).concat(option.type)) {
				if (!types.includes(t)) types.push(t);
			}
		}
		return { type: (types.length === 1 ? types[0] : types) as JsonSchemaType };
	};

	const literals = (kind: string, values: ReadonlyArray<unknown>, path: string): Node => {
		if (!values.length) return { not: {} };
		const vals: Array<unknown> = [];
		for (const v of values) {
			if (
				v === null ||
				typeof v === 'string' ||
				typeof v === 'boolean' ||
				(typeof v === 'number' && Number.isFinite(v))
			) {
				vals.push(v);
			} else {
				unrepresentable(
					kind,
					path,
					`a literal of ${typeof v === 'number' ? String(v) : typeof v} is not JSON`
				);
			}
		}
		const types = new Set(vals.map((v) => (v === null ? 'null' : typeof v)));
		const type = (types.size === 1 ? [...types][0] : undefined) as JsonSchemaType | undefined;
		if (vals.length === 1) return { type, const: vals[0] };
		const node: Node = vals.length ? { enum: vals } : {};
		return type ? { type, ...node } : node;
	};

	const object = (
		kind: string,
		entries: Readonly<Record<string, SchemaNode>>,
		path: string,
		rest?: () => Node | false
	): Node => {
		const properties: Record<string, Node> = {};
		const required: Array<string> = [];
		for (const key of Object.keys(entries)) {
			const at = `${path}/properties/${token(key)}`;
			if (SCHEMA_JSON_REFUSED_KEYS.includes(key)) {
				error(kind, at, 'the entry is named like a member of Object.prototype');
			}
			properties[key] = into(entries[key], at);
			if (!optional_key(entries[key]!)) required.push(key);
		}
		const node: Node = { type: 'object', properties };
		if (required.length) node.required = required;
		const additional = rest?.();
		if (additional !== undefined) node.additionalProperties = additional;
		return node;
	};

	const pipe = (s: SchemaNode<'pipe'>, path: string): Node => {
		// a pipe that starts with a pipe is one pipe, whose layers' metadata comes after
		let head: unknown = s.def[0];
		let steps: Array<unknown> = s.def.slice(1);
		const layers: Array<SchemaNode> = [];
		while (is_schema(head) && head.kind === 'pipe') {
			layers.unshift(head);
			steps = [...head.def.slice(1), ...steps];
			head = head.def[0];
		}
		const base = emit(head, path);
		const kind = (head as SchemaNode).kind;
		let type =
			kind === 'string' || kind === 'uuid' || kind === 'iso_datetime'
				? 'string'
				: kind === 'number' || kind === 'integer' || kind === 'safe_integer'
					? 'number'
					: kind === 'array'
						? 'array'
						: undefined;
		let node = copy(base);
		const patterns: Array<unknown> =
			node.pattern !== undefined
				? [node.pattern]
				: node.allOf
					? node.allOf.map((p) => p.pattern)
					: [];
		delete node.pattern;
		delete node.allOf;
		// on the output side a `to_integer` starts the integer the steps after it
		// are of, and the schemas before it are of the string it was read from,
		// which only a `transform` or a `to_lower_case` after a `string` says nothing of
		const reads =
			type === 'string' ? steps.findIndex((x) => (x as SchemaNode)?.kind === 'to_integer') : -1;
		if (reads >= 0 && !input) {
			for (const step of [head, ...steps.slice(0, reads)] as Array<SchemaNode>) {
				if (!is_schema(step)) error('pipe', path, 'a step is not a schema');
				if (!/^(string|to_lower_case|transform)$/.test(step.kind)) {
					unrepresentable(step.kind, path, 'it reads the string the integer was read from');
				}
			}
			// nothing of the string, its metadata included, is of the integer
			node = { type: 'integer' };
			patterns.length = 0;
			// an unsigned grammar spells no integer below `0`, a `-0` included
			node.minimum = (steps[reads] as SchemaNode<'to_integer'>).def.unsigned ? 0 : -MAX_SAFE;
			node.maximum = MAX_SAFE;
			steps = steps.slice(reads);
			type = 'number';
		}
		// the node the keywords of a number are written to: on the input side,
		// after a `to_integer`, the bounds its pattern is made of
		let num = node;
		// where that `to_integer` is
		let integer_at = -1;
		const narrow = (key: string, value: number, lower: boolean): void => {
			const current = num[key] as number | undefined;
			if (current === undefined || (lower ? value > current : value < current)) num[key] = value;
		};
		// a step after a `to_lower_case` is given the lowercase, which the input
		// is not, and one before the last reads what the output is the lowercase
		// of, so on that side its keyword is of another string than the
		// document's. A `uuid` holds of either, as its grammar takes both cases
		// and the lowercase of what isn't one is none
		let first_lower = -1;
		let last_lower = -1;
		for (let i = 0; i < steps.length; i++) {
			const step = steps[i];
			if (!is_schema(step) || step.kind !== 'to_lower_case') continue;
			if (first_lower < 0) first_lower = i;
			last_lower = i;
		}
		const lowered = (kind: string, i: number, at: string): boolean => {
			const reads_other = input ? first_lower >= 0 && i > first_lower : i < last_lower;
			if (reads_other) {
				unrepresentable(
					kind,
					at,
					input
						? 'it reads the lowercase of the input'
						: 'it reads what the output is the lowercase of'
				);
			}
			return reads_other;
		};
		// the first schema is before every step
		if (kind === 'iso_datetime' && lowered(kind, -1, path)) {
			delete node.format;
			patterns.length = 0;
		}
		for (let i = 0; i < steps.length; i++) {
			const step = steps[i];
			const at = path;
			if (!is_schema(step)) error('pipe', at, 'a step is not a schema');
			const action = step as SchemaNode;
			// whether the step before it fixes the type the action is for
			const fits = (t: string): boolean => {
				if (type === t) return true;
				unrepresentable(
					action.kind,
					at,
					type ? `the action is not for ${type}s` : 'the schema before it fixes no type'
				);
				return false;
			};
			switch (action.kind) {
				case 'transform':
					// the input is the steps before it, and the output not known, which
					// the steps after it read
					if (input) {
						if (i + 1 < steps.length) {
							const next = steps[i + 1];
							unrepresentable(
								is_schema(next) ? next.kind : 'pipe',
								at,
								'it reads the output of a transform, which is not known'
							);
						}
						steps.length = i;
						break;
					}
					unrepresentable('transform', at, 'its output is not known');
					return {};
				case 'check':
					unrepresentable('check', at, 'it holds a function');
					break;
				case 'min_length':
				case 'max_length': {
					const bound = action.def;
					if (!Number.isInteger(bound) || bound < 0) {
						unrepresentable(action.kind, at, 'the bound is not a whole number');
					} else if (type === 'string' && lowered(action.kind, i, at)) {
						break;
					} else if (type === 'string' || type === 'array') {
						const lower = action.kind === 'min_length';
						narrow(
							(lower ? 'min' : 'max') + (type === 'string' ? 'Length' : 'Items'),
							bound,
							lower
						);
					} else {
						fits('string');
					}
					break;
				}
				case 'min_value':
				case 'max_value': {
					const bound = action.def;
					if (typeof bound !== 'number' || !Number.isFinite(bound)) {
						unrepresentable(action.kind, at, 'the bound is not a finite number');
					} else if (fits('number')) {
						const lower = action.kind === 'min_value';
						narrow(lower ? 'minimum' : 'maximum', bound, lower);
					}
					break;
				}
				case 'integer':
				case 'safe_integer':
					if (fits('number')) {
						num.type = 'integer';
						if (action.kind === 'safe_integer') {
							narrow('minimum', -MAX_SAFE, true);
							narrow('maximum', MAX_SAFE, false);
						}
					}
					break;
				case 'to_lower_case':
					// no keyword, as zod writes none for its `toLowerCase`
					fits('string');
					break;
				case 'to_integer':
					// on the output side the steps start with it, above
					if (!input && !i && reads >= 0) break;
					// no character lowercases into or out of what the grammar reads, so
					// a `to_lower_case` before it changes nothing it reads
					if (!fits('string')) break;
					type = 'number';
					// on the input side the bounds after it are of the integer, which
					// its pattern takes, written after the steps
					num = { minimum: -MAX_SAFE, maximum: MAX_SAFE };
					integer_at = i;
					break;
				case 'uuid':
				case 'iso_datetime':
				case 'regex': {
					if (!fits('string')) break;
					if (action.kind !== 'uuid' && lowered(action.kind, i, at)) break;
					if (action.kind === 'regex') {
						const re = action.def;
						if (/[^du]/.test(re.flags)) {
							unrepresentable(
								'regex',
								at,
								`its flags ${JSON.stringify(re.flags)} are not JSON Schema's`
							);
							break;
						}
						if (!re.unicode) {
							// a validator reads a pattern as a `u` regex
							let reason: string | undefined;
							try {
								RegExp(re.source, 'u');
								if (reads_else_under_u(re.source)) reason = 'means something else';
							} catch {
								reason = 'is not a pattern';
							}
							if (reason) {
								unrepresentable('regex', at, `its source ${reason} under the flag u`);
								break;
							}
						}
						// as zod has it, the last format wins and a regex has none, and a
						// regex object is written once
						delete node.format;
						if (!patterns.includes(re)) patterns.push(re);
					} else {
						node.format = action.kind === 'uuid' ? 'uuid' : 'date-time';
						patterns.push(action.kind === 'uuid' ? UUID_PATTERN : ISO_DATETIME_PATTERN);
					}
					break;
				}
				default:
					unrepresentable(action.kind, at, "only actions follow a pipe's first schema");
			}
		}
		if (integer_at >= 0) {
			const { unsigned, trim } = (steps[integer_at] as SchemaNode<'to_integer'>).def;
			const lo = Math.ceil(num.minimum!);
			const hi = Math.floor(num.maximum!);
			// a `-0` reads as `0`, so the `-` takes `0` where the range has it
			const branches: Array<string> = [];
			if (lo <= hi) {
				if (hi >= 0) branches.push(`\\+?0*(?:${range(Math.max(lo, 0), hi)})`);
				if (lo <= 0 && !unsigned) branches.push(`-0*(?:${range(Math.max(-hi, 0), -lo)})`);
			}
			const space = trim ? WHITE_SPACE : '';
			if (branches.length) patterns.push(`^${space}(?:${branches.join('|')})${space}$`);
			else node.not = {};
			// the steps after it are of the integer, and so is their metadata
			steps.length = integer_at + 1;
		}
		const sources = patterns.map((p) => (typeof p === 'string' ? p : (p as RegExp).source));
		if (sources.length === 1) node.pattern = sources[0];
		else if (sources.length) node.allOf = sources.map((pattern) => ({ pattern }));
		for (const step of steps) if (is_schema(step)) node = with_meta(node, step, path);
		for (const layer of layers) node = with_meta(node, layer, path);
		return node;
	};

	const build = (s: SchemaNode, path: string): Node => {
		switch (s.kind) {
			case 'string':
			case 'number':
			case 'boolean':
				return { type: s.kind };
			case 'integer':
				return { type: 'integer' };
			case 'safe_integer':
				return { type: 'integer', minimum: -MAX_SAFE, maximum: MAX_SAFE };
			case 'uuid':
				return { type: 'string', format: 'uuid', pattern: UUID_PATTERN };
			case 'iso_datetime':
				return { type: 'string', format: 'date-time', pattern: ISO_DATETIME_PATTERN };
			case 'unknown':
				return {};
			case 'literal':
				return literals(s.kind, [s.def], path);
			case 'literals':
				return literals(s.kind, s.def, path);
			case 'optional':
				return emit(s.def.schema, path);
			case 'with_default_fn': {
				// nor a default of what it holds, which its `make` replaces
				const node = copy(emit(s.def.schema, path));
				delete node.default;
				return node;
			}
			case 'nullable':
				return compact({ anyOf: [emit(s.def.schema, `${path}/anyOf/0`), { type: 'null' }] });
			case 'with_default': {
				const inner = emit(s.def.schema, path);
				if (s.def.value === undefined || (input && transforms(s.def.schema))) return inner;
				const refusal = json_refusal(s.def.value);
				if (refusal) {
					unrepresentable(s.kind, path, `the default is ${refusal}`);
					return inner;
				}
				const node = copy(inner);
				// over a `default` of an inner layer, as zod has it
				node.default = s.def.value;
				return node;
			}
			case 'lazy':
				return emit(target(s), path);
			case 'object':
				return object(s.kind, s.def, path, () => false);
			case 'strip_object':
				return object(s.kind, s.def, path, () => (input ? undefined : false) as Node | false);
			case 'loose_object':
				return object(s.kind, s.def, path, () => ({}));
			case 'object_with_rest':
				return object(s.kind, s.def.entries, path, () =>
					into(s.def.rest, `${path}/additionalProperties`)
				);
			case 'record':
				return {
					type: 'object',
					propertyNames: { type: 'string' },
					additionalProperties: into(s.def, `${path}/additionalProperties`)
				};
			case 'keyed_record':
				// on the output side the keys are what the key schema gives
				return {
					type: 'object',
					propertyNames: into(s.def.key, `${path}/propertyNames`),
					additionalProperties: into(s.def.value, `${path}/additionalProperties`)
				};
			case 'array':
				return { type: 'array', items: into(s.def, `${path}/items`) };
			case 'union':
				// of no options it takes nothing, and an empty `anyOf` is no schema
				return s.def.length
					? compact({ anyOf: s.def.map((o, i) => emit(o, `${path}/anyOf/${i}`)) })
					: { not: {} };
			case 'tagged_union': {
				const { key, options } = s.def;
				if (!options.length) return { not: {} };
				// an option of a discriminator a later one shares is never picked
				const picked = options.filter(
					(o, i) => !options.some((later, j) => j > i && same_discriminator(o, later, key))
				);
				// the runtime picks an option by `def[key].def`, so an option whose
				// discriminator is no `literal` entry is picked by a value its node
				// doesn't say, and its node takes others the tagged union refuses
				const entry = (o: SchemaNode): boolean =>
					(o.kind === 'object' || o.kind === 'strip_object' || o.kind === 'loose_object') &&
					o.def[key]?.kind === 'literal';
				// a discriminator of no JSON value, or no `literal` entry, is no `const`
				// with `'any'`, which more than one option can match, and then `oneOf`
				// refuses what the tagged union takes
				const distinct = picked.every((o) => entry(o) && json_literal(o.def[key]));
				const keyword = distinct ? 'oneOf' : 'anyOf';
				return {
					[keyword]: picked.map((o, i) => {
						const at = `${path}/${keyword}/${i}`;
						if (!entry(o)) {
							unrepresentable(s.kind, at, 'its discriminator is not a `literal` entry');
						}
						return into(o, at);
					})
				};
			}
			case 'pipe':
				return pipe(s, path);
			case 'bigint':
				unrepresentable(s.kind, path, 'a bigint is not JSON');
				return {};
			case 'min_length':
			case 'max_length':
			case 'min_value':
			case 'max_value':
			case 'regex':
			case 'to_lower_case':
			case 'to_integer':
			case 'check':
			case 'transform':
				unrepresentable(s.kind, path, 'it means something only in a pipe after a schema it fits');
				return {};
			default:
				// every kind of the library is a case above, which a new one fails to compile without
				unrepresentable(
					(s satisfies never as AnySchema).kind,
					path,
					'it is a kind defined outside the library'
				);
				return {};
		}
	};

	const ref = (s: SchemaNode): Node => {
		let marker = markers.get(s);
		if (!marker) markers.set(s, (marker = {}));
		return { $ref: marker as unknown as string };
	};

	const emit = (value: unknown, path: string): Node => {
		if (!is_schema(value)) throw Error(`cannot express at ${path}: not a schema`);
		const known = done.get(value);
		if (known) return known;
		if (open.has(value)) {
			if (chain.has(value)) {
				error(value.kind, path, 'the schema comes back to itself without reading into the value');
			}
			recursive.add(value);
			return ref(value);
		}
		open.add(value);
		chain.add(value);
		order.push(value);
		let node = with_meta(build(value, path), value, path);
		open.delete(value);
		chain.delete(value);
		if (recursive.has(value) && value !== root) {
			defs.set(value, node);
			node = ref(value);
		}
		done.set(value, node);
		return node;
	};
	const defs: Map<SchemaNode, Node> = new Map();
	// writes what reads into the value, an entry or an item, which starts the chain again
	const into = (value: unknown, path: string): Node => {
		const outer = chain;
		chain = new Set();
		const node = emit(value, path);
		chain = outer;
		return node;
	};

	const body = emit(root, '#');
	// a `$ref` names its definition in the order the schemas were first met, as zod's do
	const names: Map<object, string> = new Map();
	const $defs: Record<string, Node> = {};
	let count = 0;
	for (const s of order) {
		const node = defs.get(s);
		if (s === root && recursive.has(s)) names.set(markers.get(s)!, '#');
		if (!node) continue;
		const name = `__schema${count++}`;
		names.set(markers.get(s)!, `#/$defs/${name}`);
		$defs[name] = node;
	}
	const document: Node = { $schema: 'https://json-schema.org/draft/2020-12/schema', ...body };
	if (count) document.$defs = $defs;
	// a fresh tree of plain JSON, which also makes each `-0` a `0`
	// TODO: a schema met again where it doesn't recurse is written in place
	// each time, as zod's default does, so a DAG such as
	// `union([nullable(u), with_default(u, 'x')])` nested `n` deep writes a
	// document of `2^n` nodes, and the time is that size's; writing a reused
	// node once into `$defs`, as zod's `reused: 'ref'` does, would bound it
	return JSON.parse(
		JSON.stringify(document, (_key, value: unknown) =>
			typeof value === 'object' && value !== null ? (names.get(value) ?? value) : value
		)
	);
};

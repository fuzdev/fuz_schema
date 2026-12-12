/**
 * The conformance matrix's cases, written once to be run through each library
 * of `conformance_adapters.ts`, and the inputs they share.
 *
 * To add a case, add an entry to `CONFORMANCE_CASES`. The test then says what
 * it needs: nothing where the three agree, a side where zod and valibot
 * differ, and a declared difference where they agree and this library doesn't.
 *
 * @module
 */

import type { ConformanceLib, InformationalLibName } from './conformance_adapters.ts';

//
// Inputs
//

/** A class whose instances have the key `a`. */
export class ConformancePoint {
	a = 'x';
}

/** An `Array` subclass, whose `slice` makes one of itself. */
export class ConformanceList extends Array<string> {}

const with_hidden = (o: object, key: PropertyKey, value: unknown): object =>
	Object.defineProperty(o, key, { value, enumerable: false, configurable: true, writable: true });

const inheriting = (proto: object | null, own: object = {}): object =>
	Object.assign(Object.create(proto), own);

const SYMBOL = Symbol.for('sym');

// one array given as a default to every library, to tell whether a parse
// gives it or another
const SHARED: Array<string> = [];

//
// Cases
//

type Entries = (l: ConformanceLib) => Record<string, any>;

export interface ConformanceCase {
	name: string;
	/**
	 * The entries of an object schema, for a case about objects: it is run once
	 * through each flavor.
	 */
	entries?: Entries;
	/** A whole schema, for a case that isn't: it is run once. */
	schema?: (l: ConformanceLib) => any;
	/** Makes the input, a new one for every run. */
	input: () => unknown;
	/** The libraries to pin the results of as well, where they have the case's flavor. */
	also?: ReadonlyArray<InformationalLibName>;
}

const BOTH: ReadonlyArray<InformationalLibName> = ['arktype', 'typebox'];

const AB: Entries = (l) => ({ a: l.string, b: l.optional(l.string) });
const AD: Entries = (l) => ({ a: l.string, d: l.with_default(l.string, 'D') });
const B: Entries = (l) => ({ b: l.optional(l.string) });
const DB: Entries = (l) => ({ d: l.with_default(l.string, 'D'), b: l.optional(l.string) });

// `a` and then numbers, and the same with a default to fill
const REST = (l: ConformanceLib): any => l.rest({ a: l.string }, l.number);
const REST_DEFAULT = (l: ConformanceLib): any =>
	l.rest({ a: l.string, d: l.with_default(l.string, 'D') }, l.number);

const NEGATED: Entries = (l) => ({ a: l.map(l.number, (x) => -x) });

// a record of numbers whose keys are lowercase letters, of the keys `a` and
// `b`, and of keys made lowercase
const KEYED = (l: ConformanceLib): any => l.keyed_record(l.regex(l.string, /^[a-z]+$/), l.number);
const KEYED_AB = (l: ConformanceLib): any => l.keyed_record(l.literals(['a', 'b']), l.number);
const KEYED_LOWER = (l: ConformanceLib): any => l.keyed_record(l.to_lower_case(l.string), l.number);

// two strict objects told apart by the key `t`, the second with a default to fill
const TAGGED_UNION = (l: ConformanceLib): any =>
	l.tagged_union('t', [
		l.strict({ t: l.literal('a'), x: l.string }),
		l.strict({ t: l.literal('b'), d: l.with_default(l.string, 'D') })
	]);

// an option whose discriminator is no `literal`: a `literals`, and an `optional` of a `literal`
const TAGGED_UNION_LITERALS = (l: ConformanceLib): any =>
	l.tagged_union('t', [
		l.strict({ t: l.literals(['a', 'b']), x: l.string }),
		l.strict({ t: l.literal('c') })
	]);
const TAGGED_UNION_OPTIONAL = (l: ConformanceLib): any =>
	l.tagged_union('t', [
		l.strict({ t: l.optional(l.literal('a')), x: l.string }),
		l.strict({ t: l.literal('c') })
	]);

// the same with `undefined` as the first option's value of `t`
const TAGGED_UNION_UNDEFINED = (l: ConformanceLib): any =>
	l.tagged_union('t', [l.strict({ t: l.undef, x: l.string }), l.strict({ t: l.literal('b') })]);

// an entry schema as the one key `a`, with the key missing and with it `undefined`
// a chain of `depth` nodes of `op` above `leaf`, each with one child
const expr_input = (depth: number, op: string, leaf: unknown): unknown => {
	let node = leaf;
	for (let i = 0; i < depth; i++) node = { args: [node], op };
	return node;
};

const missing_and_undefined = (
	name: string,
	entry: (l: ConformanceLib) => any
): Array<ConformanceCase> => [
	{ name: `${name}, key missing`, entries: (l) => ({ a: entry(l) }), input: () => ({}) },
	{
		name: `${name}, key undefined`,
		entries: (l) => ({ a: entry(l) }),
		input: () => ({ a: undefined })
	}
];

// the same entry with the key inherited as `undefined`, and with another value
const inherited_and_present = (
	name: string,
	entry: (l: ConformanceLib) => any
): Array<ConformanceCase> => [
	{
		name: `${name}, key inherited`,
		entries: (l) => ({ a: entry(l) }),
		input: () => inheriting({ a: undefined })
	},
	{ name: `${name}, key "x"`, entries: (l) => ({ a: entry(l) }), input: () => ({ a: 'x' }) }
];

// an entry for which a key that is missing is not one that is `undefined`:
// with the key missing, `undefined`, inherited as `undefined`, and another value
const needs_key = (name: string, entry: (l: ConformanceLib) => any): Array<ConformanceCase> => [
	...missing_and_undefined(name, entry),
	...inherited_and_present(name, entry)
];

export const CONFORMANCE_CASES: ReadonlyArray<ConformanceCase> = [
	// known keys
	{ name: 'exact', entries: AB, input: () => ({ a: 'x', b: 'y' }), also: BOTH },
	{ name: 'optional missing', entries: AB, input: () => ({ a: 'x' }), also: BOTH },
	{ name: 'optional undefined', entries: AB, input: () => ({ a: 'x', b: undefined }), also: BOTH },
	{ name: 'optional null', entries: AB, input: () => ({ a: 'x', b: null }) },
	{ name: 'input in another key order', entries: AB, input: () => ({ b: 'y', a: 'x' }) },
	// an object each library keeps as it is, under an input this library returns
	// and the others copy, which reads a key through its prototype
	{
		name: 'input in another key order, an object that inherits a key',
		entries: (l) => ({ a: l.string, n: l.unknown }),
		input: () => ({ n: inheriting({ z: 'x' }), a: 'x' })
	},
	{ name: 'required missing', entries: AB, input: () => ({ b: 'y' }), also: BOTH },
	{ name: 'required undefined', entries: AB, input: () => ({ a: undefined }) },
	{ name: 'required inherited', entries: AB, input: () => inheriting({ a: 'x' }) },
	{ name: 'required non-enumerable', entries: AB, input: () => with_hidden({}, 'a', 'x') },
	{
		name: 'required from a getter',
		entries: AB,
		input: () => ({
			get a() {
				return 'x';
			}
		})
	},
	{
		name: 'optional inherited undefined',
		entries: AB,
		input: () => inheriting({ b: undefined }, { a: 'x' })
	},
	{
		name: 'optional non-enumerable undefined',
		entries: AB,
		input: () => with_hidden({ a: 'x' }, 'b', undefined)
	},
	// the copy a strip object makes to drop a key, with nothing else changed
	{
		name: 'optional inherited undefined + unknown key',
		entries: AB,
		input: () => inheriting({ b: undefined }, { a: 'x', z: 1 })
	},
	{ name: 'two entries wrong', entries: AB, input: () => ({ a: 1, b: 2 }) },
	{ name: 'an entry wrong and an unknown key', entries: AB, input: () => ({ a: 1, z: 1 }) },

	// unknown keys
	{ name: 'unknown key', entries: AB, input: () => ({ a: 'x', z: 1 }), also: BOTH },
	{ name: 'two unknown keys', entries: AB, input: () => ({ a: 'x', z: 1, y: 2 }) },
	{ name: 'unknown key first', entries: AB, input: () => ({ z: 1, a: 'x' }) },
	{ name: 'unknown key undefined', entries: AB, input: () => ({ a: 'x', z: undefined }) },
	{ name: 'unknown symbol key', entries: AB, input: () => ({ a: 'x', [SYMBOL]: 1 }) },
	{
		name: 'unknown non-enumerable key',
		entries: AB,
		input: () => with_hidden({ a: 'x' }, 'z', 1)
	},
	{ name: 'unknown inherited key', entries: AB, input: () => inheriting({ z: 1 }, { a: 'x' }) },
	{
		name: 'unknown own __proto__ key',
		entries: AB,
		input: () => JSON.parse('{"a": "x", "__proto__": {"q": 1}}')
	},
	// an enumerable `__proto__` key of the prototype, which a copy can't write
	{
		name: 'unknown inherited __proto__ key',
		entries: AB,
		input: () => inheriting(JSON.parse('{"__proto__": 1}'), { a: 'x' })
	},
	{ name: 'unknown key named toString', entries: AB, input: () => ({ a: 'x', toString: 1 }) },
	{ name: 'unknown key named constructor', entries: AB, input: () => ({ a: 'x', constructor: 1 }) },
	{ name: 'unknown key named prototype', entries: AB, input: () => ({ a: 'x', prototype: 1 }) },

	// inputs that aren't plain objects
	{ name: 'null prototype', entries: AB, input: () => inheriting(null, { a: 'x' }) },
	{ name: 'class instance', entries: AB, input: () => new ConformancePoint() },
	{
		name: 'class instance + unknown key',
		entries: AB,
		input: () => Object.assign(new ConformancePoint(), { z: 1 })
	},
	{ name: 'array', entries: AB, input: () => [], also: BOTH },
	{ name: 'array with the keys', entries: AB, input: () => Object.assign([], { a: 'x' }) },
	{ name: 'array, all entries optional', entries: B, input: () => [] },
	{ name: 'null', entries: AB, input: () => null },
	{ name: 'undefined', entries: AB, input: () => undefined },
	{ name: 'string', entries: B, input: () => 'x' },
	{ name: 'Date', entries: B, input: () => new Date(0) },
	{ name: 'Map', entries: B, input: () => new Map() },
	{
		name: 'function with the keys',
		entries: AB,
		input: () => Object.assign(() => {}, { a: 'x' })
	},
	{ name: 'empty schema, empty object', entries: () => ({}), input: () => ({}), also: BOTH },
	{ name: 'empty schema, array', entries: () => ({}), input: () => [] },
	{ name: 'empty schema, unknown key', entries: () => ({}), input: () => ({ z: 1 }) },
	{ name: 'schema names length, array', entries: (l) => ({ length: l.number }), input: () => [] },

	// a default makes a copy, which is where the flavors' copies show
	{ name: 'default missing', entries: AD, input: () => ({ a: 'x' }), also: ['arktype'] },
	{ name: 'default undefined', entries: AD, input: () => ({ a: 'x', d: undefined }) },
	{
		name: 'default + optional missing',
		entries: (l) => ({ b: l.optional(l.string), d: l.with_default(l.string, 'D') }),
		input: () => ({})
	},
	{
		name: 'default + optional undefined',
		entries: (l) => ({ b: l.optional(l.string), d: l.with_default(l.string, 'D') }),
		input: () => ({ b: undefined })
	},
	{
		name: 'default + key order',
		entries: (l) => ({ a: l.string, d: l.with_default(l.string, 'D'), c: l.string }),
		input: () => ({ c: 'z', a: 'x' })
	},
	{
		name: 'default + unknown key',
		entries: AD,
		input: () => ({ z: 1, a: 'x' }),
		also: ['arktype']
	},
	{
		name: 'default + unknown keys around the known',
		entries: AD,
		input: () => ({ z: 1, a: 'x', y: 2, d: 'd', x: 3 })
	},
	{ name: 'default + unknown key undefined', entries: AD, input: () => ({ a: 'x', z: undefined }) },
	{ name: 'default + unknown symbol key', entries: AD, input: () => ({ a: 'x', [SYMBOL]: 1 }) },
	{
		name: 'default + unknown non-enumerable key',
		entries: AD,
		input: () => with_hidden({ a: 'x' }, 'z', 1)
	},
	{
		name: 'default + unknown inherited key',
		entries: AD,
		input: () => inheriting({ z: 1 }, { a: 'x' })
	},
	{
		name: 'default + unknown own __proto__ key',
		entries: AD,
		input: () => JSON.parse('{"a": "x", "__proto__": {"q": 1}}')
	},
	{
		name: 'default + unknown key named constructor',
		entries: AD,
		input: () => ({ a: 'x', constructor: 1 })
	},
	{
		name: 'default + unknown key named prototype',
		entries: AD,
		input: () => ({ a: 'x', prototype: 1 })
	},
	{
		name: 'default + unknown key named toString',
		entries: AD,
		input: () => ({ a: 'x', toString: 1 })
	},
	{ name: 'default + required inherited', entries: AD, input: () => inheriting({ a: 'x' }) },
	// the keys of a copy before the entry that changed, and after it
	{
		name: 'default + two keys before it in another order',
		entries: (l) => ({ a: l.string, b: l.string, d: l.with_default(l.string, 'D') }),
		input: () => ({ b: 'y', a: 'x' })
	},
	{
		name: 'default + optional inherited undefined before it',
		entries: (l) => ({ b: l.optional(l.string), d: l.with_default(l.string, 'D') }),
		input: () => inheriting({ b: undefined })
	},
	{ name: 'default + optional missing after it', entries: DB, input: () => ({}) },
	{ name: 'default + optional undefined after it', entries: DB, input: () => ({ b: undefined }) },
	{
		name: 'default + optional inherited undefined after it',
		entries: DB,
		input: () => inheriting({ b: undefined })
	},
	{
		name: 'default + required non-enumerable',
		entries: AD,
		input: () => with_hidden({}, 'a', 'x')
	},
	{
		name: 'default + required from a getter',
		entries: AD,
		input: () => ({
			get a() {
				return 'x';
			}
		})
	},
	{ name: 'default + null prototype', entries: AD, input: () => inheriting(null, { a: 'x' }) },
	{ name: 'default + class instance', entries: AD, input: () => new ConformancePoint() },
	{
		name: 'default + class instance + unknown key',
		entries: AD,
		input: () => Object.assign(new ConformancePoint(), { z: 1 })
	},

	// which entries let their key be missing
	...missing_and_undefined('unknown entry', (l) => l.unknown),
	{
		name: 'unknown entry, key inherited',
		entries: (l) => ({ a: l.unknown }),
		input: () => inheriting({ a: undefined })
	},
	{
		name: 'unknown entry, key non-enumerable',
		entries: (l) => ({ a: l.unknown }),
		input: () => with_hidden({}, 'a', undefined)
	},
	{
		name: 'unknown entry, key missing, null prototype',
		entries: (l) => ({ a: l.unknown }),
		input: () => inheriting(null)
	},
	...missing_and_undefined('optional(unknown) entry', (l) => l.optional(l.unknown)),
	...missing_and_undefined('nullable(unknown) entry', (l) => l.nullable(l.unknown)),
	...missing_and_undefined('lazy(unknown) entry', (l) => l.lazy(() => l.unknown)),
	...missing_and_undefined('union[string, unknown] entry', (l) => l.union([l.string, l.unknown])),
	...missing_and_undefined('unknown then a check entry', (l) => l.refine(l.unknown, () => true)),
	...missing_and_undefined('unknown then a transform entry', (l) => l.map(l.unknown, (x) => x)),
	...missing_and_undefined('message(unknown) entry', (l) => l.message(l.unknown)),
	...missing_and_undefined('message of a function(unknown) entry', (l) => l.message_fn(l.unknown)),
	// an `unknown` under schemas that are one in another
	...missing_and_undefined('nullable(lazy(unknown)) entry', (l) =>
		l.nullable(l.lazy(() => l.unknown))
	),
	...missing_and_undefined('lazy(nullable(unknown)) entry', (l) =>
		l.lazy(() => l.nullable(l.unknown))
	),
	...missing_and_undefined('lazy(lazy(unknown)) entry', (l) =>
		l.lazy(() => l.lazy(() => l.unknown))
	),
	...missing_and_undefined('nullable(union[string, unknown]) entry', (l) =>
		l.nullable(l.union([l.string, l.unknown]))
	),
	...missing_and_undefined('union[number, nullable(unknown)] entry', (l) =>
		l.union([l.number, l.nullable(l.unknown)])
	),
	...missing_and_undefined('union[number, lazy(unknown)] entry', (l) =>
		l.union([l.number, l.lazy(() => l.unknown)])
	),
	...missing_and_undefined('union[unknown, optional(string)] entry', (l) =>
		l.union([l.unknown, l.optional(l.string)])
	),
	// the same as a `memo_union`, which passes the object and the key on as the union does
	...missing_and_undefined('memo_union[number, unknown] entry', (l) =>
		l.memo_union([l.number, l.unknown])
	),
	...missing_and_undefined('memo_union[unknown, default] entry', (l) =>
		l.memo_union([l.unknown, l.with_default(l.string, 'D')])
	),
	...missing_and_undefined('memo_union[unknown then a transform to "U", default] entry', (l) =>
		l.memo_union([l.map(l.unknown, (x) => x ?? 'U'), l.with_default(l.string, 'D')])
	),
	...missing_and_undefined('union[number, unknown then a check] entry', (l) =>
		l.union([l.number, l.refine(l.unknown, () => true)])
	),
	...missing_and_undefined('lazy(unknown) then a check entry', (l) =>
		l.refine(
			l.lazy(() => l.unknown),
			() => true
		)
	),
	...missing_and_undefined('nullable(unknown) then a transform to "T" entry', (l) =>
		l.map(l.nullable(l.unknown), () => 'T')
	),
	...missing_and_undefined('lazy(unknown then a check) entry', (l) =>
		l.lazy(() => l.refine(l.unknown, () => true))
	),
	...missing_and_undefined('unknown then a check, then a check entry', (l) =>
		l.refine(
			l.refine(l.unknown, () => true),
			() => true
		)
	),
	...missing_and_undefined('message(nullable(unknown)) entry', (l) =>
		l.message(l.nullable(l.unknown))
	),
	...missing_and_undefined('nullable(message(unknown)) entry', (l) =>
		l.nullable(l.message(l.unknown))
	),
	...missing_and_undefined('message(lazy(unknown)) entry', (l) =>
		l.message(l.lazy(() => l.unknown))
	),
	...missing_and_undefined('message(union[string, unknown]) entry', (l) =>
		l.message(l.union([l.string, l.unknown]))
	),
	...missing_and_undefined('message(unknown then a check) entry', (l) =>
		l.message(l.refine(l.unknown, () => true))
	),
	...missing_and_undefined('default(unknown) entry', (l) => l.with_default(l.unknown, 'D')),
	// a `literal` of `undefined` and a `literals` with it need their key too, as
	// the entry and where another schema hands them the object
	...needs_key('literal(undefined) entry', (l) => l.undef),
	...needs_key('literals with undefined entry', (l) => l.literals(['x', undefined])),
	...needs_key('nullable(literal(undefined)) entry', (l) => l.nullable(l.undef)),
	...needs_key('lazy(literal(undefined)) entry', (l) => l.lazy(() => l.undef)),
	...needs_key('message(literal(undefined)) entry', (l) => l.message(l.undef)),
	...needs_key('literal(undefined) then a check entry', (l) => l.refine(l.undef, () => true)),
	...needs_key('literal(undefined) then a transform to "T" entry', (l) =>
		l.map(l.undef, () => 'T')
	),
	...needs_key('union[number, undefined] entry', (l) => l.union([l.number, l.undef])),
	...needs_key('nullable(literals with undefined) entry', (l) =>
		l.nullable(l.literals(['x', undefined]))
	),
	...needs_key('lazy(literals with undefined) entry', (l) =>
		l.lazy(() => l.literals(['x', undefined]))
	),
	...needs_key('union[number, literals with undefined] entry', (l) =>
		l.union([l.number, l.literals(['x', undefined])])
	),
	...needs_key('literals with undefined then a check entry', (l) =>
		l.refine(l.literals(['x', undefined]), () => true)
	),
	...missing_and_undefined('optional(literal(undefined)) entry', (l) => l.optional(l.undef)),
	...missing_and_undefined('union[literal(undefined), optional(string)] entry', (l) =>
		l.union([l.undef, l.optional(l.string)])
	),
	// an option that needs its key before a default that lets it be missing: the
	// key is optional, and the first option is tried on the `undefined`
	...missing_and_undefined('union[unknown, default] entry', (l) =>
		l.union([l.unknown, l.with_default(l.string, 'D')])
	),
	...missing_and_undefined('union[unknown then a transform to "U", default] entry', (l) =>
		l.union([l.map(l.unknown, (x) => x ?? 'U'), l.with_default(l.string, 'D')])
	),
	...missing_and_undefined(
		'union[unknown then a transform, default] then a check of defined entry',
		(l) =>
			l.refine(
				l.union([l.map(l.unknown, (x) => x), l.with_default(l.string, 'D')]),
				(x) => x !== undefined
			)
	),
	// before an option that leaves the key `undefined`, as an `optional` does, no
	// option is tried again: the first that matches is the union's
	...missing_and_undefined('union[unknown then a transform to "U", optional(string)] entry', (l) =>
		l.union([l.map(l.unknown, (x) => x ?? 'U'), l.optional(l.string)])
	),
	// where zod tries the options before again and this library doesn't: a
	// default after the option that matches, a transform after the union, a
	// default whose value is `undefined`, and a union that fills the key in
	// inside another, beside the same options in one union
	...missing_and_undefined(
		'union[unknown then a transform to "U", optional(string), default] entry',
		(l) =>
			l.union([
				l.map(l.unknown, (x) => x ?? 'U'),
				l.optional(l.string),
				l.with_default(l.string, 'D')
			])
	),
	...missing_and_undefined(
		'union[unknown then a transform to "U", optional(string)] then a transform entry',
		(l) => l.map(l.union([l.map(l.unknown, (x) => x ?? 'U'), l.optional(l.string)]), (x) => x)
	),
	...missing_and_undefined(
		'union[unknown then a transform to "U", default(optional(string), undefined)] entry',
		(l) =>
			l.union([l.map(l.unknown, (x) => x ?? 'U'), l.with_default(l.optional(l.string), undefined)])
	),
	...missing_and_undefined(
		'union[unknown then a transform to "U", union[string, unknown, default]] entry',
		(l) =>
			l.union([
				l.map(l.unknown, (x) => x ?? 'U'),
				l.union([l.string, l.unknown, l.with_default(l.string, 'D')])
			])
	),
	...missing_and_undefined(
		'union[unknown then a transform to "U", string, unknown, default] entry',
		(l) =>
			l.union([
				l.map(l.unknown, (x) => x ?? 'U'),
				l.string,
				l.unknown,
				l.with_default(l.string, 'D')
			])
	),
	...missing_and_undefined(
		'union[optional(string) then a transform to "T", optional(number)] entry',
		(l) => l.union([l.map(l.optional(l.string), () => 'T'), l.optional(l.number)])
	),
	...missing_and_undefined('bare check entry', (l) => l.check(() => true)),
	...missing_and_undefined('bare transform entry', (l) => l.transform((x) => x)),
	// a `check` that another schema holds: it is handed the object, and doesn't look
	...missing_and_undefined('nullable(check) entry', (l) => l.nullable(l.check(() => true))),
	...missing_and_undefined('lazy(check) entry', (l) => l.lazy(() => l.check(() => true))),
	...missing_and_undefined('union[string, check] entry', (l) =>
		l.union([l.string, l.check(() => true)])
	),
	...missing_and_undefined('bare transform to "T" entry', (l) => l.transform(() => 'T')),
	// and one under a union, a nullable, or a lazy: zod runs it on the missing key
	...missing_and_undefined('union[string, bare transform to "T"] entry', (l) =>
		l.union([l.string, l.transform(() => 'T')])
	),
	...missing_and_undefined('nullable(bare transform to "T") entry', (l) =>
		l.nullable(l.transform(() => 'T'))
	),
	...missing_and_undefined('lazy(bare transform to "T") entry', (l) =>
		l.lazy(() => l.transform(() => 'T'))
	),
	// and a pipe that starts with one
	...missing_and_undefined('transform to "T" then a transform entry', (l) =>
		l.map(
			l.transform(() => 'T'),
			(x: string) => x + '!'
		)
	),
	// the missing key beside a disagreement of the two that their refusals hide
	{
		name: 'loose, a bare check entry, key missing, an unknown key named constructor',
		schema: (l) => l.loose({ a: l.check(() => true) }),
		input: () => ({ constructor: 'x' })
	},
	{
		name: 'loose, a bare check entry, key missing, an unknown inherited key',
		schema: (l) => l.loose({ a: l.check(() => true) }),
		input: () => inheriting({ z: 'x' })
	},
	{
		name: 'rest, a bare check entry, key missing, an own key named constructor',
		schema: (l) => l.rest({ a: l.check(() => true) }, l.string),
		input: () => ({ constructor: 'x' })
	},
	// and in a copy, beside another unknown key
	{
		name: 'loose, a bare check entry, key missing, an unknown key named constructor beside another, an entry that changes',
		schema: (l) => l.loose({ a: l.check(() => true), b: l.map(l.string, () => 'T') }),
		input: () => ({ b: 'x', constructor: 'c', z: 1 })
	},
	// a default zod fills in as it is and valibot runs through its schema,
	// beside an own key named `constructor` zod keeps and valibot drops
	{
		name: 'loose, a default of a transform, an unknown key named constructor',
		schema: (l) =>
			l.loose({
				d: l.with_default(
					l.transform(() => 'T'),
					'x'
				)
			}),
		input: () => ({ constructor: 1 })
	},
	{
		name: 'loose, a bare check entry, key missing, a default of a transform, an unknown key named constructor',
		schema: (l) =>
			l.loose({
				a: l.check(() => true),
				d: l.with_default(
					l.transform(() => 'T'),
					'x'
				)
			}),
		input: () => ({ constructor: 1 })
	},
	// and beside a default of `undefined`, whose missing key zod writes
	{
		name: 'loose, a default of undefined, an unknown key named constructor',
		schema: (l) => l.loose({ d: l.with_default(l.optional(l.string), undefined) }),
		input: () => ({ constructor: 1 })
	},
	{
		name: 'loose, a bare check entry, key missing, a default of undefined, an unknown key named constructor',
		schema: (l) =>
			l.loose({ a: l.check(() => true), d: l.with_default(l.optional(l.string), undefined) }),
		input: () => ({ constructor: 1 })
	},
	{
		name: 'loose, a bare check entry, key missing, an unknown key named prototype',
		schema: (l) => l.loose({ a: l.check(() => true) }),
		input: () => ({ prototype: 'x' })
	},
	{
		name: 'rest, a bare check entry, key missing, an own key named prototype',
		schema: (l) => l.rest({ a: l.check(() => true) }, l.string),
		input: () => ({ prototype: 'x' })
	},
	{
		name: 'rest, a bare check entry, key missing, an inherited key',
		schema: (l) => l.rest({ a: l.check(() => true) }, l.string),
		input: () => inheriting({ z: 'x' })
	},
	// and where the key brings out a disagreement of the two of another kind
	{
		name: 'a bare check entry and an optional(default) entry, keys missing',
		schema: (l) =>
			l.strip({ a: l.check(() => true), b: l.optional(l.with_default(l.string, 'D')) }),
		input: () => ({})
	},
	{
		name: 'a bare check entry and a default of undefined entry, keys missing',
		schema: (l) =>
			l.strip({ a: l.check(() => true), b: l.with_default(l.optional(l.string), undefined) }),
		input: () => ({})
	},
	{
		name: 'a bare check entry and a default of a transform to undefined entry, keys missing',
		schema: (l) =>
			l.strip({
				a: l.check(() => true),
				b: l.with_default(
					l.transform(() => undefined),
					'D'
				)
			}),
		input: () => ({})
	},
	{
		name: 'a bare check entry, key missing, and a default of a transform to undefined entry, a value given',
		schema: (l) =>
			l.strip({
				a: l.check(() => true),
				b: l.with_default(
					l.transform(() => undefined),
					'D'
				)
			}),
		input: () => ({ b: 'x' })
	},
	{
		name: 'a bare check entry and an optional(string) then a transform to "T" entry, keys missing',
		schema: (l) =>
			l.strip({
				a: l.check(() => true),
				b: l.map(l.optional(l.string), () => 'T')
			}),
		input: () => ({})
	},
	{
		name: 'a bare check entry and a default of undefined then a transform to "T" entry, keys missing',
		schema: (l) =>
			l.strip({
				a: l.check(() => true),
				b: l.map(l.with_default(l.optional(l.string), undefined), () => 'T')
			}),
		input: () => ({})
	},
	{
		name: 'loose, a bare check entry, key missing, an unknown inherited key, an entry that changes',
		schema: (l) =>
			l.loose({
				a: l.check(() => true),
				b: l.map(l.string, () => 'T')
			}),
		input: () => inheriting({ z: 'x' }, { b: 'x' })
	},
	// a bare transform in place of the check, whose missing key zod lets
	// through and valibot refuses
	{
		name: 'loose, a bare transform entry, key missing, an unknown inherited key, an entry that changes',
		schema: (l) =>
			l.loose({
				a: l.map(l.string, () => null),
				z: l.transform((x: unknown) => x)
			}),
		input: () => inheriting({ b: 'x' }, { a: 'x' })
	},
	{
		name: 'a bare check entry, key missing, a record with an own key named constructor',
		schema: (l) => l.strip({ a: l.check(() => true), r: l.record(l.number) }),
		input: () => ({ r: { constructor: 1 } })
	},
	{
		name: 'loose, union[unknown then a transform to "T", check] entry, key missing, an unknown key named constructor',
		schema: (l) =>
			l.loose({
				a: l.union([l.map(l.unknown, () => 'T'), l.check(() => true)])
			}),
		input: () => ({ constructor: 'x' })
	},
	// a recursive `memo_union`, whose options walk the children before the `op`
	// that tells them apart, and an input that holds one object twice
	...[
		['deep', () => expr_input(8, 'b', { args: [], op: 'b' })],
		['deep, a leaf that fails', () => expr_input(8, 'b', { args: [], op: 'c' })],
		['deep, a leaf of a number', () => expr_input(8, 'b', { n: 1 })],
		['deep, a child that is no object', () => expr_input(8, 'b', 1)],
		[
			'an object twice',
			() => {
				const leaf = { n: 1 };
				return { args: [leaf, { args: [leaf], op: 'a' }, leaf], op: 'b' };
			}
		]
	].map(([name, input]): ConformanceCase => ({
		name: `memo_union of expressions, ${name as string}`,
		schema: (l) => {
			const Node: any = l.lazy(() =>
				l.memo_union([
					l.strict({ args: l.array(Node), op: l.literal('a') }),
					l.strict({ args: l.array(Node), op: l.literal('b') }),
					l.map(l.strict({ n: l.number }), (o) => ({ ...o, copied: true }))
				])
			);
			return Node;
		},
		input: input as () => unknown
	})),
	// a check in an object that is an option of a union
	{
		name: 'union[object of unknown then a transform to null, object of a bare check], key missing',
		schema: (l) =>
			l.union([l.map(l.strip({ a: l.unknown }), () => null), l.strip({ a: l.check(() => true) })]),
		input: () => ({})
	},
	{
		name: 'union[strict object of a bare check, object of a check of defined], keys missing',
		schema: (l) =>
			l.union([
				l.strict({ a: l.check(() => true) }),
				l.strip({ d: l.check((x) => x !== undefined) })
			]),
		input: () => ({})
	},
	// a check after an option that refuses a missing key and takes an own
	// `undefined`: the check's `undefined` is the union's, and the key stays out
	// of the input that comes back, whatever its prototype
	{
		name: 'union[unknown then a transform to null, check] entry, key missing',
		entries: (l) => ({ a: l.union([l.map(l.unknown, () => null), l.check(() => true)]) }),
		input: () => ({})
	},
	{
		name: 'union[unknown then a transform to null, check] entry, key missing, null prototype',
		entries: (l) => ({ a: l.union([l.map(l.unknown, () => null), l.check(() => true)]) }),
		input: () => inheriting(null)
	},
	{
		name: 'union[unknown then a transform to null, check] entry, key missing, class instance',
		entries: (l) => ({ a: l.union([l.map(l.unknown, () => null), l.check(() => true)]) }),
		input: () => Object.create(ConformancePoint.prototype)
	},
	{
		name: 'union[string, object of a bare check and a bare transform], keys missing',
		schema: (l) =>
			l.union([l.string, l.strip({ a: l.check(() => true), b: l.transform((x) => x) })]),
		input: () => ({})
	},
	{
		name: 'union[string, object of a bare check and a union[string, bare transform to "T"]], keys missing',
		schema: (l) =>
			l.union([
				l.string,
				l.strip({ a: l.check(() => true), b: l.union([l.string, l.transform(() => 'T')]) })
			]),
		input: () => ({})
	},
	{
		name: 'union[string, object of a bare check and a nullable(bare transform to "T")], keys missing',
		schema: (l) =>
			l.union([
				l.string,
				l.strip({ a: l.check(() => true), b: l.nullable(l.transform(() => 'T')) })
			]),
		input: () => ({})
	},
	{
		name: 'union[string, object of a bare check and a lazy(bare transform to "T")], keys missing',
		schema: (l) =>
			l.union([
				l.string,
				l.strip({ a: l.check(() => true), b: l.lazy(() => l.transform(() => 'T')) })
			]),
		input: () => ({})
	},
	...missing_and_undefined('string entry', (l) => l.string),
	...missing_and_undefined('nullable(string) entry', (l) => l.nullable(l.string)),
	{
		name: 'nullable(string) entry, key null',
		entries: (l) => ({ a: l.nullable(l.string) }),
		input: () => ({ a: null })
	},
	...missing_and_undefined('optional(string) entry', (l) => l.optional(l.string)),
	...missing_and_undefined('union[string, undefined] entry', (l) => l.union([l.string, l.undef])),
	...missing_and_undefined('union[string, optional(number)] entry', (l) =>
		l.union([l.string, l.optional(l.number)])
	),
	...missing_and_undefined('nullable(optional(string)) entry', (l) =>
		l.nullable(l.optional(l.string))
	),
	...missing_and_undefined('optional(nullable(string)) entry', (l) =>
		l.optional(l.nullable(l.string))
	),
	...missing_and_undefined('lazy(optional(string)) entry', (l) =>
		l.lazy(() => l.optional(l.string))
	),
	...missing_and_undefined('optional(string) then a transform entry', (l) =>
		l.map(l.optional(l.string), (x) => x)
	),
	// a schema that lets its key be missing, with steps after it: with the key
	// missing, whether they run, and what is done with one that fails
	...needs_key('optional(string) then a transform to "T" entry', (l) =>
		l.map(l.optional(l.string), () => 'T')
	),
	...needs_key('optional(string) then a check that fails entry', (l) =>
		l.refine(l.optional(l.string), () => false)
	),
	...needs_key('optional(string) then a check entry', (l) =>
		l.refine(l.optional(l.string), () => true)
	),
	...needs_key('optional(unknown) then a check that fails entry', (l) =>
		l.refine(l.optional(l.unknown), () => false)
	),
	...needs_key('optional(nullable(string)) then a check that fails entry', (l) =>
		l.refine(l.optional(l.nullable(l.string)), () => false)
	),
	...needs_key('message(optional(string)) then a check that fails entry', (l) =>
		l.refine(l.message(l.optional(l.string)), () => false)
	),
	...needs_key('message(optional(string)) then a transform to "T" entry', (l) =>
		l.map(l.message(l.optional(l.string)), () => 'T')
	),
	// a pipe that starts with one that starts with an optional
	...needs_key('optional(string) then a check, then a check that fails entry', (l) =>
		l.refine(
			l.refine(l.optional(l.string), () => true),
			() => false
		)
	),
	...needs_key('optional(string) then a check, then a transform to "T" entry', (l) =>
		l.map(
			l.refine(l.optional(l.string), () => true),
			() => 'T'
		)
	),
	// the same pipe under a schema that hands it the object and the key
	...needs_key('nullable(optional(string) then a check that fails) entry', (l) =>
		l.nullable(l.refine(l.optional(l.string), () => false))
	),
	...needs_key('lazy(optional(string) then a transform to "T") entry', (l) =>
		l.lazy(() => l.map(l.optional(l.string), () => 'T'))
	),
	...needs_key('union[number, optional(string) then a check that fails] entry', (l) =>
		l.union([l.number, l.refine(l.optional(l.string), () => false)])
	),
	// and with a transform among its steps, beside one that fails: zod drops a
	// failed step only where no step is a transform, so both refuse
	...needs_key('nullable(optional(string) then a transform, then a check that fails) entry', (l) =>
		l.nullable(
			l.refine(
				l.map(l.optional(l.string), (x) => x),
				() => false
			)
		)
	),
	...needs_key('lazy(optional(string) then a check that fails, then a transform) entry', (l) =>
		l.lazy(() =>
			l.map(
				l.refine(l.optional(l.string), () => false),
				(x) => x
			)
		)
	),
	...needs_key(
		'union[number, optional(string) then a transform, then a check that fails] entry',
		(l) =>
			l.union([
				l.number,
				l.refine(
					l.map(l.optional(l.string), (x) => x),
					() => false
				)
			])
	),
	// and with the transform a step of a pipe around the nullable or the lazy,
	// which zod reports the failed step beside as well
	...needs_key(
		'nullable(optional(string) then a check that fails) then a transform to "T" entry',
		(l) => l.map(l.nullable(l.refine(l.optional(l.string), () => false)), () => 'T')
	),
	...needs_key(
		'lazy(optional(string) then a check that fails) then a transform to "T" entry',
		(l) =>
			l.map(
				l.lazy(() => l.refine(l.optional(l.string), () => false)),
				() => 'T'
			)
	),
	// under a `message`, which hands it that it is the entry itself, as the entry
	...needs_key('message(optional(string) then a transform, then a check that fails) entry', (l) =>
		l.message(
			l.refine(
				l.map(l.optional(l.string), (x) => x),
				() => false
			)
		)
	),
	// and under a `nullable` around a `message`, or a `message` around one, which don't
	...needs_key('nullable(message(optional(string) then a check that fails)) entry', (l) =>
		l.nullable(l.message(l.refine(l.optional(l.string), () => false)))
	),
	...needs_key('message(nullable(optional(string) then a check that fails)) entry', (l) =>
		l.message(l.nullable(l.refine(l.optional(l.string), () => false)))
	),
	...needs_key('union[number, optional(string) then a transform to "T"] entry', (l) =>
		l.union([l.number, l.map(l.optional(l.string), () => 'T')])
	),
	// which as the entry itself valibot leaves out
	...needs_key('optional(string) then a transform, then a check that fails entry', (l) =>
		l.refine(
			l.map(l.optional(l.string), (x) => x),
			() => false
		)
	),
	// an optional under another schema, with steps after that one
	...needs_key('nullable(optional(string)) then a check that fails entry', (l) =>
		l.refine(l.nullable(l.optional(l.string)), () => false)
	),
	...needs_key('nullable(optional(string)) then a transform to "T" entry', (l) =>
		l.map(l.nullable(l.optional(l.string)), () => 'T')
	),
	...needs_key('lazy(optional(string)) then a check that fails entry', (l) =>
		l.refine(
			l.lazy(() => l.optional(l.string)),
			() => false
		)
	),
	...needs_key('lazy(optional(string)) then a transform to "T" entry', (l) =>
		l.map(
			l.lazy(() => l.optional(l.string)),
			() => 'T'
		)
	),
	// a pipe that starts with one that starts with a lazy
	...needs_key('lazy(optional(string)) then a transform, then a check that fails entry', (l) =>
		l.refine(
			l.map(
				l.lazy(() => l.optional(l.string)),
				(x) => x
			),
			() => false
		)
	),
	...needs_key('union[number, optional(string)] then a check that fails entry', (l) =>
		l.refine(l.union([l.number, l.optional(l.string)]), () => false)
	),
	...needs_key('union[number, optional(string)] then a transform to "T" entry', (l) =>
		l.map(l.union([l.number, l.optional(l.string)]), () => 'T')
	),
	// a default before the steps, which is not `undefined` when they run
	...needs_key('default then a check that fails entry', (l) =>
		l.refine(l.with_default(l.string, 'D'), () => false)
	),
	...needs_key('default then a transform entry', (l) =>
		l.map(l.with_default(l.string, 'D'), (x) => x + '!')
	),
	...needs_key('optional(default) then a check that fails entry', (l) =>
		l.refine(l.optional(l.with_default(l.string, 'D')), () => false)
	),
	...needs_key('optional(default) then a transform to "T" entry', (l) =>
		l.map(l.optional(l.with_default(l.string, 'D')), () => 'T')
	),
	...needs_key('default of undefined then a check that fails entry', (l) =>
		l.refine(l.with_default(l.optional(l.string), undefined), () => false)
	),
	...needs_key('default of undefined then a transform to "T" entry', (l) =>
		l.map(l.with_default(l.optional(l.string), undefined), () => 'T')
	),
	...missing_and_undefined('optional(string then a transform to "T") entry', (l) =>
		l.optional(l.map(l.string, () => 'T'))
	),
	...missing_and_undefined('default entry', (l) => l.with_default(l.string, 'D')),
	// a default whose step gives `undefined`
	...missing_and_undefined('default then a transform to undefined entry', (l) =>
		l.map(l.with_default(l.string, 'D'), () => undefined)
	),
	...missing_and_undefined('message(default then a transform to undefined) entry', (l) =>
		l.message(l.map(l.with_default(l.string, 'D'), () => undefined))
	),
	// a pipe that starts with that pipe
	...missing_and_undefined('default then a transform to undefined, then a transform entry', (l) =>
		l.map(
			l.map(l.with_default(l.string, 'D'), () => undefined),
			(x) => x
		)
	),
	...missing_and_undefined('default then a transform to "D" entry', (l) =>
		l.map(l.with_default(l.string, 'D'), (x) => x)
	),
	...missing_and_undefined('default of undefined then a transform to undefined entry', (l) =>
		l.map(l.with_default(l.optional(l.string), undefined), () => undefined)
	),
	...missing_and_undefined('nullable(default then a transform to undefined) entry', (l) =>
		l.nullable(l.map(l.with_default(l.string, 'D'), () => undefined))
	),
	...missing_and_undefined('lazy(default then a transform to undefined) entry', (l) =>
		l.lazy(() => l.map(l.with_default(l.string, 'D'), () => undefined))
	),
	...missing_and_undefined('union[number, default then a transform to undefined] entry', (l) =>
		l.union([l.number, l.map(l.with_default(l.string, 'D'), () => undefined)])
	),
	...missing_and_undefined('optional(default) entry', (l) =>
		l.optional(l.with_default(l.string, 'D'))
	),
	...missing_and_undefined('nullable(default) entry', (l) =>
		l.nullable(l.with_default(l.string, 'D'))
	),
	...missing_and_undefined('lazy(default) entry', (l) =>
		l.lazy(() => l.with_default(l.string, 'D'))
	),
	...missing_and_undefined('optional(nullable(default)) entry', (l) =>
		l.optional(l.nullable(l.with_default(l.string, 'D')))
	),
	...missing_and_undefined('optional(lazy(default)) entry', (l) =>
		l.optional(l.lazy(() => l.with_default(l.string, 'D')))
	),
	...missing_and_undefined('default of undefined entry', (l) =>
		l.with_default(l.optional(l.string), undefined)
	),
	...missing_and_undefined('default of undefined of a default entry', (l) =>
		l.with_default(l.with_default(l.string, 'D'), undefined)
	),
	...missing_and_undefined('default of undefined of union[number, default] entry', (l) =>
		l.with_default(l.union([l.number, l.with_default(l.string, 'D')]), undefined)
	),

	// a default made by a function, for each value it fills in
	...needs_key('default_fn entry', (l) => l.with_default_fn(l.string, () => 'D')),
	// what it makes isn't validated, as zod has it and valibot doesn't, nor the
	// value of a `with_default`
	...missing_and_undefined('default of a wrong value entry', (l) => l.with_default(l.string, 5)),
	...missing_and_undefined('default_fn of a wrong value entry', (l) =>
		l.with_default_fn(l.string, () => 5)
	),
	// beside a default of `undefined`, whose missing key zod writes and valibot
	// leaves out: neither's, with zod on the one and valibot on the other
	{
		name: 'a default of a wrong value entry and a default of undefined entry, keys missing',
		entries: (l) => ({
			a: l.with_default(l.string, 1),
			d: l.with_default(l.optional(l.string), undefined)
		}),
		input: () => ({})
	},
	{
		name: 'union[string, object of a default of a wrong value, a bare check, and a default of undefined], keys missing',
		schema: (l) =>
			l.union([
				l.string,
				l.strip({
					a: l.with_default(l.string, 1),
					b: l.check(() => true),
					d: l.with_default(l.optional(l.string), undefined)
				})
			]),
		input: () => ({})
	},
	// a value given to a default whose schema gives `undefined`: zod fills the
	// default in, and valibot keeps the `undefined`, as here
	{
		name: 'a default of a transform to undefined then a check, a value given',
		schema: (l) =>
			l.refine(
				l.with_default(
					l.transform(() => undefined),
					'x'
				),
				(x) => !!x
			),
		input: () => 'x'
	},
	...missing_and_undefined('default_fn of a string then a transform entry', (l) =>
		l.with_default_fn(
			l.map(l.string, (x) => x + '!'),
			() => 'D'
		)
	),
	...missing_and_undefined('default_fn then a transform to undefined entry', (l) =>
		l.map(
			l.with_default_fn(l.string, () => 'D'),
			() => undefined
		)
	),
	// the default under a `message`
	...missing_and_undefined('message(default_fn of undefined) then a transform entry', (l) =>
		l.map(l.message(l.with_default_fn(l.optional(l.string), () => undefined)), (x) => x)
	),
	// what it makes is `undefined`
	...missing_and_undefined('default_fn of undefined entry', (l) =>
		l.with_default_fn(l.optional(l.string), () => undefined)
	),
	...missing_and_undefined('default_fn then a transform entry', (l) =>
		l.map(
			l.with_default_fn(l.string, () => 'D'),
			(x) => x + '!'
		)
	),
	...missing_and_undefined('optional(default_fn) entry', (l) =>
		l.optional(l.with_default_fn(l.string, () => 'D'))
	),
	...missing_and_undefined('nullable(default_fn) entry', (l) =>
		l.nullable(l.with_default_fn(l.string, () => 'D'))
	),
	...missing_and_undefined('lazy(default_fn) entry', (l) =>
		l.lazy(() => l.with_default_fn(l.string, () => 'D'))
	),
	...missing_and_undefined('union[unknown, default_fn] entry', (l) =>
		l.union([l.unknown, l.with_default_fn(l.string, () => 'D')])
	),
	...missing_and_undefined('union[unknown then a transform to "U", default_fn] entry', (l) =>
		l.union([l.map(l.unknown, (x) => x ?? 'U'), l.with_default_fn(l.string, () => 'D')])
	),
	{
		name: 'default_fn + unknown key',
		entries: (l) => ({ a: l.string, d: l.with_default_fn(l.string, () => 'D') }),
		input: () => ({ z: 1, a: 'x' })
	},

	// entries named like what an object already has
	{
		name: 'entry named toString, optional, missing',
		entries: (l) => ({ toString: l.optional(l.string) }),
		input: () => ({})
	},
	{
		name: 'entry named toString, optional, missing, null prototype',
		entries: (l) => ({ toString: l.optional(l.string) }),
		input: () => inheriting(null)
	},
	{
		name: 'entry named toString, own',
		entries: (l) => ({ toString: l.string }),
		input: () => ({ toString: 'x' })
	},
	{
		name: 'entry named toString, required, missing',
		entries: (l) => ({ toString: l.string }),
		input: () => ({})
	},
	{
		name: 'entry named constructor, unknown, missing',
		entries: (l) => ({ constructor: l.unknown }),
		input: () => ({})
	},
	{
		name: 'entry named constructor, unknown, missing, null prototype',
		entries: (l) => ({ constructor: l.unknown }),
		input: () => inheriting(null)
	},
	{
		name: 'entry named constructor, unknown, missing, beside a default',
		entries: (l) => ({ constructor: l.unknown, d: l.with_default(l.string, 'D') }),
		input: () => ({})
	},
	{
		name: 'entry named hasOwnProperty, own',
		entries: (l) => ({ hasOwnProperty: l.string }),
		input: () => ({ hasOwnProperty: 'x' })
	},
	{
		name: 'entry named __proto__, own',
		entries: (l) => ({ ['__proto__']: l.optional(l.string), a: l.string }),
		input: () => JSON.parse('{"a": "x", "__proto__": "p"}')
	},
	{
		name: 'entry named __proto__, missing',
		entries: (l) => ({ ['__proto__']: l.optional(l.string), a: l.string }),
		input: () => ({ a: 'x' })
	},
	{
		name: 'entry named __proto__, missing, null prototype',
		entries: (l) => ({ ['__proto__']: l.optional(l.string), a: l.string }),
		input: () => inheriting(null, { a: 'x' })
	},
	{
		name: 'entry named __proto__, own object, beside a default',
		entries: (l) => ({ ['__proto__']: l.unknown, d: l.with_default(l.string, 'D') }),
		input: () => JSON.parse('{"__proto__": {"q": 1}}')
	},
	{
		name: 'entry named __proto__, own string, beside a default',
		entries: (l) => ({ ['__proto__']: l.unknown, d: l.with_default(l.string, 'D') }),
		input: () => JSON.parse('{"__proto__": "p"}')
	},

	// objects in objects, of the same flavor and of others
	{
		name: 'a strip object inside, unknown key in it',
		entries: (l) => ({ n: l.strip({ a: l.string }) }),
		input: () => ({ n: { a: 'x', z: 1 } })
	},
	{
		name: 'a strict object inside, unknown key in it',
		entries: (l) => ({ n: l.strict({ a: l.string }) }),
		input: () => ({ n: { a: 'x', z: 1 } })
	},
	{
		name: 'a loose object with a default inside, unknown key in it',
		entries: (l) => ({ n: l.loose({ a: l.string, d: l.with_default(l.string, 'D') }) }),
		input: () => ({ n: { z: 1, a: 'x' } })
	},
	{
		name: 'strip and loose inside strict, unknown key in each',
		schema: (l) => l.strict({ strip: l.strip({ a: l.string }), loose: l.loose({ a: l.string }) }),
		input: () => ({ strip: { a: 'x', z: 1 }, loose: { a: 'x', z: 1 } })
	},
	{
		name: 'a default beside a class instance inside',
		entries: (l) => ({ n: l.strict({ a: l.string }), d: l.with_default(l.string, 'D') }),
		input: () => ({ n: new ConformancePoint() })
	},
	{
		name: 'loose around strip, unknown key in both',
		schema: (l) => l.loose({ n: l.strip({ a: l.string }) }),
		input: () => ({ n: { a: 'x', z: 1 }, z: 1 })
	},
	{
		name: 'strip around loose, unknown key in both',
		schema: (l) => l.strip({ n: l.loose({ a: l.string }) }),
		input: () => ({ n: { a: 'x', z: 1 }, z: 1 })
	},
	{
		name: 'loose around loose with a default, unknown key in both',
		schema: (l) => l.loose({ n: l.loose({ a: l.string, d: l.with_default(l.string, 'D') }) }),
		input: () => ({ z: 1, n: { z: 1, a: 'x' } })
	},
	{
		name: 'nested, an entry wrong inside',
		schema: (l) => l.strict({ n: l.strict({ a: l.string }) }),
		input: () => ({ n: { a: 1 } })
	},
	{
		name: 'array of strip objects, unknown key in one',
		schema: (l) => l.array(l.strip({ a: l.string })),
		input: () => [{ a: 'x' }, { a: 'y', z: 1 }]
	},

	// records
	{ name: 'record', schema: (l) => l.record(l.number), input: () => ({ a: 1, b: 2 }) },
	{ name: 'record, a value wrong', schema: (l) => l.record(l.number), input: () => ({ a: 'x' }) },
	{ name: 'record, null', schema: (l) => l.record(l.number), input: () => null },
	{
		name: 'message of a function around a record, a value wrong',
		schema: (l) => l.message_fn(l.record(l.number)),
		input: () => ({ a: 1, b: 'x' })
	},
	{ name: 'record, a string', schema: (l) => l.record(l.number), input: () => 'x' },
	{
		name: 'record, own __proto__ key',
		schema: (l) => l.record(l.unknown),
		input: () => JSON.parse('{"a": 1, "__proto__": {"q": 1}}')
	},
	{
		name: 'record, own __proto__ key whose value is wrong',
		schema: (l) => l.record(l.number),
		input: () => JSON.parse('{"a": 1, "__proto__": "p"}')
	},
	// and a value after it that changes, whose copy leaves the key out, so a
	// frozen prototype with the value's key refuses no write to it
	{
		name: 'record, own __proto__ key whose value is wrong, then a value that changes',
		schema: (l) => l.record(l.map(l.number, (x) => x + 1)),
		input: (): unknown => {
			const input = JSON.parse('{"__proto__": {"a": 0}, "a": 1}');
			Object.freeze(Object.getOwnPropertyDescriptor(input, '__proto__')!.value);
			return input;
		}
	},
	// and as an option of a union, which reports one issue at its own path
	{
		name: 'union[string, record], own __proto__ key whose value is wrong',
		schema: (l) => l.union([l.string, l.record(l.number)]),
		input: () => JSON.parse('{"a": 1, "__proto__": "p"}')
	},
	// and the check after it is not run, as a pipe stops at its first failing step
	{
		name: 'a check after a record, own __proto__ key whose value is wrong',
		schema: (l) => l.refine(l.record(l.number), () => false),
		input: () => JSON.parse('{"a": 1, "__proto__": "p"}')
	},
	// and as an option of a union that another option takes
	{
		name: 'union[record, check then a transform to null], own __proto__ key whose value is wrong',
		schema: (l) =>
			l.union([
				l.record(l.number),
				l.map(
					l.check((x) => !!x),
					() => null
				)
			]),
		input: () => JSON.parse('{"__proto__": "x"}')
	},
	{
		name: 'union[record(number), transform to undefined], own __proto__ key whose value is Infinity',
		schema: (l) => l.union([l.record(l.number), l.transform(() => undefined)]),
		input: () => ({ ['__proto__']: Infinity })
	},
	{
		name: 'union[record, unknown], own __proto__ key whose value is wrong',
		schema: (l) => l.union([l.record(l.number), l.unknown]),
		input: () => JSON.parse('{"__proto__": "x"}')
	},
	{
		name: 'record of defaults, own __proto__ key',
		schema: (l) => l.record(l.with_default(l.number, 0)),
		input: () => Object.assign(JSON.parse('{"__proto__": 1}'), { a: undefined })
	},
	{
		name: 'record, symbol key',
		schema: (l) => l.record(l.number),
		input: () => ({ a: 1, [SYMBOL]: 'x' })
	},
	// and as an option of a union, of a default zod fills in as it is, which
	// valibot refuses
	{
		name: 'union[string, record(default of a wrong value)], a value undefined, a symbol key',
		schema: (l) => l.union([l.string, l.record(l.with_default(l.string, 1))]),
		input: () => ({ k0: undefined, [SYMBOL]: 'x' })
	},
	{
		name: 'record, symbol key whose value is right',
		schema: (l) => l.record(l.number),
		input: () => ({ a: 1, [SYMBOL]: 2 })
	},
	{
		name: 'record, non-enumerable key',
		schema: (l) => l.record(l.number),
		input: () => with_hidden({ a: 1 }, 'z', 'x')
	},
	{
		name: 'record, inherited key',
		schema: (l) => l.record(l.number),
		input: () => inheriting({ z: 'x' }, { a: 1 })
	},
	{
		name: 'record, null prototype',
		schema: (l) => l.record(l.number),
		input: () => inheriting(null, { a: 1 })
	},
	{
		name: 'record, class instance',
		schema: (l) => l.record(l.string),
		input: () => new ConformancePoint()
	},
	// one of a default that doesn't match its schema, which zod fills in as it
	// is and valibot refuses, as an option of a union, which reports the two
	// refusals alike
	{
		name: 'union[string, record(default of a wrong value)], class instance, a value undefined',
		schema: (l) => l.union([l.string, l.record(l.with_default(l.string, 1))]),
		input: () => Object.assign(Object.create(ConformancePoint.prototype), { k0: undefined })
	},
	// and the keys an object with a rest inherits, which zod reads and valibot
	// doesn't, beside a default valibot refuses, or another option of a union
	{
		name: 'union[string, rest(default of a wrong value)], an inherited key undefined',
		schema: (l) => l.union([l.string, l.rest({ a: l.with_default(l.string, 1) }, l.string)]),
		input: () => inheriting({ z: undefined })
	},
	{
		name: 'union[rest(default of a wrong value), unknown then a transform to "U"], a value undefined, an inherited key wrong',
		schema: (l) => l.union([l.rest({}, l.with_default(l.string, 1)), l.map(l.unknown, () => 'U')]),
		input: () => inheriting({ z: {} }, { y: undefined })
	},
	{
		name: 'union[rest, object], an inherited key wrong',
		schema: (l) => l.union([l.rest({}, l.strip({ b: l.string })), l.strip({})]),
		input: () => inheriting({ z: 'x' })
	},
	// a class instance and a key of it named `prototype`, which zod validates
	// and beside a bare transform to undefined whose key is missing, which zod
	// lets be missing and valibot doesn't
	{
		name: 'union[string, object of a record and a bare transform to undefined], class instance, key missing',
		schema: (l) =>
			l.union([l.string, l.strip({ a: l.record(l.string), b: l.transform(() => undefined) })]),
		input: () => ({ a: Object.assign(new ConformancePoint(), { k0: 'x' }) })
	},
	{
		name: 'a check after a record, class instance, own key named prototype, wrong',
		schema: (l) => l.refine(l.record(l.string), () => false),
		input: () => Object.assign(new ConformancePoint(), { prototype: undefined })
	},
	// and one holding an infinity, which zod's `number` refuses and valibot's takes
	{
		name: 'a check after a record of numbers, class instance, a value Infinity',
		schema: (l) => l.refine(l.record(l.number), () => false),
		input: () => Object.assign(Object.create(ConformancePoint.prototype), { k: Infinity })
	},
	{ name: 'record, array', schema: (l) => l.record(l.unknown), input: () => [] },
	// a union both take by different options, a disagreement of theirs on each:
	// an array whose string is too long by valibot's count, which valibot takes
	// as a record
	{
		name: 'union[array(max_length(string, 1)), record(string)] entry, an array of a surrogate pair, beside a key missing',
		schema: (l) =>
			l.strip({
				a: l.string,
				b: l.union([l.array(l.max_length(l.string, 1)), l.record(l.string)])
			}),
		input: () => ({ b: ['\uD83D\uDE00'] })
	},
	{
		name: 'record, key named toString',
		schema: (l) => l.record(l.number),
		input: () => ({ toString: 1 })
	},
	// valibot leaves out an own key named `constructor` or `prototype` unread
	{
		name: 'record, own key named constructor',
		schema: (l) => l.record(l.number),
		input: () => ({ a: 1, constructor: 2 })
	},
	{
		name: 'record, own key named constructor, wrong',
		schema: (l) => l.record(l.number),
		input: () => ({ a: 1, constructor: 'x' })
	},
	{
		name: 'record, own key named prototype, wrong',
		schema: (l) => l.record(l.number),
		input: () => ({ a: 1, prototype: 'x' })
	},
	{
		name: 'record, own key named prototype, a surrogate pair too long',
		schema: (l) => l.record(l.max_length(l.string, 1)),
		input: () => ({ a: 1, prototype: '\uD83D\uDE00' })
	},
	{
		name: 'record of defaults, an inherited key',
		schema: (l) => l.record(l.with_default(l.number, 0)),
		input: () => inheriting({ z: 'x' }, { a: 1, b: undefined })
	},
	{
		name: 'record of defaults, a value undefined',
		schema: (l) => l.record(l.with_default(l.number, 0)),
		input: () => ({ b: 1, a: undefined })
	},

	// records whose keys are checked
	{ name: 'keyed_record', schema: KEYED, input: () => ({ a: 1, bc: 2 }) },
	{ name: 'keyed_record, empty', schema: KEYED, input: () => ({}) },
	{ name: 'keyed_record, a value wrong', schema: KEYED, input: () => ({ a: 'x' }) },
	{ name: 'keyed_record, null', schema: KEYED, input: () => null },
	{ name: 'keyed_record, a key wrong', schema: KEYED, input: () => ({ a: 1, B: 2 }) },
	// zod reads nothing more of a key it refuses, and valibot validates its value too
	{
		name: 'keyed_record, a key wrong and its value wrong',
		schema: KEYED,
		input: () => ({ B: 'x' })
	},
	{
		name: 'keyed_record of objects, a key wrong and its value wrong',
		schema: (l) => l.keyed_record(l.regex(l.string, /^[a-z]+$/), l.strict({ a: l.string })),
		input: () => ({ B: { a: 1 } })
	},
	{
		name: 'keyed_record, keys and values wrong',
		schema: KEYED,
		input: () => ({ A: 1, b: 'x', C: 2, d: 3 })
	},
	{
		name: 'message of a function around a keyed_record, a key wrong',
		schema: (l) => l.message_fn(KEYED(l)),
		input: () => ({ a: 1, B: 2 })
	},
	{
		name: 'union[string, keyed_record], a key wrong',
		schema: (l) => l.union([l.string, KEYED(l)]),
		input: () => ({ B: 1 })
	},
	{
		name: 'union[keyed_record, record], a key wrong',
		schema: (l) => l.union([KEYED(l), l.record(l.number)]),
		input: () => ({ B: 1 })
	},
	{
		name: 'a check after a keyed_record, a key wrong',
		schema: (l) => l.refine(KEYED(l), () => false),
		input: () => ({ B: 1 })
	},
	{
		name: 'object of a keyed_record, a key wrong',
		schema: (l) => l.strict({ m: KEYED(l) }),
		input: () => ({ m: { B: 1 } })
	},
	{
		name: 'keyed_record of literals keys',
		schema: KEYED_AB,
		input: () => ({ a: 1, b: 2 })
	},
	// none of the keys is needed, as valibot and zod's `partialRecord` have it
	{
		name: 'keyed_record of literals keys, a key missing',
		schema: KEYED_AB,
		input: () => ({ a: 1 })
	},
	{ name: 'keyed_record of literals keys, empty', schema: KEYED_AB, input: () => ({}) },
	{
		name: 'keyed_record of literals keys, in another order',
		schema: KEYED_AB,
		input: () => ({ b: 2, a: 1 })
	},
	// zod reports a key outside the set as one unknown key of the object
	{
		name: 'keyed_record of literals keys, a key outside',
		schema: KEYED_AB,
		input: () => ({ a: 1, c: 3 })
	},
	// and one named `constructor`, which valibot leaves out unread
	{
		name: 'keyed_record of literals keys, a key named constructor outside',
		schema: KEYED_AB,
		input: () => ({ a: 1, constructor: 2 })
	},
	{
		name: 'keyed_record of a literal key, another key',
		schema: (l) => l.keyed_record(l.literal('x'), l.number),
		input: () => ({ y: 1 })
	},
	// and where the value under such a key is wrong too, which valibot reports
	// beside the key, and which here is not read
	{
		name: 'keyed_record of literals keys, a key outside, its value wrong',
		schema: (l) => l.keyed_record(l.literals(['a', 'b']), l.strict({ x: l.string })),
		input: () => ({ a: { x: 'y' }, c: { x: 1 } })
	},
	{
		name: 'keyed_record of a literal key, another key, its value wrong',
		schema: (l) => l.keyed_record(l.literal('x'), l.array(l.string)),
		input: () => ({ y: [1] })
	},
	{
		name: 'keyed_record of literals keys, a value of a default undefined',
		schema: (l) => l.keyed_record(l.literals(['a', 'b']), l.with_default(l.number, 0)),
		input: () => ({ a: undefined })
	},
	// the key's output is the output's key, the last of two that give one winning
	{ name: 'keyed_record of lowercase keys', schema: KEYED_LOWER, input: () => ({ A: 1, b: 2 }) },
	{
		name: 'keyed_record of lowercase keys, two that give one',
		schema: KEYED_LOWER,
		input: () => ({ a: 1, A: 2 })
	},
	{
		name: 'keyed_record of lowercase keys, two that give one, the other order',
		schema: KEYED_LOWER,
		input: () => ({ A: 1, a: 2 })
	},
	{
		name: 'keyed_record of lowercase keys, a value wrong',
		schema: KEYED_LOWER,
		input: () => ({ A: 'x' })
	},
	{
		name: 'keyed_record of a key made __proto__',
		schema: (l) =>
			l.keyed_record(
				l.map(l.string, (k) => (k === 'x' ? '__proto__' : k)),
				l.number
			),
		input: () => ({ a: 1, x: 2 })
	},
	{
		name: 'keyed_record of uuid keys, a key wrong',
		schema: (l) => l.keyed_record(l.uuid, l.number),
		input: () => ({ '0f8fad5b-d9cb-469f-a165-70867728950e': 1, nope: 2 })
	},
	// an own `__proto__` key, run through the key schema and its value through
	// the value schema before it is left out, where both drop it unread
	{
		name: 'keyed_record, own __proto__ key',
		schema: (l) => l.keyed_record(l.string, l.unknown),
		input: () => JSON.parse('{"a": 1, "__proto__": {"q": 1}}')
	},
	{
		name: 'keyed_record, own __proto__ key whose value is wrong',
		schema: (l) => l.keyed_record(l.string, l.number),
		input: () => JSON.parse('{"a": 1, "__proto__": "p"}')
	},
	{
		name: 'keyed_record, own __proto__ key the key schema refuses',
		schema: KEYED,
		input: () => JSON.parse('{"a": 1, "__proto__": 2}')
	},
	// and as the first option of a union that the next option's key schema
	// takes: the union goes on past the first, where both drop the key unread
	// and take the first
	{
		name: "union[keyed_record, keyed_record], own __proto__ key the first option's key refuses",
		schema: (l) =>
			l.union([
				l.keyed_record(
					l.literals(['k0', 'k1', 'z']),
					l.transform(() => null)
				),
				l.keyed_record(l.literals(['k0', '__proto__', 'renamed__proto__']), l.record(l.unknown))
			]),
		input: () => JSON.parse('{"k0": {}, "__proto__": {}}')
	},
	// and beside an object whose bare check's key is missing, which zod and
	// valibot, given the key, disagree on through the record: zod reports a
	// key outside its set as an unknown key, and valibot at the key
	{
		name: "union[keyed_record, object of a bare check and a string], own __proto__ key the record's key refuses",
		schema: (l) =>
			l.union([
				l.keyed_record(l.literals(['k0', 'k1', 'z']), l.string),
				l.strip({ a: l.check((x) => typeof x === 'string'), d: l.min_length(l.string, 0) })
			]),
		input: () => JSON.parse('{"__proto__": "x"}')
	},
	// what it is given, as a record
	{ name: 'keyed_record, symbol key', schema: KEYED, input: () => ({ a: 1, [SYMBOL]: 'x' }) },
	{
		name: 'keyed_record, non-enumerable key',
		schema: KEYED,
		input: () => with_hidden({ a: 1 }, 'Z', 'x')
	},
	{
		name: 'keyed_record, inherited key',
		schema: KEYED,
		input: () => inheriting({ Z: 'x' }, { a: 1 })
	},
	{ name: 'keyed_record, null prototype', schema: KEYED, input: () => inheriting(null, { a: 1 }) },
	{
		name: 'keyed_record, class instance',
		schema: (l) => l.keyed_record(l.string, l.string),
		input: () => new ConformancePoint()
	},
	{
		name: 'keyed_record, array',
		schema: (l) => l.keyed_record(l.string, l.unknown),
		input: () => []
	},
	{
		name: 'keyed_record, own key named constructor',
		schema: KEYED,
		input: () => ({ a: 1, constructor: 2 })
	},
	{
		name: 'keyed_record, own key named constructor, wrong',
		schema: KEYED,
		input: () => ({ a: 1, constructor: 'x' })
	},

	// arrays
	{ name: 'array of strings', schema: (l) => l.array(l.string), input: () => ['x', 'y'] },
	{
		name: 'array of strings, a hundred and one items wrong',
		schema: (l) => l.array(l.string),
		input: () => Array(101).fill(1)
	},
	// eslint-disable-next-line no-sparse-arrays
	{ name: 'array of strings, a hole', schema: (l) => l.array(l.string), input: () => ['x', , 'y'] },
	{
		name: 'array of optionals, a hole',
		schema: (l) => l.array(l.optional(l.string)),
		// eslint-disable-next-line no-sparse-arrays
		input: () => ['x', , 'y']
	},
	{
		name: 'array of optionals, a hole before an item that changes',
		schema: (l) => l.array(l.optional(l.map(l.string, (x) => x + '!'))),
		// eslint-disable-next-line no-sparse-arrays
		input: () => [, 'x']
	},
	{
		name: 'array of optionals, a hole after an item that changes',
		schema: (l) => l.array(l.optional(l.map(l.string, (x) => x + '!'))),
		// eslint-disable-next-line no-sparse-arrays
		input: () => ['x', , 'y']
	},
	{
		name: 'array of defaults, a hole',
		schema: (l) => l.array(l.with_default(l.string, 'D')),
		// eslint-disable-next-line no-sparse-arrays
		input: () => ['x', , 'y']
	},
	{
		name: 'array with another key',
		schema: (l) => l.array(l.string),
		input: () => Object.assign(['x'], { z: 1 })
	},
	{
		name: 'array with another key, an item changes',
		schema: (l) => l.array(l.map(l.string, (x) => x + '!')),
		input: () => Object.assign(['x'], { z: 1 })
	},
	{
		name: 'array of a subclass',
		schema: (l) => l.array(l.string),
		input: () => ConformanceList.from(['x'])
	},
	{
		name: 'array of a subclass, an item changes',
		schema: (l) => l.array(l.map(l.string, (x) => x + '!')),
		input: () => ConformanceList.from(['x'])
	},
	{
		name: 'array, an object like one',
		schema: (l) => l.array(l.string),
		input: () => ({ 0: 'x', length: 1 })
	},
	{ name: 'array, an item wrong', schema: (l) => l.array(l.string), input: () => ['x', 1] },
	{ name: 'array, a string', schema: (l) => l.array(l.string), input: () => 'x' },
	{ name: 'array, null', schema: (l) => l.array(l.string), input: () => null },

	// a transform between the two zeros, and a `NaN` that passes, in each container
	{ name: 'entry negated, 0', entries: NEGATED, input: () => ({ a: 0 }) },
	{ name: 'entry negated, -0', entries: NEGATED, input: () => ({ a: -0 }) },
	{
		name: 'entry negated, 0 after one that changes',
		entries: (l) => ({ b: l.map(l.number, (x) => -x), a: l.map(l.number, (x) => -x) }),
		input: () => ({ b: 1, a: 0 })
	},
	{ name: 'entry unknown, NaN', entries: (l) => ({ a: l.unknown }), input: () => ({ a: NaN }) },
	{
		name: 'record negated, both zeros',
		schema: (l) => l.record(l.map(l.number, (x) => -x)),
		input: () => ({ a: 0, b: -0 })
	},
	{ name: 'record of unknown, NaN', schema: (l) => l.record(l.unknown), input: () => ({ a: NaN }) },
	{
		name: 'array negated, both zeros',
		schema: (l) => l.array(l.map(l.number, (x) => -x)),
		input: () => [0, -0]
	},
	{ name: 'array of unknown, NaN', schema: (l) => l.array(l.unknown), input: () => [NaN] },

	// primitives
	{ name: 'number, NaN', schema: (l) => l.number, input: () => NaN },
	{ name: 'number, Infinity', schema: (l) => l.number, input: () => Infinity },
	{ name: 'number, -Infinity', schema: (l) => l.number, input: () => -Infinity },
	// what `JSON.parse` reads a number too large for a double as
	{ name: 'number, 1e999 parsed', schema: (l) => l.number, input: () => JSON.parse('1e999') },
	{
		name: 'number entry, -1e999 parsed',
		entries: (l) => ({ a: l.number }),
		input: () => JSON.parse('{"a":-1e999}')
	},
	{
		name: 'array of numbers, an Infinity',
		schema: (l) => l.array(l.number),
		input: () => [1, Infinity]
	},
	{ name: 'number, the largest double', schema: (l) => l.number, input: () => Number.MAX_VALUE },
	{ name: 'number, the smallest double', schema: (l) => l.number, input: () => Number.MIN_VALUE },
	{ name: 'number, past the safe integers', schema: (l) => l.number, input: () => 2 ** 60 },
	{ name: 'number, -0', schema: (l) => l.number, input: () => -0 },
	{ name: 'number, a string of one', schema: (l) => l.number, input: () => '1' },
	{ name: 'number, a Number object', schema: (l) => l.number, input: () => Object(1) },
	{ name: 'integer, a fraction', schema: (l) => l.integer, input: () => 1.5 },
	{ name: 'integer, past the safe ones', schema: (l) => l.integer, input: () => 2 ** 53 },
	{ name: 'integer, Infinity', schema: (l) => l.integer, input: () => Infinity },
	{ name: 'integer, the largest double', schema: (l) => l.integer, input: () => Number.MAX_VALUE },
	{ name: 'integer, the last safe one', schema: (l) => l.integer, input: () => 2 ** 53 - 1 },
	{
		name: 'integer, past the safe ones, negative',
		schema: (l) => l.integer,
		input: () => -(2 ** 53)
	},
	{ name: 'integer, NaN', schema: (l) => l.integer, input: () => NaN },
	{ name: 'integer, a string', schema: (l) => l.integer, input: () => '1' },
	{ name: 'integer, -0', schema: (l) => l.integer, input: () => -0 },
	{ name: 'safe_integer, a fraction', schema: (l) => l.safe_integer, input: () => 1.5 },
	{
		name: 'safe_integer, the last safe one',
		schema: (l) => l.safe_integer,
		input: () => 2 ** 53 - 1
	},
	{
		name: 'safe_integer, the first safe one',
		schema: (l) => l.safe_integer,
		input: () => -(2 ** 53 - 1)
	},
	{ name: 'safe_integer, past the safe ones', schema: (l) => l.safe_integer, input: () => 2 ** 53 },
	{
		name: 'safe_integer, past the safe ones, negative',
		schema: (l) => l.safe_integer,
		input: () => -(2 ** 53)
	},
	{
		name: 'safe_integer, the largest double',
		schema: (l) => l.safe_integer,
		input: () => Number.MAX_VALUE
	},
	{ name: 'safe_integer, Infinity', schema: (l) => l.safe_integer, input: () => Infinity },
	{ name: 'safe_integer, NaN', schema: (l) => l.safe_integer, input: () => NaN },
	{ name: 'safe_integer, a string', schema: (l) => l.safe_integer, input: () => '1' },
	{
		name: 'uuid, v1',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-12d3-a456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, v4',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-42d3-a456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, v7',
		schema: (l) => l.uuid,
		input: () => '017f22e2-79b0-7cc3-98c4-dc0c0c07398f',
		also: BOTH
	},
	{
		name: 'uuid, v8',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-82d3-a456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, version 0',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-02d3-a456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, version 9',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-92d3-a456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, version f',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-f2d3-a456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, variant 7',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-42d3-7456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, variant c',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-42d3-c456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, variant B',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-42d3-B456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, uppercase v4',
		schema: (l) => l.uuid,
		input: () => '123E4567-E89B-42D3-A456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, nil',
		schema: (l) => l.uuid,
		input: () => '00000000-0000-0000-0000-000000000000',
		also: BOTH
	},
	{
		name: 'uuid, max',
		schema: (l) => l.uuid,
		input: () => 'ffffffff-ffff-ffff-ffff-ffffffffffff',
		also: BOTH
	},
	{
		name: 'uuid, max uppercase',
		schema: (l) => l.uuid,
		input: () => 'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF',
		also: BOTH
	},
	{
		name: 'uuid, max mixed case',
		schema: (l) => l.uuid,
		input: () => 'ffffffff-FFFF-ffff-FFFF-ffffffffffff',
		also: BOTH
	},
	{
		name: 'uuid, braced',
		schema: (l) => l.uuid,
		input: () => '{123e4567-e89b-42d3-a456-426614174000}',
		also: BOTH
	},
	{
		name: 'uuid, no dashes',
		schema: (l) => l.uuid,
		input: () => '123e4567e89b42d3a456426614174000',
		also: BOTH
	},
	{
		name: 'uuid, a urn',
		schema: (l) => l.uuid,
		input: () => 'urn:uuid:123e4567-e89b-42d3-a456-426614174000',
		also: BOTH
	},
	{
		name: 'uuid, a trailing newline',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-42d3-a456-426614174000\n',
		also: BOTH
	},
	{
		name: 'uuid, a fullwidth digit',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-42d3-a456-42661417400\uff10',
		also: BOTH
	},
	{
		name: 'uuid, too short',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-42d3-a456-42661417400',
		also: BOTH
	},
	{
		name: 'uuid, too long',
		schema: (l) => l.uuid,
		input: () => '123e4567-e89b-42d3-a456-4266141740000',
		also: BOTH
	},
	{ name: 'uuid, a number', schema: (l) => l.uuid, input: () => 1, also: BOTH },
	{
		name: 'uuid, an array of a uuid',
		schema: (l) => l.uuid,
		input: () => ['123e4567-e89b-42d3-a456-426614174000'],
		also: BOTH
	},
	{ name: 'uuid, null', schema: (l) => l.uuid, input: () => null, also: BOTH },
	{
		name: 'iso_datetime, midnight',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, a fraction of 1',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00.1Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, a fraction of 9',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00.123456789Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, a fraction of 10',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00.1234567890Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, a fraction of 30',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00.123456789012345678901234567890Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, an empty fraction',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00.Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, a comma fraction',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00,5Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, an offset',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00+01:00',
		also: BOTH
	},
	{
		name: 'iso_datetime, offset -00:00',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00-00:00',
		also: BOTH
	},
	{
		name: 'iso_datetime, an offset with no colon',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00+0100',
		also: BOTH
	},
	{
		name: 'iso_datetime, an offset of an hour',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00+01',
		also: BOTH
	},
	{
		name: 'iso_datetime, a space before the offset',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00 +01:00',
		also: BOTH
	},
	{
		name: 'iso_datetime, no seconds',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, local',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00',
		also: BOTH
	},
	{
		name: 'iso_datetime, lowercase t',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01t00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, lowercase z',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00z',
		also: BOTH
	},
	{
		name: 'iso_datetime, a space',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01 00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, February 30',
		schema: (l) => l.iso_datetime,
		input: () => '2024-02-30T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, February 29 of 2023',
		schema: (l) => l.iso_datetime,
		input: () => '2023-02-29T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, February 29 of 2024',
		schema: (l) => l.iso_datetime,
		input: () => '2024-02-29T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, February 29 of 2000',
		schema: (l) => l.iso_datetime,
		input: () => '2000-02-29T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, February 29 of 1900',
		schema: (l) => l.iso_datetime,
		input: () => '1900-02-29T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, February 29 of 0000',
		schema: (l) => l.iso_datetime,
		input: () => '0000-02-29T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, April 31',
		schema: (l) => l.iso_datetime,
		input: () => '2024-04-31T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, month 13',
		schema: (l) => l.iso_datetime,
		input: () => '2024-13-01T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, month 00',
		schema: (l) => l.iso_datetime,
		input: () => '2024-00-01T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, day 00',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-00T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, hour 24',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T24:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, minute 60',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T23:60:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, a leap second',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T23:59:60Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, year 0000',
		schema: (l) => l.iso_datetime,
		input: () => '0000-01-01T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, an expanded year',
		schema: (l) => l.iso_datetime,
		input: () => '+002024-01-01T00:00:00Z',
		also: BOTH
	},
	{
		name: 'iso_datetime, a trailing newline',
		schema: (l) => l.iso_datetime,
		input: () => '2024-01-01T00:00:00Z\n',
		also: BOTH
	},
	{
		name: 'iso_datetime, fullwidth digits',
		schema: (l) => l.iso_datetime,
		input: () => '\uff12\uff10\uff12\uff14-01-01T00:00:00Z',
		also: BOTH
	},
	{ name: 'iso_datetime, a number', schema: (l) => l.iso_datetime, input: () => 0, also: BOTH },
	{
		name: 'iso_datetime, an array of a datetime',
		schema: (l) => l.iso_datetime,
		input: () => ['2024-01-01T00:00:00Z'],
		also: BOTH
	},
	{ name: 'iso_datetime, null', schema: (l) => l.iso_datetime, input: () => null, also: BOTH },
	{
		name: 'iso_datetime, a Date',
		schema: (l) => l.iso_datetime,
		input: () => new Date(0),
		also: BOTH
	},
	{
		name: 'to_lower_case, mixed case',
		schema: (l) => l.to_lower_case(l.string),
		input: () => 'AbC-É'
	},
	{
		name: 'to_lower_case, a final sigma',
		schema: (l) => l.to_lower_case(l.string),
		input: () => 'ΑΣ ΣΑ'
	},
	{ name: 'to_lower_case, a number', schema: (l) => l.to_lower_case(l.string), input: () => 1 },
	{
		name: 'to_lower_case, then a length of the lowercase',
		schema: (l) => l.max_length(l.to_lower_case(l.string), 1),
		input: () => 'İ'
	},
	{
		name: 'to_lower_case, after a length of the input',
		schema: (l) => l.to_lower_case(l.max_length(l.string, 1)),
		input: () => 'İ'
	},
	{
		name: 'to_lower_case, then a pattern of the lowercase',
		schema: (l) => l.regex(l.to_lower_case(l.string), /^[a-z]+$/),
		input: () => 'ABC'
	},
	{
		name: 'to_lower_case, after a pattern of the input',
		schema: (l) => l.to_lower_case(l.regex(l.string, /^[A-Z]+$/)),
		input: () => 'ABC'
	},
	{
		name: 'to_lower_case of a uuid',
		schema: (l) => l.to_lower_case(l.uuid),
		input: () => '123E4567-E89B-42D3-A456-426614174ABC'
	},
	{
		name: 'to_lower_case entry',
		entries: (l) => ({ id: l.to_lower_case(l.string), n: l.optional(l.to_lower_case(l.string)) }),
		input: () => ({ id: 'A' })
	},
	{
		name: 'to_lower_case entry, already lowercase',
		entries: (l) => ({ id: l.to_lower_case(l.string) }),
		input: () => ({ id: 'a' })
	},
	{ name: 'to_integer, digits', schema: (l) => l.to_integer(l.string), input: () => '5' },
	{ name: 'to_integer, a plus', schema: (l) => l.to_integer(l.string), input: () => '+5' },
	{ name: 'to_integer, leading zeros', schema: (l) => l.to_integer(l.string), input: () => '007' },
	{ name: 'to_integer, a minus', schema: (l) => l.to_integer(l.string), input: () => '-5' },
	{ name: 'to_integer, -0', schema: (l) => l.to_integer(l.string), input: () => '-0' },
	{ name: 'to_integer, -000', schema: (l) => l.to_integer(l.string), input: () => '-000' },
	{ name: 'to_integer, +0', schema: (l) => l.to_integer(l.string), input: () => '+0' },
	{ name: 'to_integer, empty', schema: (l) => l.to_integer(l.string), input: () => '' },
	{ name: 'to_integer, a space before', schema: (l) => l.to_integer(l.string), input: () => ' 5' },
	{
		name: 'to_integer, a tab and a newline around',
		schema: (l) => l.to_integer(l.string),
		input: () => '\t5\n'
	},
	{
		name: 'to_integer, U+0085 before',
		schema: (l) => l.to_integer(l.string),
		input: () => '\u00855'
	},
	{
		name: 'to_integer, U+FEFF before',
		schema: (l) => l.to_integer(l.string),
		input: () => '\ufeff5'
	},
	{ name: 'to_integer, an exponent', schema: (l) => l.to_integer(l.string), input: () => '1e3' },
	{ name: 'to_integer, hex', schema: (l) => l.to_integer(l.string), input: () => '0x10' },
	{ name: 'to_integer, binary', schema: (l) => l.to_integer(l.string), input: () => '0b1' },
	{ name: 'to_integer, octal', schema: (l) => l.to_integer(l.string), input: () => '0o7' },
	{ name: 'to_integer, a space alone', schema: (l) => l.to_integer(l.string), input: () => ' ' },
	{
		name: 'to_integer, a fraction of 0',
		schema: (l) => l.to_integer(l.string),
		input: () => '1.0'
	},
	{
		name: 'to_integer, a trailing point',
		schema: (l) => l.to_integer(l.string),
		input: () => '5.'
	},
	{ name: 'to_integer, a leading point', schema: (l) => l.to_integer(l.string), input: () => '.5' },
	{
		name: 'to_integer, an underscore',
		schema: (l) => l.to_integer(l.string),
		input: () => '1_000'
	},
	{ name: 'to_integer, a sign alone', schema: (l) => l.to_integer(l.string), input: () => '+' },
	{ name: 'to_integer, two signs', schema: (l) => l.to_integer(l.string), input: () => '+-5' },
	{
		name: 'to_integer, an Arabic-Indic digit',
		schema: (l) => l.to_integer(l.string),
		input: () => '\u0663'
	},
	{
		name: 'to_integer, a fullwidth digit',
		schema: (l) => l.to_integer(l.string),
		input: () => '\uff15'
	},
	{ name: 'to_integer, Infinity', schema: (l) => l.to_integer(l.string), input: () => 'Infinity' },
	{
		name: 'to_integer, the greatest safe integer',
		schema: (l) => l.to_integer(l.string),
		input: () => '9007199254740991'
	},
	{
		name: 'to_integer, the greatest safe integer, leading zeros',
		schema: (l) => l.to_integer(l.string),
		input: () => '00009007199254740991'
	},
	{
		name: 'to_integer, one past the safe integers',
		schema: (l) => l.to_integer(l.string),
		input: () => '9007199254740992'
	},
	{
		name: 'to_integer, twenty digits',
		schema: (l) => l.to_integer(l.string),
		input: () => '99999999999999999999'
	},
	{ name: 'to_integer, a number', schema: (l) => l.to_integer(l.string), input: () => 5 },
	{
		name: 'to_integer with trim, spaces around',
		schema: (l) => l.to_integer(l.string, { trim: true }),
		input: () => '\u3000 5 '
	},
	{
		name: 'to_integer with trim, a space alone',
		schema: (l) => l.to_integer(l.string, { trim: true }),
		input: () => ' '
	},
	{
		name: 'to_integer with trim, empty',
		schema: (l) => l.to_integer(l.string, { trim: true }),
		input: () => ''
	},
	{
		name: 'to_integer with trim, U+0085 before',
		schema: (l) => l.to_integer(l.string, { trim: true }),
		input: () => '\u00855'
	},
	{
		name: 'to_integer with trim, U+FEFF before',
		schema: (l) => l.to_integer(l.string, { trim: true }),
		input: () => '\ufeff5'
	},
	{
		name: 'to_integer unsigned, a minus',
		schema: (l) => l.to_integer(l.string, { unsigned: true }),
		input: () => '-5'
	},
	{
		name: 'to_integer unsigned, -0',
		schema: (l) => l.to_integer(l.string, { unsigned: true }),
		input: () => '-0'
	},
	{
		name: 'to_integer unsigned, +0',
		schema: (l) => l.to_integer(l.string, { unsigned: true }),
		input: () => '+0'
	},
	{
		name: 'to_integer, then a bound',
		schema: (l) => l.max_value(l.to_integer(l.string), 10),
		input: () => '11'
	},
	{
		name: 'to_integer entry',
		entries: (l) => ({ n: l.to_integer(l.string), m: l.optional(l.to_integer(l.string)) }),
		input: () => ({ n: '12' })
	},
	{
		name: 'to_integer entry, wrong',
		entries: (l) => ({ n: l.to_integer(l.string) }),
		input: () => ({ n: '1e3' })
	},
	{
		name: 'to_integer entry, key missing',
		entries: (l) => ({ n: l.to_integer(l.string) }),
		input: () => ({})
	},
	{
		name: 'array of to_integer, an item wrong',
		schema: (l) => l.array(l.to_integer(l.string)),
		input: () => ['1', 'x', '3']
	},
	{
		name: 'uuid entry and iso_datetime entry',
		entries: (l) => ({ id: l.uuid, at: l.optional(l.iso_datetime) }),
		input: () => ({ id: '123e4567-e89b-42d3-a456-426614174000', at: '2024-01-01T00:00:00Z' })
	},
	{
		name: 'uuid entry and iso_datetime entry, both wrong',
		entries: (l) => ({ id: l.uuid, at: l.optional(l.iso_datetime) }),
		input: () => ({ id: '123e4567-e89b-42d3-a456-42661417400', at: '2024-13-01T00:00:00Z' })
	},
	{
		name: 'union[uuid, iso_datetime], a datetime',
		schema: (l) => l.union([l.uuid, l.iso_datetime]),
		input: () => '2024-01-01T00:00:00Z'
	},
	{
		name: 'union[uuid, iso_datetime], neither',
		schema: (l) => l.union([l.uuid, l.iso_datetime]),
		input: () => '2024-01-01T00:00:00'
	},
	{ name: 'string, a String object', schema: (l) => l.string, input: () => Object('x') },
	{ name: 'boolean, 0', schema: (l) => l.boolean, input: () => 0 },
	{ name: 'bigint, a number', schema: (l) => l.bigint, input: () => 1 },
	{ name: 'bigint, a bigint', schema: (l) => l.bigint, input: () => 1n },
	{ name: 'literal 0, -0', schema: (l) => l.literal(0), input: () => -0 },
	{ name: 'literal NaN, NaN', schema: (l) => l.literal(NaN), input: () => NaN },
	{ name: 'literal NaN, a number', schema: (l) => l.literal(NaN), input: () => 1 },
	{ name: 'literal 1, NaN', schema: (l) => l.literal(1), input: () => NaN },
	// a literal of an infinity is not a `number`
	{
		name: 'literal Infinity, Infinity',
		schema: (l) => l.literal(Infinity),
		input: () => Infinity
	},
	{
		name: 'literal Infinity, -Infinity',
		schema: (l) => l.literal(Infinity),
		input: () => -Infinity
	},
	{
		name: 'literals with Infinity, Infinity',
		schema: (l) => l.literals([Infinity, 1]),
		input: () => Infinity
	},
	{
		name: 'literal "x", a String object',
		schema: (l) => l.literal('x'),
		input: () => Object('x')
	},
	{ name: 'literal(undefined), null', schema: (l) => l.undef, input: () => null },
	{
		name: 'literals, a value not among them',
		schema: (l) => l.literals(['x', 'y']),
		input: () => 'z'
	},
	{ name: 'literals with NaN, NaN', schema: (l) => l.literals([NaN, 1]), input: () => NaN },
	{ name: 'literals with 0, -0', schema: (l) => l.literals([0, 1]), input: () => -0 },
	{ name: 'unknown, undefined', schema: (l) => l.unknown, input: () => undefined },
	{ name: 'optional(string), null', schema: (l) => l.optional(l.string), input: () => null },
	{
		name: 'nullable(string), undefined',
		schema: (l) => l.nullable(l.string),
		input: () => undefined
	},
	{
		name: 'default, undefined',
		schema: (l) => l.with_default(l.string, 'D'),
		input: () => undefined
	},
	{ name: 'default, null', schema: (l) => l.with_default(l.string, 'D'), input: () => null },
	{
		name: 'default_fn, undefined',
		schema: (l) => l.with_default_fn(l.string, () => 'D'),
		input: () => undefined
	},
	{
		name: 'default_fn, null',
		schema: (l) => l.with_default_fn(l.string, () => 'D'),
		input: () => null
	},
	// whether the default a parse fills in is the one given, an array, which
	// would then be shared by every output it is filled into
	{
		name: 'default of an array, the one given',
		schema: (l) => l.map(l.with_default(l.array(l.string), SHARED), (x) => x === SHARED),
		input: () => undefined
	},
	{
		name: 'default of an array entry, the one given',
		schema: (l) =>
			l.map(l.strip({ a: l.with_default(l.array(l.string), SHARED) }), (o) => o.a === SHARED),
		input: () => ({})
	},
	// and of one made by a function, which is what it returned, unvalidated
	{
		name: 'default_fn of an array entry, the one made',
		schema: (l) =>
			l.map(
				l.strip({ a: l.with_default_fn(l.array(l.string), () => SHARED) }),
				(o) => o.a === SHARED
			),
		input: () => ({})
	},

	// unions, pipes, and the actions alone
	{
		name: 'union, no option',
		schema: (l) => l.union([l.string, l.number]),
		input: () => true
	},
	{
		name: 'union, one option near',
		schema: (l) => l.union([l.strict({ a: l.string }), l.string]),
		input: () => ({ a: 1 })
	},
	{
		name: 'union in an object, no option',
		schema: (l) => l.strict({ u: l.union([l.string, l.number]) }),
		input: () => ({ u: true })
	},
	{
		name: 'union, the first option that matches',
		schema: (l) => l.union([l.strip({ a: l.string }), l.loose({ a: l.string })]),
		input: () => ({ a: 'x', z: 1 })
	},
	// an option with the input's type at every depth that fails only a check
	// inside, which both report at its path
	{
		name: 'union, an object option fails a check inside',
		schema: (l) => l.union([l.string, l.strict({ a: l.refine(l.string, () => false) })]),
		input: () => ({ a: 'x' })
	},
	{
		name: 'union in an object, an object option fails a check inside',
		schema: (l) =>
			l.strict({ u: l.union([l.string, l.strict({ a: l.refine(l.string, () => false) })]) }),
		input: () => ({ u: { a: 'x' } })
	},
	{
		name: 'union, an array option fails a check inside',
		schema: (l) => l.union([l.string, l.array(l.refine(l.string, () => false))]),
		input: () => ['x']
	},
	{
		name: 'union, a record option fails a check inside',
		schema: (l) => l.union([l.string, l.record(l.refine(l.string, () => false))]),
		input: () => ({ k: 'x' })
	},
	// a union of one option, which both run as the option itself
	{
		name: 'union of one option, which fails',
		schema: (l) => l.union([l.strict({ a: l.string })]),
		input: () => ({ a: 1 })
	},
	// the same option of the wrong type inside, which all three report at the union
	{
		name: 'union, an object option of the wrong type inside',
		schema: (l) => l.union([l.string, l.strict({ a: l.strict({ b: l.string }) })]),
		input: () => ({ a: { b: 1 } })
	},
	{
		name: 'tagged_union, the first option',
		schema: TAGGED_UNION,
		input: () => ({ t: 'a', x: 'x' })
	},
	{
		name: 'tagged_union, the second option, a default',
		schema: TAGGED_UNION,
		input: () => ({ t: 'b' })
	},
	{
		name: 'tagged_union, no option has the value',
		schema: TAGGED_UNION,
		input: () => ({ t: 'c' })
	},
	{ name: 'tagged_union, key missing', schema: TAGGED_UNION, input: () => ({ x: 'x' }) },
	{
		name: 'tagged_union, a literals discriminator',
		schema: TAGGED_UNION_LITERALS,
		input: () => ({ t: 'a', x: 'x' })
	},
	{
		name: 'tagged_union, a literals discriminator, the other option',
		schema: TAGGED_UNION_LITERALS,
		input: () => ({ t: 'c' })
	},
	{
		name: 'tagged_union, an optional(literal) discriminator',
		schema: TAGGED_UNION_OPTIONAL,
		input: () => ({ t: 'a', x: 'x' })
	},
	{
		name: 'tagged_union, an optional(literal) discriminator, key missing',
		schema: TAGGED_UNION_OPTIONAL,
		input: () => ({ x: 'x' })
	},
	{
		name: 'tagged_union, a literal(undefined) discriminator, key missing',
		schema: TAGGED_UNION_UNDEFINED,
		input: () => ({ x: 'x' })
	},
	{
		name: 'tagged_union, a literal(undefined) discriminator, key undefined',
		schema: TAGGED_UNION_UNDEFINED,
		input: () => ({ t: undefined, x: 'x' })
	},
	{
		name: 'tagged_union, a literal(undefined) discriminator, key inherited',
		schema: TAGGED_UNION_UNDEFINED,
		input: () => inheriting({ t: undefined }, { x: 'x' })
	},
	{
		name: 'tagged_union, a literal(undefined) discriminator, the other option',
		schema: TAGGED_UNION_UNDEFINED,
		input: () => ({ t: 'b' })
	},
	{
		name: 'tagged_union, a literal(undefined) discriminator, key missing, an entry wrong',
		schema: TAGGED_UNION_UNDEFINED,
		input: () => ({ x: 1 })
	},
	{
		name: 'tagged_union, key inherited',
		schema: TAGGED_UNION,
		input: () => inheriting({ t: 'b' })
	},
	{ name: 'tagged_union, an entry wrong', schema: TAGGED_UNION, input: () => ({ t: 'a', x: 1 }) },
	{
		name: 'tagged_union, unknown key',
		schema: TAGGED_UNION,
		input: () => ({ t: 'a', x: 'x', z: 1 })
	},
	{ name: 'tagged_union, null', schema: TAGGED_UNION, input: () => null },
	{ name: 'tagged_union, array', schema: TAGGED_UNION, input: () => [] },
	{
		name: 'tagged_union, array with the key',
		schema: TAGGED_UNION,
		input: () => Object.assign([], { t: 'b' })
	},
	{
		name: 'a check that fails',
		schema: (l) => l.refine(l.string, () => false),
		input: () => 'x'
	},
	{
		name: 'a check after a schema that fails',
		schema: (l) =>
			l.refine(l.string, (x) => {
				// reached only by a library that goes on after a failure
				if (typeof x !== 'string') throw new Error('ran on a value its schema refused');
				return true;
			}),
		input: () => 1
	},
	// a check after a container one of whose items fails only a check, which
	// both run and report too
	{
		name: 'a check after an object whose entry fails a check',
		schema: (l) => l.refine(l.strict({ a: l.refine(l.string, () => false) }), () => false),
		input: () => ({ a: 'x' })
	},
	{
		name: 'a check after an array whose item fails a check',
		schema: (l) => l.refine(l.array(l.refine(l.string, () => false)), () => false),
		input: () => ['x']
	},
	{
		name: 'a check after a record whose value fails a check',
		schema: (l) => l.refine(l.record(l.refine(l.string, () => false)), () => false),
		input: () => ({ k: 'x' })
	},
	// the same with the entry of the wrong type, after which none of the three runs it
	{
		name: 'a check after an object whose entry is of the wrong type',
		schema: (l) => l.refine(l.strict({ a: l.string }), () => false),
		input: () => ({ a: 1 })
	},
	// and with an unknown key, after which zod runs it and valibot does not
	{
		name: 'a check after an object with an unknown key',
		schema: (l) => l.refine(l.strict({ a: l.string }), () => false),
		input: () => ({ a: 'x', z: 1 })
	},
	{
		name: 'a check after a strict object of a bare check entry, key missing, an unknown key',
		schema: (l) => l.refine(l.strict({ a: l.check(() => true) }), () => false),
		input: () => ({ z: 1 })
	},
	// a check after an object whose missing key is an `unknown`'s, then a check
	// that fails: zod runs both checks, and valibot stops at the key
	{
		name: 'a check after an object of unknown then a check that fails, key missing',
		schema: (l) => l.refine(l.strip({ a: l.refine(l.unknown, () => false) }), () => false),
		input: () => ({})
	},
	{
		name: 'a check after an object of a bare check and a transform then a check that fails, keys missing',
		schema: (l) =>
			l.refine(
				l.strip({
					a: l.check(() => true),
					b: l.refine(
						l.transform((x: unknown) => x),
						() => false
					)
				}),
				() => false
			),
		input: () => ({})
	},
	{
		name: 'a check after an array of an object of a bare check and a transform then a check that fails, keys missing',
		schema: (l) =>
			l.refine(
				l.array(
					l.strip({
						a: l.check(() => true),
						b: l.refine(
							l.transform((x: unknown) => x),
							() => false
						)
					})
				),
				() => false
			),
		input: () => [{}]
	},
	{
		name: 'a check after an object of a bare check and unknown then a check that fails, keys missing',
		schema: (l) =>
			l.refine(
				l.strip({ a: l.check(() => true), b: l.refine(l.unknown, () => false) }),
				() => false
			),
		input: () => ({})
	},
	// a length check after an array whose item is wrong: zod checks a too long
	// array's length before its items, and reports only that
	{
		name: 'a max_length after an array too long, an item wrong',
		schema: (l) => l.max_length(l.array(l.number), 1),
		input: () => ['x', 1]
	},
	// and an item of whose own key named `prototype` the same is true
	{
		name: 'a max_length after an array too long, an item with an own key named prototype, a max_length after an array too long, an item wrong',
		schema: (l) => l.max_length(l.array(l.record(l.max_length(l.array(l.string), 0))), 0),
		input: () => [{ prototype: [1] }]
	},
	// and with an infinity, which zod's `number` refuses and valibot's takes
	{
		name: 'a max_length after an array too long, an Infinity item',
		schema: (l) => l.max_length(l.array(l.number), 1),
		input: () => [Infinity, 1]
	},
	// and with an item both refuse beside it, which valibot alone reports
	{
		name: 'a max_length after an array too long, an Infinity item and an item wrong',
		schema: (l) => l.max_length(l.array(l.number), 1),
		input: () => [Infinity, 'x']
	},
	// and with another item zod refuses and valibot takes
	{
		name: 'a max_length after an array too long, an array item of an object',
		schema: (l) => l.max_length(l.array(l.strip({})), 1),
		input: () => [[], {}]
	},
	{
		name: 'a max_length after an array too long, an array item of a record',
		schema: (l) => l.max_length(l.array(l.record(l.string)), 1),
		input: () => [[], {}]
	},
	{
		name: 'a max_length after an array too long, an array item of an object with a rest',
		schema: (l) => l.max_length(l.array(l.rest({}, l.string)), 1),
		input: () => [[], {}]
	},
	{
		name: 'a max_length after an array too long, an item with an own key named constructor, wrong',
		schema: (l) => l.max_length(l.array(l.rest({}, l.number)), 1),
		input: () => [{ constructor: 'x' }, {}]
	},
	{
		name: 'a max_length after an array too long, an item with an own key named prototype, wrong',
		schema: (l) => l.max_length(l.array(l.record(l.number)), 1),
		input: () => [{ prototype: 'x' }, {}]
	},
	{
		name: 'a min_length after an array too short, an item wrong',
		schema: (l) => l.min_length(l.array(l.number), 2),
		input: () => ['x']
	},
	{
		name: 'min_length, a string too short',
		schema: (l) => l.min_length(l.string, 2),
		input: () => 'x'
	},
	{
		name: 'max_length, a string of a surrogate pair',
		schema: (l) => l.max_length(l.string, 1),
		input: () => '\uD83D\uDE00'
	},
	{
		name: 'max_length, an array too long',
		schema: (l) => l.max_length(l.array(l.number), 1),
		input: () => [1, 2]
	},
	{ name: 'min_value, a bigint below', schema: (l) => l.min_value(l.bigint, 1n), input: () => 0n },
	{ name: 'min_value, a number below', schema: (l) => l.min_value(l.number, 1), input: () => 0.5 },
	{ name: 'min_value, a number at it', schema: (l) => l.min_value(l.number, 1), input: () => 1 },
	{ name: 'max_value, a number above', schema: (l) => l.max_value(l.number, 1), input: () => 1.5 },
	{ name: 'max_value, a number at it', schema: (l) => l.max_value(l.number, 1), input: () => 1 },
	{ name: 'max_value, a bigint above', schema: (l) => l.max_value(l.bigint, 1n), input: () => 2n },
	{ name: 'max_value, -0 at 0', schema: (l) => l.max_value(l.number, 0), input: () => -0 },
	{
		name: 'min_value, past the safe integers',
		schema: (l) => l.min_value(l.integer, 2 ** 53),
		input: () => 2 ** 53 + 2
	},
	{ name: 'regex, a match', schema: (l) => l.regex(l.string, /x/), input: () => 'ax' },
	{
		name: 'regex, a lone surrogate',
		schema: (l) => l.regex(l.string, /\uD800/),
		input: () => '\uD800'
	},
	{ name: 'regex, a number', schema: (l) => l.regex(l.string, /5/), input: () => 5 },
	{ name: 'a transform', schema: (l) => l.map(l.string, (x) => x + '!'), input: () => 'x' },
	{ name: 'a bare check', schema: (l) => l.check(() => true), input: () => undefined },
	{ name: 'a bare transform', schema: (l) => l.transform(() => 'T'), input: () => undefined },
	{ name: 'lazy', schema: (l) => l.lazy(() => l.string), input: () => 1 },

	// an object with a schema for its other keys, `a` and then numbers, and the
	// same with a default to fill, so with an output that isn't the input
	// arktype's `[string]` index holds the named keys to it too; a lookahead regex
	// index could express it, left out as arktype's `record` and `array` are
	{ name: 'rest', schema: REST, input: () => ({ a: 'x', z: 1 }), also: ['typebox'] },
	{ name: 'rest, no other key', schema: REST, input: () => ({ a: 'x' }) },
	{
		name: 'rest, a key wrong',
		schema: REST,
		input: () => ({ a: 'x', z: 'z' }),
		also: ['typebox']
	},
	{ name: 'rest, the entry missing', schema: REST, input: () => ({ z: 1 }) },
	{
		name: 'rest, the entries out of order',
		schema: (l) => l.rest({ a: l.string, b: l.optional(l.string) }, l.number),
		input: () => ({ b: 'y', z: 1, a: 'x' })
	},
	{
		name: 'rest, the entry and keys wrong',
		schema: REST,
		input: () => ({ y: 'y', a: 1, z: 'z', w: 2 })
	},
	{ name: 'rest, a key undefined', schema: REST, input: () => ({ a: 'x', z: undefined }) },
	{
		name: 'rest of optionals, a key undefined',
		schema: (l) => l.rest({ a: l.string }, l.optional(l.number)),
		input: () => ({ a: 'x', z: undefined })
	},
	{ name: 'rest, a default', schema: REST_DEFAULT, input: () => ({ y: 1, a: 'x', z: 2 }) },
	{
		name: 'rest, a key that changes',
		schema: (l) =>
			l.rest(
				{ a: l.string },
				l.map(l.string, (x) => x + '!')
			),
		input: () => ({ y: 'y', a: 'x', z: 'z' })
	},
	{ name: 'rest, empty schema', schema: (l) => l.rest({}, l.number), input: () => ({ z: 1 }) },
	{
		name: 'rest, own key named constructor',
		schema: REST,
		input: () => ({ a: 'x', constructor: 1 })
	},
	{
		name: 'rest, own key named prototype',
		schema: REST,
		input: () => ({ a: 'x', prototype: 1 })
	},
	{
		name: 'rest, own key named constructor, wrong',
		schema: REST,
		input: () => ({ a: 'x', constructor: 'c' })
	},
	// whose string is a surrogate pair, which zod's `max_length` counts as one
	{
		name: 'rest, own key named constructor, a surrogate pair too long',
		schema: (l) => l.rest({ a: l.string }, l.max_length(l.string, 1)),
		input: () => ({ constructor: '\uD83D\uDE00' })
	},
	// and whose value valibot refuses and zod takes, given it
	{
		name: 'rest, own key named constructor, a default of a transform to undefined then a check',
		schema: (l) =>
			l.rest(
				{ a: l.string },
				l.refine(
					l.with_default(
						l.transform(() => undefined),
						'x'
					),
					(x) => !!x
				)
			),
		input: () => ({ constructor: 'x' })
	},
	{
		name: 'rest, own key named prototype, wrong',
		schema: REST,
		input: () => ({ a: 'x', prototype: 'p' })
	},
	{
		name: 'rest, own key named toString, wrong',
		schema: REST,
		input: () => ({ a: 'x', toString: 't' })
	},
	{
		name: 'rest, a default, own key named constructor',
		schema: REST_DEFAULT,
		input: () => ({ a: 'x', constructor: 1 })
	},
	{
		name: 'rest, inherited key',
		schema: REST,
		input: () => inheriting({ z: 1 }, { a: 'x' })
	},
	{
		name: 'rest, inherited key, wrong',
		schema: REST,
		input: () => inheriting({ z: 'z' }, { a: 'x' })
	},
	{
		name: 'rest, a default, inherited key',
		schema: REST_DEFAULT,
		input: () => inheriting({ z: 1 }, { a: 'x' })
	},
	{
		name: 'rest, a default, inherited key, wrong',
		schema: REST_DEFAULT,
		input: () => inheriting({ z: 'z' }, { a: 'x' })
	},
	{
		name: 'rest, inherited __proto__ key',
		schema: REST,
		input: () => inheriting(JSON.parse('{"__proto__": 1}'), { a: 'x' })
	},
	{
		name: 'rest, own __proto__ key',
		schema: REST,
		input: () => JSON.parse('{"a": "x", "__proto__": 1}')
	},
	{
		name: 'rest, own __proto__ key, wrong',
		schema: REST,
		input: () => JSON.parse('{"a": "x", "__proto__": {"q": 1}}')
	},
	{
		name: 'rest, a default, own __proto__ key, wrong',
		schema: REST_DEFAULT,
		input: () => JSON.parse('{"a": "x", "__proto__": "p", "z": 1}')
	},
	{ name: 'rest, symbol key', schema: REST, input: () => ({ a: 'x', [SYMBOL]: 's' }) },
	{
		name: 'rest, non-enumerable key',
		schema: REST,
		input: () => with_hidden({ a: 'x' }, 'z', 'z')
	},
	{ name: 'rest, null prototype', schema: REST, input: () => inheriting(null, { a: 'x', z: 1 }) },
	{ name: 'rest, class instance', schema: REST, input: () => new ConformancePoint() },
	{ name: 'rest, array', schema: REST, input: () => [], also: ['typebox'] },
	{ name: 'rest, array with the key', schema: REST, input: () => Object.assign([], { a: 'x' }) },
	{ name: 'rest, array, empty schema', schema: (l) => l.rest({}, l.number), input: () => [1] },
	{ name: 'rest, null', schema: REST, input: () => null }
];

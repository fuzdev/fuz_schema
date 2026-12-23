import { describe, test, assert } from 'vitest';

import * as s from '#lib/schema.ts';
import {
	SCHEMA_JSON_REFUSED_KEYS,
	SCHEMA_JSON_MAX_DEPTH,
	SCHEMA_JSON_MAX_NESTING,
	to_schema_json,
	type SchemaJsonNode
} from '#lib/schema_json.ts';
import { assert_throws_exactly } from './schema_test_helpers.ts';

const node = (schema: s.AnySchema): SchemaJsonNode => to_schema_json(schema).schema;

const STRING = { kind: 'string' };
const NUMBER = { kind: 'number' };

describe('to_schema_json', () => {
	test('a message around an unknown entry is written as the unknown it behaves as', () => {
		// the form has no `message`, so what is written must give the verdicts of what was given
		for (const factory of [s.object, s.strip_object, s.loose_object]) {
			const Given = factory({ a: s.message(s.unknown, 'm') });
			const Written = factory({ a: s.unknown });
			assert.deepEqual(to_schema_json(Given), to_schema_json(Written), Given.kind);
			assert.deepEqual(node(Given).def, { a: { kind: 'unknown' } }, Given.kind);
			for (const input of [{}, { a: undefined }, { a: null }, Object.create({ a: undefined })]) {
				assert.strictEqual(s.is(Given, input), s.is(Written, input), Given.kind);
				assert.strictEqual(s.parse(Given, input).ok, s.parse(Written, input).ok, Given.kind);
			}
			assert(!s.is(Given, {}), Given.kind);
			assert(s.is(Given, { a: undefined }), Given.kind);
		}
	});

	test('writes a kind with no def as its kind alone', () => {
		for (const schema of [
			s.string,
			s.number,
			s.boolean,
			s.bigint,
			s.unknown,
			s.integer,
			s.safe_integer
		]) {
			assert.deepEqual(to_schema_json(schema), { schema: { kind: schema.kind } });
		}
	});

	test('writes the format tests as their kind alone, in a pipe of a string', () => {
		assert.deepEqual(node(s.pipe(s.string, s.uuid, s.iso_datetime, s.min_length(1))), {
			kind: 'pipe',
			def: [
				{ kind: 'string' },
				{ kind: 'uuid' },
				{ kind: 'iso_datetime' },
				{ kind: 'min_length', def: 1 }
			]
		});
	});

	test('writes to_lower_case as its kind alone, in a pipe of a string', () => {
		assert.deepEqual(node(s.pipe(s.string, s.uuid, s.to_lower_case, s.max_length(36))), {
			kind: 'pipe',
			def: [
				{ kind: 'string' },
				{ kind: 'uuid' },
				{ kind: 'to_lower_case' },
				{ kind: 'max_length', def: 36 }
			]
		});
	});

	test('writes negative zero as the zero it equals', () => {
		assert.strictEqual(JSON.stringify(node(s.literal(-0))), '{"kind":"literal","def":0}');
		assert(Object.is(node(s.literal(-0)).def, 0));
		assert(Object.is((node(s.literals([-0])).def as Array<unknown>)[0], 0));
		assert(Object.is((node(s.pipe(s.number, s.min_value(-0))).def as Array<any>)[1].def, 0));
		const with_default = node(s.with_default(s.unknown, [-0])).def as { value: Array<unknown> };
		assert(Object.is(with_default.value[0], 0));
	});

	test('writes literals as they are', () => {
		assert.deepEqual(node(s.literal('a')), { kind: 'literal', def: 'a' });
		assert.deepEqual(node(s.literal(1.5)), { kind: 'literal', def: 1.5 });
		assert.deepEqual(node(s.literal(false)), { kind: 'literal', def: false });
		assert.deepEqual(node(s.literal(null)), { kind: 'literal', def: null });
		assert.deepEqual(node(s.literals(['a', 1, null, true])), {
			kind: 'literals',
			def: ['a', 1, null, true]
		});
		assert.deepEqual(node(s.literals([])), { kind: 'literals', def: [] });
		// a null literal keeps its def, which is what tells it from `undefined`
		assert.strictEqual(JSON.stringify(node(s.literal(null))), '{"kind":"literal","def":null}');
	});

	test('writes wrappers with their schema under schema', () => {
		assert.deepEqual(node(s.optional(s.string)), { kind: 'optional', def: { schema: STRING } });
		assert.deepEqual(node(s.nullable(s.string)), { kind: 'nullable', def: { schema: STRING } });
		assert.deepEqual(node(s.with_default(s.number, 0)), {
			kind: 'with_default',
			def: { schema: NUMBER, value: 0 }
		});
		assert.deepEqual(node(s.with_default(s.unknown, { a: [1, null, 'x', { b: true }] })), {
			kind: 'with_default',
			def: { schema: { kind: 'unknown' }, value: { a: [1, null, 'x', { b: true }] } }
		});
	});

	test('writes containers', () => {
		assert.deepEqual(node(s.object({ id: s.number, name: s.string })), {
			kind: 'object',
			def: { id: NUMBER, name: STRING }
		});
		assert.deepEqual(node(s.loose_object({ id: s.number })), {
			kind: 'loose_object',
			def: { id: NUMBER }
		});
		assert.deepEqual(node(s.strip_object({})), { kind: 'strip_object', def: {} });
		assert.deepEqual(node(s.record(s.number)), { kind: 'record', def: NUMBER });
		assert.deepEqual(node(s.array(s.string)), { kind: 'array', def: STRING });
		assert.deepEqual(node(s.union([s.string, s.number])), {
			kind: 'union',
			def: [STRING, NUMBER]
		});
		assert.deepEqual(node(s.union([])), { kind: 'union', def: [] });
		assert.deepEqual(
			node(
				s.tagged_union('kind', [
					s.object({ kind: s.literal('a') }),
					s.loose_object({ kind: s.literal(1), n: s.number })
				])
			),
			{
				kind: 'tagged_union',
				def: {
					key: 'kind',
					options: [
						{ kind: 'object', def: { kind: { kind: 'literal', def: 'a' } } },
						{ kind: 'loose_object', def: { kind: { kind: 'literal', def: 1 }, n: NUMBER } }
					]
				}
			}
		);
	});

	test('keeps the order of entries', () => {
		const json = node(s.object({ b: s.string, a: s.string, c: s.string }));
		assert.deepEqual(Object.keys(json.def as object), ['b', 'a', 'c']);
	});

	test('writes pipes and actions', () => {
		assert.deepEqual(node(s.pipe(s.number, s.integer, s.min_value(0), s.max_value(150))), {
			kind: 'pipe',
			def: [
				NUMBER,
				{ kind: 'integer' },
				{ kind: 'min_value', def: 0 },
				{ kind: 'max_value', def: 150 }
			]
		});
		assert.deepEqual(node(s.pipe(s.string, s.min_length(1), s.max_length(50))), {
			kind: 'pipe',
			def: [STRING, { kind: 'min_length', def: 1 }, { kind: 'max_length', def: 50 }]
		});
		assert.deepEqual(node(s.pipe(s.array(s.string), s.max_length(1.5))), {
			kind: 'pipe',
			def: [
				{ kind: 'array', def: STRING },
				{ kind: 'max_length', def: 1.5 }
			]
		});
		// a pipe, or a number test, fixes the type as well as the schema it starts with
		assert.deepEqual(node(s.pipe(s.pipe(s.string, s.min_length(1)), s.max_length(2))), {
			kind: 'pipe',
			def: [
				{ kind: 'pipe', def: [STRING, { kind: 'min_length', def: 1 }] },
				{ kind: 'max_length', def: 2 }
			]
		});
		assert.deepEqual(node(s.pipe(s.integer, s.min_value(0))), {
			kind: 'pipe',
			def: [{ kind: 'integer' }, { kind: 'min_value', def: 0 }]
		});
		assert.deepEqual(node(s.array(s.safe_integer)), {
			kind: 'array',
			def: { kind: 'safe_integer' }
		});
	});

	test('names what a lazy defers to', () => {
		interface Tree {
			children: Array<Tree>;
		}
		const tree: s.Schema<Tree> = s.object({ children: s.array(s.lazy(() => tree)) });
		assert.deepEqual(to_schema_json(tree), {
			schema: {
				kind: 'object',
				def: { children: { kind: 'array', def: { kind: 'lazy', def: '$0' } } }
			},
			defs: {
				$0: {
					kind: 'object',
					def: { children: { kind: 'array', def: { kind: 'lazy', def: '$0' } } }
				}
			}
		});
	});

	test('a lazy at the root is a name', () => {
		const json: s.AnySchema = s.lazy(() => s.union([s.string, s.array(json)]));
		assert.deepEqual(to_schema_json(json), {
			schema: { kind: 'lazy', def: '$0' },
			defs: {
				$0: { kind: 'union', def: [STRING, { kind: 'array', def: { kind: 'lazy', def: '$0' } }] }
			}
		});
	});

	test('names are in the order they are met, and shared by lazies that defer to one schema', () => {
		const leaf = s.object({ v: s.number });
		const b: s.AnySchema = s.object({ a: s.optional(s.lazy(() => a)) });
		const a: s.AnySchema = s.object({
			leaf: s.lazy(() => leaf),
			b: s.optional(s.lazy(() => b)),
			other_leaf: s.lazy(() => leaf)
		});
		const json = to_schema_json(a);
		assert.deepEqual(Object.keys(json.defs!), ['$0', '$1', '$2']);
		const def = json.schema.def as Record<string, any>;
		assert.deepEqual(def.leaf, { kind: 'lazy', def: '$0' });
		assert.deepEqual(def.other_leaf, { kind: 'lazy', def: '$0' });
		assert.deepEqual(def.b.def.schema, { kind: 'lazy', def: '$1' });
		assert.deepEqual(json.defs!.$0, { kind: 'object', def: { v: NUMBER } });
		// `b` comes back to `a`, which the root holds directly and `$2` names
		assert.deepEqual((json.defs!.$1!.def as any).a.def.schema, { kind: 'lazy', def: '$2' });
		assert.deepEqual(json.defs!.$2, json.schema);
	});

	test('a lazy that defers to a lazy names each', () => {
		const inner = s.lazy(() => s.string);
		const outer = s.lazy(() => inner);
		assert.deepEqual(to_schema_json(s.array(outer)), {
			schema: { kind: 'array', def: { kind: 'lazy', def: '$0' } },
			defs: { $0: { kind: 'lazy', def: '$1' }, $1: STRING }
		});
	});

	test('calls the function of a lazy once', () => {
		let calls = 0;
		const lazy = s.lazy(() => {
			calls++;
			return s.string;
		});
		to_schema_json(s.object({ a: lazy, b: lazy, c: s.array(lazy) }));
		assert.strictEqual(calls, 1);
	});

	test('a lazy copied by message is the same lazy', () => {
		let calls = 0;
		const lazy = s.lazy(() => {
			calls++;
			// a new schema each call, which a second call would give a second name
			return s.array(s.string);
		});
		const json = to_schema_json(s.object({ a: lazy, b: s.message(lazy, 'no') }));
		assert.strictEqual(calls, 1);
		assert.deepEqual(json.schema.def, {
			a: { kind: 'lazy', def: '$0' },
			b: { kind: 'lazy', def: '$0' }
		});
		assert.deepEqual(Object.keys(json.defs!), ['$0']);
	});

	test('a second function that returns a named schema is called once', () => {
		const target = s.string;
		let calls = 0;
		const first = s.lazy(() => target);
		const second = s.lazy(() => {
			calls++;
			return target;
		});
		// `message` copies the second's function to another lazy, which is met after it
		const json = to_schema_json(s.object({ a: first, b: second, c: s.message(second, 'no') }));
		assert.strictEqual(calls, 1);
		assert.deepEqual(json.schema.def, {
			a: { kind: 'lazy', def: '$0' },
			b: { kind: 'lazy', def: '$0' },
			c: { kind: 'lazy', def: '$0' }
		});
	});

	test('a function that makes a new schema each call is called once', () => {
		const make = (): s.AnySchema => s.object({ next: s.optional(s.lazy(make)) });
		assert.deepEqual(to_schema_json(make()), {
			schema: {
				kind: 'object',
				def: { next: { kind: 'optional', def: { schema: { kind: 'lazy', def: '$0' } } } }
			},
			defs: {
				$0: {
					kind: 'object',
					def: { next: { kind: 'optional', def: { schema: { kind: 'lazy', def: '$0' } } } }
				}
			}
		});
	});

	test('nests a document as deep as the crate reads', () => {
		// the envelope, an array schema per level, and the string schema
		let schema: s.AnySchema = s.string;
		for (let i = 0; i < SCHEMA_JSON_MAX_DEPTH - 2; i++) schema = s.array(schema);
		const depth = (value: unknown): number =>
			value !== null && typeof value === 'object'
				? 1 + Math.max(0, ...Object.values(value).map(depth))
				: 0;
		assert.strictEqual(depth(to_schema_json(schema)), SCHEMA_JSON_MAX_DEPTH);
	});

	test('has no defs without a lazy', () => {
		assert.notProperty(to_schema_json(s.array(s.string)), 'defs');
	});

	test('does not see message, flavor, or brand', () => {
		assert.deepEqual(node(s.message(s.string, 'no')), STRING);
		assert.deepEqual(node(s.flavor(s.string, 'Id')), STRING);
		assert.deepEqual(node(s.brand(s.pipe(s.string, s.min_length(1)), 'Name')), {
			kind: 'pipe',
			def: [STRING, { kind: 'min_length', def: 1 }]
		});
	});

	test('writes a memo_union as the union it is', () => {
		const Node: s.AnySchema = s.lazy(() =>
			s.memo_union([s.object({ args: s.array(Node), op: s.literal('a') }), s.string])
		);
		const Plain: s.AnySchema = s.lazy(() =>
			s.union([s.object({ args: s.array(Plain), op: s.literal('a') }), s.string])
		);
		assert.deepEqual(to_schema_json(Node), to_schema_json(Plain));
		assert.deepEqual(node(s.memo_union([s.string, s.number])), {
			kind: 'union',
			def: [STRING, NUMBER]
		});
	});

	test('writes plain JSON', () => {
		const schema = s.object({
			a: s.optional(s.pipe(s.string, s.max_length(3))),
			b: s.with_default(s.array(s.nullable(s.literals([1, 'x', null]))), []),
			c: s.record(s.union([s.boolean, s.literal(-0)]))
		});
		const json = to_schema_json(schema);
		assert.deepEqual(JSON.parse(JSON.stringify(json)), json);
	});

	test('nests as far as the limit', () => {
		let schema: s.AnySchema = s.string;
		for (let i = 0; i < SCHEMA_JSON_MAX_NESTING; i++) schema = s.optional(schema);
		to_schema_json(schema);
		// and a container starts the count again
		let outer: s.AnySchema = s.array(schema);
		for (let i = 0; i < SCHEMA_JSON_MAX_NESTING; i++) outer = s.nullable(outer);
		to_schema_json(outer);
	});
});

describe('to_schema_json refuses', () => {
	const assert_refuses = (schema: () => s.AnySchema, message: string): void =>
		assert_throws_exactly(() => to_schema_json(schema()), message);

	test('kinds that hold a JavaScript value', () => {
		assert_refuses(
			() => s.pipe(s.string, s.regex(/a/)),
			'cannot serialize `regex` at /schema/def/1: it holds a JavaScript value and is not portable'
		);
		assert_refuses(
			() =>
				s.object({
					a: s.pipe(
						s.number,
						s.check((n: number) => n > 0)
					)
				}),
			'cannot serialize `check` at /schema/def/a/def/1: it holds a JavaScript value and is not portable'
		);
		// a `check_at` is a `check`
		assert_refuses(
			() =>
				s.pipe(
					s.array(s.number),
					s.check_at(0, (v: Array<number>) => v.length > 0)
				),
			'cannot serialize `check` at /schema/def/1: it holds a JavaScript value and is not portable'
		);
		assert_refuses(
			() =>
				s.array(
					s.pipe(
						s.string,
						s.transform((v: string) => v.length)
					)
				),
			'cannot serialize `transform` at /schema/def/def/1: it holds a JavaScript value and is not portable'
		);
		assert_refuses(
			() => s.regex(/a/),
			'cannot serialize `regex` at /schema: it holds a JavaScript value and is not portable'
		);
		// not among the kinds the crate refuses by name: it refuses it as one it doesn't know
		let made = 0;
		assert_refuses(
			() => s.object({ a: s.nullable(s.with_default_fn(s.array(s.string), () => (made++, []))) }),
			'cannot serialize `with_default_fn` at /schema/def/a/def/schema: it holds a JavaScript value and is not portable'
		);
		assert_refuses(
			() => s.with_default_fn(s.number, () => 1),
			'cannot serialize `with_default_fn` at /schema: it holds a JavaScript value and is not portable'
		);
		assert.strictEqual(made, 0, '`make` is never called');
	});

	test('an object_with_rest, which the crate does not carry', () => {
		// not among the kinds the crate refuses by name: it refuses it as one it doesn't know
		assert_refuses(
			() => s.object_with_rest({ a: s.string }, s.number),
			'cannot serialize `object_with_rest` at /schema: it is not portable, as the Rust crate does not carry it'
		);
		assert_refuses(
			() => s.array(s.object_with_rest({}, s.string)),
			'cannot serialize `object_with_rest` at /schema/def: it is not portable, as the Rust crate does not carry it'
		);
	});

	test('literals JSON does not hold', () => {
		assert_refuses(
			() => s.literal(undefined),
			'cannot serialize `literal` at /schema/def: a literal must be a string, a finite number, a boolean, or null, not undefined'
		);
		// `void` is that literal
		assert_refuses(
			() => s.void,
			'cannot serialize `literal` at /schema/def: a literal must be a string, a finite number, a boolean, or null, not undefined'
		);
		assert_refuses(
			() => s.literal(1n),
			'cannot serialize `literal` at /schema/def: a literal must be a string, a finite number, a boolean, or null, not bigint'
		);
		assert_refuses(
			() => s.literal(NaN),
			'cannot serialize `literal` at /schema/def: a literal must be a string, a finite number, a boolean, or null, not NaN'
		);
		assert_refuses(
			() => s.literals(['a', Infinity]),
			'cannot serialize `literal` at /schema/def/1: a literal must be a string, a finite number, a boolean, or null, not Infinity'
		);
		assert_refuses(
			() => s.literals([1, undefined]),
			'cannot serialize `literal` at /schema/def/1: a literal must be a string, a finite number, a boolean, or null, not undefined'
		);
	});

	test('bounds that are not finite numbers', () => {
		// made apart from the `pipe`, which would type its bound as a number
		const bigint_bound = s.min_value(1n);
		assert_refuses(
			() => s.pipe(s.number, bigint_bound),
			'cannot serialize `min_value` at /schema/def/1/def: the bound is not a finite number'
		);
		assert_refuses(
			() => s.pipe(s.number, s.max_value(Infinity)),
			'cannot serialize `max_value` at /schema/def/1/def: the bound is not a finite number'
		);
		assert_refuses(
			() => s.pipe(s.string, s.min_length(NaN)),
			'cannot serialize `min_length` at /schema/def/1/def: the bound is not a finite number'
		);
	});

	test('strings that are not well-formed Unicode', () => {
		const reason = 'a string that is not well-formed Unicode, which the crate does not read';
		const lead = '\ud800';
		const trail = 'a\udc00';
		assert_refuses(() => s.literal(lead), `cannot serialize \`literal\` at /schema/def: ${reason}`);
		assert_refuses(
			() => s.array(s.literals(['a', trail])),
			`cannot serialize \`literal\` at /schema/def/def/1: ${reason}`
		);
		for (const object of [s.object, s.loose_object, s.strip_object]) {
			const schema = object({ a: s.string, [lead]: s.string });
			assert_refuses(
				() => schema,
				`cannot serialize \`${schema.kind}\` at /schema/def: an entry is named by ${reason}`
			);
		}
		assert_refuses(
			() => s.tagged_union(lead, [s.object({ [lead]: s.literal('a') })]),
			`cannot serialize \`tagged_union\` at /schema/def/key: its key is ${reason}`
		);
		for (const value of [lead, ['a', [trail]], { a: { [lead]: 1 } }, { a: [{ b: trail }] }]) {
			assert_refuses(
				() => s.object({ a: s.with_default(s.unknown, value) }),
				`cannot serialize \`with_default\` at /schema/def/a/def/value: the default holds ${reason}`
			);
		}
		// a pair is a well-formed string
		to_schema_json(s.literal('\ud83d\ude00'));
		to_schema_json(
			s.object({ '\ud83d\ude00': s.with_default(s.unknown, { '\ud83d\ude00': '\ud83d\ude00' }) })
		);
	});

	test('a document nested deeper than the crate reads', () => {
		let schema: s.AnySchema = s.string;
		for (let i = 0; i < SCHEMA_JSON_MAX_DEPTH - 1; i++) schema = s.array(schema);
		assert_refuses(
			() => schema,
			`cannot serialize at /schema${'/def'.repeat(SCHEMA_JSON_MAX_DEPTH - 1)}: the document nests deeper than ${SCHEMA_JSON_MAX_DEPTH}, which is as deep as the crate reads`
		);
		// objects nest twice as fast, an entry and its schema
		let objects: s.AnySchema = s.string;
		for (let i = 0; i < SCHEMA_JSON_MAX_DEPTH / 2; i++) objects = s.object({ a: objects });
		assert_refuses(
			() => objects,
			`cannot serialize at /schema${'/def/a'.repeat((SCHEMA_JSON_MAX_DEPTH - 1) / 2)}: the document nests deeper than ${SCHEMA_JSON_MAX_DEPTH}, which is as deep as the crate reads`
		);
		// and a default is part of the document
		let value: unknown = 1;
		for (let i = 0; i < SCHEMA_JSON_MAX_DEPTH - 3; i++) value = [value];
		to_schema_json(s.with_default(s.unknown, value));
		assert_refuses(
			() => s.with_default(s.unknown, [value]),
			`cannot serialize at /schema/def/value${'/0'.repeat(SCHEMA_JSON_MAX_DEPTH - 3)}: the document nests deeper than ${SCHEMA_JSON_MAX_DEPTH}, which is as deep as the crate reads`
		);
	});

	test('a default that holds itself', () => {
		const array: Array<unknown> = [1];
		array.push(array);
		const object: Record<string, unknown> = { a: 1 };
		object.b = { c: object };
		for (const value of [array, object, { a: [object] }]) {
			assert_refuses(
				() => s.with_default(s.unknown, value),
				`cannot serialize \`with_default\` at /schema/def/value: the default nests deeper than ${SCHEMA_JSON_MAX_DEPTH}`
			);
		}
	});

	test('a lazy whose function makes a new lazy each call', () => {
		// a new function each time, so each is a lazy never seen before
		const make = (): s.AnySchema => s.object({ next: s.optional(s.lazy(() => make())) });
		try {
			to_schema_json(make());
		} catch (error) {
			assert(error instanceof Error);
			assert.notStrictEqual(error.name, 'RangeError');
			assert.match(
				error.message,
				/^cannot serialize `\w+` at \/defs\/\$\d+(\/def\/\w+)*: more than 127 schemas around it, through every lazy$/
			);
			return;
		}
		assert.fail('expected a throw');
	});

	test('defaults that are not JSON', () => {
		class Replaced extends Array<number> {
			toJSON(): string {
				return 'gone';
			}
		}
		for (const value of [
			undefined,
			1n,
			NaN,
			Infinity,
			-Infinity,
			new Date(0),
			() => 1,
			[undefined],
			{ a: undefined },
			// a key that is no item, which `JSON.stringify` drops
			Object.assign([1], { x: 2 }),
			// as many keys as items, one a hole
			Object.assign(Array(1), { x: 2 }),
			// a `toJSON`, whose result `JSON.stringify` writes in place of the value
			Replaced.of(1, 2),
			[Replaced.of(1, 2)],
			Object.defineProperty([1], 'toJSON', { value: () => 'gone' }),
			Object.defineProperty({ a: 1 }, 'toJSON', { value: () => 'gone' })
		]) {
			assert_refuses(
				() => s.object({ a: s.with_default(s.unknown, value) }),
				'cannot serialize `with_default` at /schema/def/a/def/value: the default is not a JSON value'
			);
		}
		// a `toJSON` that is no function replaces nothing
		assert.deepEqual(to_schema_json(s.with_default(s.unknown, { toJSON: 1 })).schema, {
			kind: 'with_default',
			def: { schema: { kind: 'unknown' }, value: { toJSON: 1 } }
		});
	});

	test('entries named like members of Object.prototype', () => {
		for (const key of SCHEMA_JSON_REFUSED_KEYS) {
			for (const object of [s.object, s.loose_object, s.strip_object]) {
				// computed, so that `__proto__` is an entry and not the prototype
				const schema = object({ ok: s.string, [key]: s.unknown });
				assert_refuses(
					() => s.array(schema),
					`cannot serialize \`${schema.kind}\` at /schema/def/def/${key}: the entry is named like a member of Object.prototype`
				);
			}
			// a `tagged_union` with no option reads its key off the input all the same
			assert_refuses(
				() => s.array(s.tagged_union(key, [])),
				'cannot serialize `tagged_union` at /schema/def/def/key: the key is named like a member of Object.prototype'
			);
			// with options the key is an entry, and is refused as one
			assert_refuses(
				() => s.tagged_union(key, [s.object({ [key]: s.literal('a') })]),
				`cannot serialize \`object\` at /schema/def/options/0/def/${key}: the entry is named like a member of Object.prototype`
			);
		}
	});

	test('the names are the members of Object.prototype', () => {
		assert.deepEqual(
			[...SCHEMA_JSON_REFUSED_KEYS],
			Object.getOwnPropertyNames(Object.prototype).sort()
		);
		assert.strictEqual(Object.getPrototypeOf(Object.prototype), null);
	});

	test('actions outside a pipe', () => {
		assert_refuses(
			() => s.min_length(1),
			'cannot serialize `min_length` at /schema: it means something only in a pipe'
		);
		assert_refuses(
			() => s.object({ 'a/b~c': s.max_value(1) }),
			'cannot serialize `max_value` at /schema/def/a~1b~0c: it means something only in a pipe'
		);
		assert_refuses(
			() => s.array(s.optional(s.max_length(1))),
			'cannot serialize `max_length` at /schema/def/def/schema: it means something only in a pipe'
		);
		assert_refuses(
			() => s.union([s.string, s.min_value(1)]),
			'cannot serialize `min_value` at /schema/def/1: it means something only in a pipe'
		);
		assert_refuses(
			() => s.lazy(() => s.min_value(1)),
			'cannot serialize `min_value` at /defs/$0: it means something only in a pipe'
		);
		// the format tests are for a string, which a bare one doesn't know it has
		assert_refuses(
			() => s.uuid,
			'cannot serialize `uuid` at /schema: it means something only in a pipe'
		);
		assert_refuses(
			() => s.object({ at: s.iso_datetime }),
			'cannot serialize `iso_datetime` at /schema/def/at: it means something only in a pipe'
		);
		assert_refuses(
			() => s.union([s.string, s.uuid]),
			'cannot serialize `uuid` at /schema/def/1: it means something only in a pipe'
		);
		assert_refuses(
			() => s.object({ a: s.to_lower_case }),
			'cannot serialize `to_lower_case` at /schema/def/a: it means something only in a pipe'
		);
	});

	test('pipes that do not fix a type, or act on another', () => {
		// `pipe` itself reads its first schema when it is made, so one with none is written by hand
		assert_refuses(
			() => ({ kind: 'pipe', def: [], run: s.unknown.run }) satisfies s.SchemaNode<'pipe'>,
			'cannot serialize `pipe` at /schema: it has no schema'
		);
		// the types refuse `min_length` after these, so it is cast to a schema
		const step = s.min_length(1) as s.Schema<{ length: number }, unknown>;
		for (const head of [s.unknown, s.boolean, s.nullable(s.string), s.record(s.string)]) {
			assert_refuses(
				() => s.pipe(head, step),
				'cannot serialize `pipe` at /schema/def/0: a pipe must start with a schema that fixes the type of its value'
			);
		}
		assert_refuses(
			() => s.pipe(s.string, s.string),
			"cannot serialize `pipe` at /schema/def/1: only actions follow a pipe's first schema"
		);
		assert_refuses(
			() => s.pipe(s.string, s.min_value(0) as any),
			'cannot serialize `pipe` at /schema/def/1: the action is not for strings'
		);
		assert_refuses(
			() => s.pipe(s.string, s.min_length(0), s.integer as any),
			'cannot serialize `pipe` at /schema/def/2: the action is not for strings'
		);
		assert_refuses(
			() => s.pipe(s.number, s.max_length(1) as any),
			'cannot serialize `pipe` at /schema/def/1: the action is not for numbers'
		);
		assert_refuses(
			() => s.pipe(s.array(s.string), s.safe_integer as any),
			'cannot serialize `pipe` at /schema/def/1: the action is not for arrays'
		);
		assert_refuses(
			() => s.pipe(s.number, s.uuid as any),
			'cannot serialize `pipe` at /schema/def/1: the action is not for numbers'
		);
		assert_refuses(
			() => s.pipe(s.array(s.string), s.iso_datetime as any),
			'cannot serialize `pipe` at /schema/def/1: the action is not for arrays'
		);
		assert_refuses(
			() => s.pipe(s.number, s.to_lower_case as any),
			'cannot serialize `pipe` at /schema/def/1: the action is not for numbers'
		);
		assert_refuses(
			() => s.pipe(s.uuid, s.min_length(1)),
			'cannot serialize `pipe` at /schema/def/0: a pipe must start with a schema that fixes the type of its value'
		);
	});

	test('tagged unions whose options have no literal to select them by', () => {
		// the library throws on most of these itself, so the tagged union is put together by hand
		const tagged_union = (key: string, options: Array<s.AnySchema>): s.AnySchema => ({
			...s.tagged_union(key, []),
			def: { key, options }
		});
		assert_refuses(
			() => tagged_union('k', [s.object({ k: s.literal('a') }), s.string]),
			'cannot serialize `tagged_union` at /schema/def/options/1: an option must be an object schema'
		);
		// one the library builds: the wrapper's `def` has a `schema`, which is a literal
		assert_refuses(
			() => s.tagged_union('schema', [s.optional(s.literal('a')) as any]),
			'cannot serialize `tagged_union` at /schema/def/options/0: an option must be an object schema'
		);
		for (const option of [
			s.object({}),
			s.object({ k: s.string }),
			s.object({ k: s.optional(s.literal('a')) }),
			s.object({ other: s.literal('a') })
		]) {
			assert_refuses(
				() => tagged_union('k', [option]),
				'cannot serialize `tagged_union` at /schema/def/options/0: an option needs a `literal` entry at "k"'
			);
		}
		// built by the library too, and an inherited member is not an entry
		assert_refuses(
			() => s.tagged_union('toString', [s.object({}) as any]),
			'cannot serialize `tagged_union` at /schema/def/options/0: an option needs a `literal` entry at "toString"'
		);
	});

	test('schemas that come back to themselves without reading into the value', () => {
		const message = ': the schema comes back to itself without reading into the value';
		// each is named where it is in the document, which a lazy's target is under `defs`
		const optional: s.AnySchema = s.optional(s.lazy(() => optional));
		assert_refuses(() => optional, 'cannot serialize `optional` at /defs/$0' + message);
		const union: s.AnySchema = s.union([s.string, s.lazy(() => union)]);
		assert_refuses(() => s.array(union), 'cannot serialize `union` at /defs/$0' + message);
		const self: s.AnySchema = s.lazy(() => self);
		assert_refuses(() => self, 'cannot serialize `lazy` at /defs/$0' + message);
		const a: s.AnySchema = s.nullable(s.lazy(() => b));
		const b: s.AnySchema = s.with_default(
			s.lazy(() => a),
			null
		);
		assert_refuses(() => s.object({ a }), 'cannot serialize `with_default` at /defs/$0' + message);
		// a lazy the root holds deep, and the definitions before it, which are fine
		const fine: s.AnySchema = s.array(s.lazy(() => fine));
		assert_refuses(
			() => s.object({ a: s.object({ b: s.array(s.lazy(() => fine)), c: s.array(union) }) }),
			'cannot serialize `union` at /defs/$1' + message
		);
	});

	test('schemas that come back to themselves through a container are fine', () => {
		const list: s.AnySchema = s.nullable(s.array(s.lazy(() => list)));
		to_schema_json(list);
		const record: s.AnySchema = s.union([s.string, s.record(s.lazy(() => record))]);
		to_schema_json(record);
		const object: s.AnySchema = s.object({ next: s.optional(s.lazy(() => object)) });
		to_schema_json(object);
	});

	test('nesting past the limit', () => {
		let schema: s.AnySchema = s.string;
		for (let i = 0; i <= SCHEMA_JSON_MAX_NESTING; i++) schema = s.nullable(schema);
		const message = `: more than ${SCHEMA_JSON_MAX_NESTING} wrappers, lazies, unions, and pipes around one value`;
		assert_refuses(() => schema, 'cannot serialize `nullable` at /schema' + message);
		// named where it is, under whatever holds it
		const under: Array<[holder: () => s.AnySchema, path: string]> = [
			[() => s.object({ a: s.object({ 'b/c': schema }) }), '/schema/def/a/def/b~1c'],
			[() => s.loose_object({ a: schema }), '/schema/def/a'],
			[() => s.strip_object({ a: schema }), '/schema/def/a'],
			[() => s.object({ deep: s.array(schema) }), '/schema/def/deep/def'],
			[() => s.array(s.record(schema)), '/schema/def/def'],
			[() => s.array(s.union([s.string, schema])), '/schema/def/def/1'],
			[() => s.array(s.pipe(s.array(schema), s.min_length(1))), '/schema/def/def/0/def'],
			[() => s.array(s.optional(s.array(schema))), '/schema/def/def/schema/def'],
			[() => s.array(s.nullable(s.array(schema))), '/schema/def/def/schema/def'],
			[() => s.array(s.with_default(s.array(schema), [])), '/schema/def/def/schema/def'],
			[
				() =>
					s.tagged_union('k', [
						s.object({ k: s.literal('a') }),
						s.object({ k: s.literal('b'), x: schema })
					]),
				'/schema/def/options/1/def/x'
			],
			[() => s.array(s.lazy(() => s.object({ a: schema }))), '/defs/$0/def/a']
		];
		for (const [holder, path] of under) {
			assert_refuses(holder, `cannot serialize \`nullable\` at ${path}${message}`);
		}
		// past the limit by the schemas around one in a lazy's definition, named at the schema that takes it past
		let around: s.AnySchema = s.lazy(() => s.string);
		for (let i = 0; i < SCHEMA_JSON_MAX_NESTING; i++) around = s.nullable(around);
		assert_refuses(() => s.array(around), 'cannot serialize `nullable` at /schema/def' + message);
	});

	test('what is not a schema, or not a kind of the library', () => {
		assert_refuses(() => s.array(1 as any), 'cannot serialize at /schema/def: not a schema');
		assert_refuses(
			() => ({ kind: 'date', def: undefined, run: (v: unknown) => v }),
			'cannot serialize at /schema: unknown kind "date"'
		);
	});
});

describe('to_schema_json of every kind', () => {
	const refused = (kind: string, path: string, reason: string): string =>
		`cannot serialize \`${kind}\` at ${path}: ${reason}`;
	const NOT_PORTABLE = 'it holds a JavaScript value and is not portable';

	// every kind, which the types hold the table to: a new kind is a row here,
	// with a schema that has it, as the root or the last step of a pipe, and
	// the node written of that schema or the message it is refused with
	const kinds: Record<s.SchemaKind, [s.AnySchema, SchemaJsonNode | string]> = {
		string: [s.string, STRING],
		number: [s.number, NUMBER],
		boolean: [s.boolean, { kind: 'boolean' }],
		bigint: [s.bigint, { kind: 'bigint' }],
		unknown: [s.unknown, { kind: 'unknown' }],
		literal: [s.literal('a'), { kind: 'literal', def: 'a' }],
		literals: [s.literals(['a', 1]), { kind: 'literals', def: ['a', 1] }],
		optional: [s.optional(s.string), { kind: 'optional', def: { schema: STRING } }],
		nullable: [s.nullable(s.string), { kind: 'nullable', def: { schema: STRING } }],
		with_default: [
			s.with_default(s.number, 1),
			{ kind: 'with_default', def: { schema: NUMBER, value: 1 } }
		],
		with_default_fn: [
			s.with_default_fn(s.number, () => 1),
			refused('with_default_fn', '/schema', NOT_PORTABLE)
		],
		lazy: [s.lazy(() => s.string), { kind: 'lazy', def: '$0' }],
		object: [s.object({ a: s.string }), { kind: 'object', def: { a: STRING } }],
		loose_object: [s.loose_object({ a: s.string }), { kind: 'loose_object', def: { a: STRING } }],
		strip_object: [s.strip_object({ a: s.string }), { kind: 'strip_object', def: { a: STRING } }],
		object_with_rest: [
			s.object_with_rest({ a: s.string }, s.number),
			refused(
				'object_with_rest',
				'/schema',
				'it is not portable, as the Rust crate does not carry it'
			)
		],
		record: [s.record(s.number), { kind: 'record', def: NUMBER }],
		keyed_record: [
			s.keyed_record(s.string, s.number),
			refused('keyed_record', '/schema', 'it is not portable, as the Rust crate does not carry it')
		],
		array: [s.array(s.string), { kind: 'array', def: STRING }],
		union: [s.union([s.string, s.number]), { kind: 'union', def: [STRING, NUMBER] }],
		tagged_union: [
			s.tagged_union('t', [s.object({ t: s.literal('a') })]),
			{
				kind: 'tagged_union',
				def: { key: 't', options: [{ kind: 'object', def: { t: { kind: 'literal', def: 'a' } } }] }
			}
		],
		pipe: [
			s.pipe(s.string, s.min_length(1)),
			{ kind: 'pipe', def: [STRING, { kind: 'min_length', def: 1 }] }
		],
		// the actions are written in a pipe, outside one each is refused
		min_length: [
			s.pipe(s.string, s.min_length(1)),
			{ kind: 'pipe', def: [STRING, { kind: 'min_length', def: 1 }] }
		],
		max_length: [
			s.pipe(s.array(s.string), s.max_length(2)),
			{
				kind: 'pipe',
				def: [
					{ kind: 'array', def: STRING },
					{ kind: 'max_length', def: 2 }
				]
			}
		],
		min_value: [
			s.pipe(s.number, s.min_value(1)),
			{ kind: 'pipe', def: [NUMBER, { kind: 'min_value', def: 1 }] }
		],
		max_value: [
			s.pipe(s.number, s.max_value(2)),
			{ kind: 'pipe', def: [NUMBER, { kind: 'max_value', def: 2 }] }
		],
		integer: [s.pipe(s.number, s.integer), { kind: 'pipe', def: [NUMBER, { kind: 'integer' }] }],
		safe_integer: [
			s.pipe(s.number, s.safe_integer),
			{ kind: 'pipe', def: [NUMBER, { kind: 'safe_integer' }] }
		],
		regex: [s.pipe(s.string, s.regex(/a/)), refused('regex', '/schema/def/1', NOT_PORTABLE)],
		uuid: [s.pipe(s.string, s.uuid), { kind: 'pipe', def: [STRING, { kind: 'uuid' }] }],
		iso_datetime: [
			s.pipe(s.string, s.iso_datetime),
			{ kind: 'pipe', def: [STRING, { kind: 'iso_datetime' }] }
		],
		to_lower_case: [
			s.pipe(s.string, s.to_lower_case),
			{ kind: 'pipe', def: [STRING, { kind: 'to_lower_case' }] }
		],
		to_integer: [
			s.pipe(s.string, s.to_integer()),
			refused(
				'to_integer',
				'/schema/def/1',
				'it is not portable, as the Rust crate does not carry it'
			)
		],
		check: [
			s.pipe(
				s.string,
				s.check(() => true)
			),
			refused('check', '/schema/def/1', NOT_PORTABLE)
		],
		transform: [
			s.pipe(
				s.string,
				s.transform((v: string) => v)
			),
			refused('transform', '/schema/def/1', NOT_PORTABLE)
		]
	};

	for (const [kind, [schema, expected]] of Object.entries(kinds)) {
		test(kind, () => {
			const last = schema.kind === 'pipe' ? (schema.def as Array<s.AnySchema>).at(-1)! : schema;
			assert(schema.kind === kind || last.kind === kind, 'the row has its kind');
			if (typeof expected === 'string') {
				let message: string | undefined;
				try {
					to_schema_json(schema);
				} catch (error) {
					message = (error as Error).message;
				}
				assert.strictEqual(message, expected);
			} else {
				assert.deepEqual(node(schema), expected);
			}
		});
	}
});

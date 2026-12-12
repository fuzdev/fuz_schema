/**
 * The scenarios of `../fuz_schema.ts` as distinct definitions: each factory written
 * again to take an index, which names one more optional key of its schema, so
 * no two calls build the same definition. See `../../distinct.ts`. Each is a
 * builder of the schema, `distinct_schema_<name>`, and its runner over it: the
 * build step of `fuz_schema_aot` writes a guard from each schema a builder gives.
 *
 * @module
 */

import * as s from '#lib/schema.ts';

import type { ScenarioRunner } from '../../scenarios.ts';

const to_runner =
	(schema: s.AnySchema): ScenarioRunner =>
	(value) =>
		s.parse(schema, value).ok;

export const distinct_schema_string = (): s.AnySchema => s.string;

export const distinct_schema_object_flat = (i: number): s.AnySchema =>
	s.strip_object({
		[`v${i}`]: s.optional(s.string),
		id: s.number,
		name: s.string,
		email: s.string,
		active: s.boolean,
		role: s.optional(s.string)
	});

export const distinct_schema_object_copy = (i: number): s.AnySchema =>
	s.strip_object({
		[`v${i}`]: s.optional(s.string),
		id: s.number,
		name: s.string,
		email: s.pipe(s.string, s.to_lower_case),
		role: s.with_default(s.literals(['member', 'admin']), 'member')
	});

export const distinct_schema_strict_nested = (i: number): s.AnySchema =>
	s.object({
		[`v${i}`]: s.optional(s.string),
		id: s.number,
		name: s.string,
		tags: s.array(s.string),
		address: s.object({ street: s.string, city: s.string, zip: s.string })
	});

export const distinct_schema_pipe = (i: number): s.AnySchema =>
	s.strip_object({
		[`v${i}`]: s.optional(s.string),
		name: s.pipe(s.string, s.min_length(1), s.max_length(50)),
		age: s.pipe(s.number, s.integer, s.min_value(0), s.max_value(150)),
		slug: s.pipe(s.string, s.regex(/^[a-z0-9-]+$/))
	});

export const distinct_schema_union = (): s.AnySchema =>
	s.array(s.union([s.string, s.number, s.boolean]));

export const distinct_schema_list = (i: number): s.AnySchema =>
	s.array(
		s.object({
			[`v${i}`]: s.optional(s.string),
			id: s.number,
			name: s.string,
			email: s.string,
			active: s.boolean,
			role: s.optional(s.string),
			tags: s.array(s.string)
		})
	);

export const distinct_schema_type_json = (i: number): s.AnySchema => {
	const TypeJson: s.Schema = s.tagged_union('kind', [
		s.object({ kind: s.literal('intrinsic'), text: s.string }),
		s.object({
			[`v${i}`]: s.optional(s.string),
			kind: s.literal('literal'),
			value: s.union([s.string, s.number, s.boolean]),
			text: s.string
		}),
		s.object({
			kind: s.literal('reference'),
			name: s.string,
			module: s.optional(s.string),
			typeArgs: s.optional(s.array(s.lazy(() => TypeJson)))
		}),
		s.object({
			kind: s.literal('array'),
			element: s.lazy(() => TypeJson),
			readonly: s.optional(s.boolean)
		}),
		s.object({
			kind: s.literal('tuple'),
			elements: s.optional(s.array(s.lazy(() => TupleElementJson))),
			readonly: s.optional(s.boolean)
		}),
		s.object({
			kind: s.literal('union'),
			alias: s.optional(s.string),
			members: s.array(s.lazy(() => TypeJson))
		}),
		s.object({
			kind: s.literal('intersection'),
			alias: s.optional(s.string),
			members: s.array(s.lazy(() => TypeJson))
		}),
		s.object({ kind: s.literal('function'), text: s.string }),
		s.object({ kind: s.literal('object'), text: s.string }),
		s.object({ kind: s.literal('other'), text: s.string })
	]);
	const TupleElementJson: s.Schema = s.object({
		name: s.optional(s.string),
		type: TypeJson,
		optional: s.optional(s.boolean),
		rest: s.optional(s.boolean)
	});
	return TypeJson;
};

// every schema parses its own key, whatever the others gave
const to_app_runner =
	(app: Record<string, s.AnySchema>): ScenarioRunner =>
	(value: any) => {
		let ok = true;
		for (const key in app) ok = s.parse(app[key]!, value[key]).ok && ok;
		return ok;
	};

export const distinct_schema_app = (i: number): Record<string, s.AnySchema> => {
	const id = s.pipe(s.number, s.integer, s.min_value(1));
	const count = s.pipe(s.number, s.integer, s.min_value(0));
	const money = s.pipe(s.number, s.min_value(0));
	return {
		user: s.object({
			id,
			[`v${i}`]: s.optional(s.string),
			name: s.pipe(s.string, s.min_length(1), s.max_length(100)),
			email: s.pipe(s.string, s.regex(/^[^@\s]+@[^@\s]+$/)),
			role: s.literals(['member', 'admin', 'owner']),
			created_at: s.string,
			avatar_url: s.optional(s.string)
		}),
		post: s.object({
			id,
			[`v${i}`]: s.optional(s.string),
			author_id: id,
			title: s.pipe(s.string, s.min_length(1), s.max_length(200)),
			body: s.string,
			tags: s.array(s.string),
			published: s.boolean,
			published_at: s.nullable(s.string)
		}),
		comment: s.object({
			id,
			[`v${i}`]: s.optional(s.string),
			post_id: id,
			author_id: id,
			body: s.pipe(s.string, s.min_length(1)),
			reply_to: s.optional(id)
		}),
		page: s.object({
			[`v${i}`]: s.optional(s.string),
			page: id,
			per_page: s.pipe(s.number, s.integer, s.min_value(1), s.max_value(100)),
			total: count,
			next_cursor: s.nullable(s.string)
		}),
		error: s.object({
			[`v${i}`]: s.optional(s.string),
			error: s.object({
				code: s.string,
				message: s.string,
				details: s.optional(s.array(s.object({ path: s.array(s.string), message: s.string })))
			})
		}),
		settings: s.object({
			[`v${i}`]: s.optional(s.string),
			theme: s.literals(['light', 'dark', 'system']),
			language: s.string,
			notifications: s.object({
				email: s.boolean,
				push: s.boolean,
				digest: s.literals(['daily', 'weekly', 'never'])
			}),
			timezone: s.optional(s.string)
		}),
		address: s.object({
			[`v${i}`]: s.optional(s.string),
			street: s.string,
			city: s.string,
			region: s.optional(s.string),
			postal_code: s.string,
			country: s.pipe(s.string, s.min_length(2), s.max_length(2))
		}),
		product: s.object({
			[`v${i}`]: s.optional(s.string),
			id: s.string,
			name: s.string,
			price: money,
			currency: s.literals(['usd', 'eur', 'gbp']),
			stock: count,
			categories: s.array(s.string)
		}),
		order: s.object({
			[`v${i}`]: s.optional(s.string),
			id: s.string,
			user_id: id,
			items: s.array(s.object({ product_id: s.string, quantity: id, unit_price: money })),
			status: s.literals(['pending', 'paid', 'shipped', 'cancelled']),
			total: money
		}),
		event: s.tagged_union('type', [
			s.object({
				[`v${i}`]: s.optional(s.string),
				type: s.literal('login'),
				at: s.number,
				ip: s.string
			}),
			s.object({ type: s.literal('logout'), at: s.number }),
			s.object({ type: s.literal('purchase'), at: s.number, order_id: s.string })
		])
	};
};

export const distinct_string = (): ScenarioRunner => to_runner(distinct_schema_string());
export const distinct_object_flat = (i: number): ScenarioRunner =>
	to_runner(distinct_schema_object_flat(i));
export const distinct_object_copy = (i: number): ScenarioRunner =>
	to_runner(distinct_schema_object_copy(i));
export const distinct_strict_nested = (i: number): ScenarioRunner =>
	to_runner(distinct_schema_strict_nested(i));
export const distinct_pipe = (i: number): ScenarioRunner => to_runner(distinct_schema_pipe(i));
export const distinct_union = (): ScenarioRunner => to_runner(distinct_schema_union());
export const distinct_list = (i: number): ScenarioRunner => to_runner(distinct_schema_list(i));
export const distinct_type_json = (i: number): ScenarioRunner =>
	to_runner(distinct_schema_type_json(i));
export const distinct_app = (i: number): ScenarioRunner => to_app_runner(distinct_schema_app(i));

/**
 * Reading a schema as data: walking through its wrappers to the schema they
 * hold, finding metadata and defaults on the way, listing an object's
 * entries, and rendering a schema's input type as text for help output.
 *
 * The layers of a schema are the schema itself and then each schema a walk
 * passes through to reach what the value is, outermost first. `optional`,
 * `nullable`, `with_default`, and `with_default_fn` lead to their `def.schema`,
 * a `pipe` to its first schema, and a `lazy` to the schema its function returns.
 * That function is called to find it. Nothing else a schema holds is called: the
 * `make` of a `with_default_fn` never is. `message`, `flavor`, and `brand` add no
 * layer, as they keep the `kind` and `def` of what they were given.
 *
 * A schema whose layers come back to one of them, such as `const L = lazy(() => optional(L))`,
 * has no innermost layer, and a function that looks for one throws an `Error` on it.
 * `collect_schema_meta` reads `L`, and `format_schema_type` throws only where it is an
 * object's entry, or on a `lazy` that leads only to `lazy`.
 *
 * `meta` attaches metadata to one schema object, so it is looked for on every
 * layer: `with_default(meta(boolean, {description}), true)` and
 * `meta(with_default(boolean, true), {description})` read the same.
 *
 * @module
 */

import type { AnySchema, SchemaNode } from './schema.ts';
import { get_meta, type SchemaMeta } from './meta.ts';

const comes_back_error = (s: SchemaNode): Error =>
	Error(
		`cannot read \`${s.kind}\`: the schema comes back to itself without reading into the value`
	);

/**
 * The layers of `schema`, outermost first, as the module comment defines them.
 *
 * A `lazy` is told by its function, so one whose function builds a new schema each
 * call is met again too. One that holds a new function at each level never ends,
 * such as `node()` of `const node = () => lazy(() => optional(node()))`.
 */
const to_layers = (schema: AnySchema): Array<SchemaNode> => {
	const layers: Array<SchemaNode> = [];
	const seen: Set<unknown> = new Set();
	let s = schema as SchemaNode;
	for (;;) {
		const id = s.kind === 'lazy' ? s.def : s;
		if (seen.has(id)) {
			throw comes_back_error(s);
		}
		seen.add(id);
		layers.push(s);
		switch (s.kind) {
			case 'optional':
			case 'nullable':
			case 'with_default':
			case 'with_default_fn':
				s = s.def.schema;
				break;
			case 'pipe':
				s = s.def[0]!;
				break;
			case 'lazy':
				s = s.def();
				break;
			default:
				return layers;
		}
	}
};

/**
 * The innermost layer of `schema`, what the value is under its wrappers:
 * `string` for `optional(nullable(string))`, and `schema` itself when it is
 * no wrapper.
 *
 * @throws Error when the layers of `schema` come back to one of them, as those of `const L = lazy(() => optional(L))` do
 */
export const unwrap_schema = (schema: AnySchema): SchemaNode => to_layers(schema).at(-1)!;

/**
 * The value of metadata `key` on the outermost layer of `schema` that has
 * the key. A layer that has it as `undefined` has cleared it, and gives
 * `undefined` whatever a layer under it holds.
 *
 * The later steps of a `pipe` are no layers and are not read, though
 * `to_json_schema` can write what one holds over the first's.
 */
export const resolve_schema_meta = <TKey extends keyof SchemaMeta>(
	schema: AnySchema,
	key: TKey
): SchemaMeta[TKey] | undefined => {
	for (const layer of to_layers(schema)) {
		const meta = get_meta(layer);
		if (meta && Object.hasOwn(meta, key)) return meta[key];
	}
	return undefined;
};

/** Options of `collect_schema_meta`. */
export interface CollectSchemaMetaOptions {
	/**
	 * Whether to look into the schemas of a value's parts too: the entries of
	 * every object schema, the `rest` of an `object_with_rest`, what an
	 * `array` and a `record` hold for each item, and the key schema and then
	 * the value schema of a `keyed_record`.
	 *
	 * @default false
	 */
	structural?: boolean;
}

/**
 * Every value of metadata `key` other than `undefined` on any schema reachable
 * from `schema`, inside arrays, objects, and records only with `structural`. It is
 * for a key that must not be missed wherever it is attached, as a mark on a shared
 * schema reused deep inside another. The caller decides what several values mean,
 * as which of them is the strongest.
 *
 * - It reads every layer, every step of a `pipe`, every option of a `union`, a
 *   `memo_union`, and a `tagged_union`, and with `structural` the schemas of a
 *   value's parts.
 * - A layer that has the key as `undefined` clears it for the layers under it only.
 *   The options of a `union`, the later steps of a `pipe`, and a value's parts are
 *   read as ever. So is a schema that is also reached another way, under no such
 *   layer.
 * - The values come depth first, a schema before what it holds, which comes
 *   in the order of its `def`. A value is there once for each schema object it
 *   is attached to, so the same value can come more than once.
 * - A schema of a kind defined outside the library is read, and what it holds is
 *   not.
 */
export const collect_schema_meta = <TKey extends keyof SchemaMeta>(
	schema: AnySchema,
	key: TKey,
	options?: CollectSchemaMetaOptions
): Array<Exclude<SchemaMeta[TKey], undefined>> => {
	const found: Array<Exclude<SchemaMeta[TKey], undefined>> = [];
	// the schemas read for the key, and those only walked, under a layer that cleared it
	const seen = new Set<SchemaNode>();
	const walked = new Set<SchemaNode>();
	// what each `lazy`'s function returned, which is called once, as it can build a new schema each call
	const targets = new Map<unknown, SchemaNode>();
	const structural = options?.structural;
	const visit = (s: SchemaNode, above_cleared?: boolean): void => {
		if (seen.has(s) || (above_cleared && walked.has(s))) return;
		(above_cleared ? walked : seen).add(s);
		const meta = above_cleared ? undefined : get_meta(s);
		let cleared = above_cleared;
		if (meta && Object.hasOwn(meta, key)) {
			const value = meta[key];
			if (value === undefined) cleared = true;
			else found.push(value as Exclude<SchemaMeta[TKey], undefined>);
		}
		switch (s.kind) {
			case 'optional':
			case 'nullable':
			case 'with_default':
			case 'with_default_fn':
				visit(s.def.schema, cleared);
				break;
			case 'lazy': {
				let target = targets.get(s.def);
				if (!target) targets.set(s.def, (target = s.def()));
				visit(target, cleared);
				break;
			}
			case 'pipe':
				// its first schema is the layer under it, and its other steps are not
				for (let i = 0; i < s.def.length; i++) visit(s.def[i]!, !i && cleared);
				break;
			case 'union':
				for (const o of s.def) visit(o);
				break;
			case 'tagged_union':
				for (const o of s.def.options) visit(o);
				break;
			case 'object':
			case 'loose_object':
			case 'strip_object':
				if (structural) for (const k in s.def) visit(s.def[k]!);
				break;
			case 'object_with_rest':
				if (structural) {
					for (const k in s.def.entries) visit(s.def.entries[k]!);
					visit(s.def.rest);
				}
				break;
			case 'array':
			case 'record':
				if (structural) visit(s.def);
				break;
			case 'keyed_record':
				if (structural) {
					visit(s.def.key);
					visit(s.def.value);
				}
				break;
			default:
				// holds no schema, or is a kind defined outside the library
				break;
		}
	};
	visit(schema as SchemaNode);
	return found;
};

/**
 * The entries of `schema` when its innermost layer is an object schema,
 * `object`, `loose_object`, `strip_object`, or `object_with_rest`, and
 * otherwise `undefined`. Of an `object_with_rest` they are its `def.entries`,
 * without its `rest`.
 */
export const get_schema_entries = (
	schema: AnySchema
): Readonly<Record<string, SchemaNode>> | undefined => {
	const s = unwrap_schema(schema);
	return s.kind === 'object' || s.kind === 'loose_object' || s.kind === 'strip_object'
		? s.def
		: s.kind === 'object_with_rest'
			? s.def.entries
			: undefined;
};

/** What `get_schema_fields` reads of one entry of an object schema. */
export interface SchemaField {
	name: string;
	/** The entry as given. */
	schema: SchemaNode;
	/**
	 * Whether the entry has a default, the outermost `with_default` or
	 * `with_default_fn` of its layers. One with an `optional` outside it doesn't
	 * count, as that answers `undefined` before the default is asked. One in an
	 * option of a `union` is not looked for.
	 */
	has_default: boolean;
	/**
	 * Whether the entry's default, as `has_default` finds it, is a
	 * `with_default_fn`'s, made by its `make` on each parse that fills it in.
	 */
	default_computed: boolean;
	/**
	 * The value of the entry's default, as `has_default` finds it, before any later
	 * step of a `pipe` it starts. It is `undefined` when `has_default` is `false`, when
	 * `default_computed` is `true`, as `make` is not called to read it, and when the
	 * default is `undefined`.
	 */
	default: unknown;
	/** The `description` metadata, as `resolve_schema_meta` finds it. */
	description: string | undefined;
}

/**
 * Reads every entry of `schema`, in order, or none when it isn't an object
 * schema under its wrappers.
 */
export const get_schema_fields = (schema: AnySchema): Array<SchemaField> => {
	const fields: Array<SchemaField> = [];
	const entries = get_schema_entries(schema);
	for (const name in entries) {
		const entry = entries[name]!;
		// the outermost `optional` or default: a default under an `optional` is never asked
		let first: SchemaNode<'optional' | 'with_default' | 'with_default_fn'> | undefined;
		for (const layer of to_layers(entry)) {
			if (
				layer.kind === 'optional' ||
				layer.kind === 'with_default' ||
				layer.kind === 'with_default_fn'
			) {
				first = layer;
				break;
			}
		}
		fields.push({
			name,
			schema: entry,
			has_default: first !== undefined && first.kind !== 'optional',
			default_computed: first?.kind === 'with_default_fn',
			default: first?.kind === 'with_default' ? first.def.value : undefined,
			description: resolve_schema_meta(entry, 'description')
		});
	}
	return fields;
};

/**
 * Renders the type `schema` accepts as TypeScript-like text, for help output:
 * `Array<string> | null`, `{name: string; port?: number}`, `"a" | "b"`.
 *
 * - A `with_default` and a `with_default_fn` render as their schema, leaving
 *   the default to be shown apart, and an `optional` adds `| undefined`.
 * - An entry is marked `?` when a layer is an `optional`, a `with_default`, or
 *   a `with_default_fn`.
 *   A `union` with an `optional` option lets the key be missing too, and
 *   isn't looked into.
 * - The other keys of a `loose_object` render as `[key: string]: unknown`,
 *   and those of an `object_with_rest` as its `rest`, after the entries.
 * - A `pipe` renders as its first schema, what it accepts.
 * - A `keyed_record` renders as `Record<K, V>`, its key schema as `K`. With a
 *   finite one, as in `Record<"a" | "b", number>`, a key can still be missing.
 * - A `lazy` renders as the schema its function returns, and a `lazy` inside
 *   that as `...`, recursive or not. So a recursive schema shows one level of
 *   itself. A `lazy` that returns a `lazy` directly renders as what that returns.
 * - A string literal is quoted as JSON, as the `expected` text of an issue
 *   has it, and a bigint ends in `n`.
 * - A kind with no text of its own, an action or one defined outside the
 *   library, renders as its kind.
 *
 * @throws Error when a `lazy` it follows leads only to `lazy`, or the layers of an object's entry come back to one of them
 */
export const format_schema_type = (schema: AnySchema): string => to_type(schema as SchemaNode);

/**
 * Renders `s` for `format_schema_type`. `inside` says the walk is inside what a
 * `lazy` returned. A `lazy` there renders as `...`, which is what ends a recursive
 * schema. `lazies` holds the functions of the `lazy`s that led straight to `s`, and
 * one met again throws, as that chain reaches nothing to render.
 */
const to_type = (s: SchemaNode, inside?: boolean, lazies?: Set<unknown>): string => {
	switch (s.kind) {
		case 'string':
		case 'number':
		case 'boolean':
		case 'bigint':
		case 'unknown':
			return s.kind;
		case 'literal':
			return format_literal(s.def);
		case 'literals':
			return s.def.map(format_literal).join(' | ') || 'never';
		case 'optional':
			return to_type(s.def.schema, inside) + ' | undefined';
		case 'nullable':
			return to_type(s.def.schema, inside) + ' | null';
		case 'with_default':
		case 'with_default_fn':
			return to_type(s.def.schema, inside);
		case 'pipe':
			return to_type(s.def[0]!, inside);
		case 'lazy':
			if (inside) return '...';
			if (lazies?.has(s.def)) throw comes_back_error(s);
			// eslint-disable-next-line no-param-reassign
			lazies = (lazies ?? new Set()).add(s.def);
			// a `lazy` it returns is rendered at the same level, as the one it defers to
			// eslint-disable-next-line no-param-reassign
			return to_type((s = s.def()), s.kind !== 'lazy', lazies);
		case 'array':
			return `Array<${to_type(s.def, inside)}>`;
		case 'record':
			return `Record<string, ${to_type(s.def, inside)}>`;
		case 'keyed_record':
			return `Record<${to_type(s.def.key, inside)}, ${to_type(s.def.value, inside)}>`;
		case 'union':
			return s.def.map((o) => to_type(o, inside)).join(' | ') || 'never';
		case 'tagged_union':
			return s.def.options.map((o) => to_type(o, inside)).join(' | ') || 'never';
		case 'object':
		case 'loose_object':
		case 'strip_object':
		case 'object_with_rest': {
			const entries = s.kind === 'object_with_rest' ? s.def.entries : s.def;
			const parts: Array<string> = [];
			for (const key in entries) {
				const entry = entries[key]!;
				const optional = to_layers(entry).some(
					(l) => l.kind === 'optional' || l.kind === 'with_default' || l.kind === 'with_default_fn'
				);
				parts.push(
					`${/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)}${optional ? '?' : ''}: ${to_type(entry, inside)}`
				);
			}
			if (s.kind === 'loose_object') parts.push('[key: string]: unknown');
			else if (s.kind === 'object_with_rest') {
				parts.push(`[key: string]: ${to_type(s.def.rest, inside)}`);
			}
			return `{${parts.join('; ')}}`;
		}
		default:
			return s.kind;
	}
};

const format_literal = (v: unknown): string =>
	typeof v === 'string' ? JSON.stringify(v) : typeof v === 'bigint' ? v + 'n' : String(v);

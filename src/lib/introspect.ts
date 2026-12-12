/**
 * Reading a schema as data: walking through its wrappers to the schema they
 * hold, finding metadata and defaults on the way, listing an object's
 * entries, and rendering a schema's input type as text for help output.
 *
 * A module of its own, so a bundle that never reads a schema pays nothing,
 * and each export is dropped when unused. It reads schemas and makes none.
 *
 * The layers of a schema are the schemas a walk passes through to reach what
 * the value is: `optional`, `nullable`, `with_default`, and `with_default_fn`
 * lead to their `def.schema`, a `pipe` to its first schema, and a `lazy` to
 * the schema its function returns, which is called to find it. Nothing else is
 * called: the `make` of a `with_default_fn` never is. `message`, `flavor`, and
 * `brand` are no layer: they keep the `kind` and `def` of what they were
 * given. Metadata is found on any layer, as `meta` attaches it to one object,
 * so `with_default(meta(s.boolean, {description}), true)` and
 * `meta(with_default(s.boolean, true), {description})` read the same.
 * `message` carries the metadata of the schema it was given over to the one
 * it returns, so it is found there too.
 * `collect_schema_meta` reads every schema a value can reach, not only the
 * layers.
 *
 * Import by name: `import {get_schema_fields} from '@fuzdev/fuz_schema/introspect.ts'`.
 *
 * @module
 */

import type { AnySchema, SchemaNode } from './schema.ts';
import { get_meta, type SchemaMeta } from './meta.ts';

// the layers of `schema`, outermost first, ending at the first that isn't a
// wrapper. A `lazy` is followed by calling its function, so one that leads
// back to itself through wrappers alone, as `lazy(() => optional(L))` as `L`
// does, never ends and exhausts memory, where a parse of it on a value no
// wrapper answers throws a `RangeError`
const to_layers = (schema: AnySchema): Array<SchemaNode> => {
	const layers: Array<SchemaNode> = [];
	let s = schema as SchemaNode;
	for (;;) {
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
 */
export const unwrap_schema = (schema: AnySchema): SchemaNode => to_layers(schema).at(-1)!;

/**
 * The value of metadata `key` on the outermost layer of `schema` that has
 * the key. A layer that has it as `undefined` has cleared it, as `meta` says,
 * and gives `undefined` whatever a layer under it holds, as `to_json_schema`
 * reads the layers. The later steps of a `pipe` are no layers and are not
 * read, where `to_json_schema` writes what they hold over the first's.
 * `get_meta` reads the one object it is given.
 *
 * @param key - a key of `SchemaMeta`, `description` or one added by declaration merging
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
	 */
	structural?: boolean;
}

/**
 * Every value of metadata `key` other than `undefined` on any schema
 * reachable from `schema`, for a key that must not be missed wherever it is
 * attached, as a mark on a shared schema reused deep inside another. The
 * caller decides what several values mean, as which of them is the strongest.
 *
 * - It goes through every layer, as `resolve_schema_meta` does, and also every
 *   schema and action of a `pipe`, not only its first, every option of a
 *   `union`, a `memo_union`, and a `tagged_union`, and with `structural` the
 *   schemas of a value's parts.
 * - A layer that has the key as `undefined` has cleared it for the layers
 *   under it, as `resolve_schema_meta` reads it, and not for what those hold: the
 *   options, the later steps of a `pipe`, and the parts are read as ever. A
 *   schema reached again past no such layer is read there.
 * - Each schema object is read once for its value, and walked at most
 *   twice, under a layer that cleared the key and under none, a `lazy`'s
 *   function called at each, so a recursive schema ends,
 *   `lazy(() => optional(L))` as `L` included.
 *   A cycle that builds a new `lazy` each time round, as
 *   `const f = () => optional(lazy(f))`, never meets a schema it has read and
 *   ends in a stack overflow, though a parse of a finite value can end on it.
 * - The values come depth first, a schema before what it holds, which comes
 *   in the order of its `def`: a pipe's steps, a union's options, an object's
 *   entries, then the `rest`. A value is there once for each schema object it
 *   is attached to, so the same value can come more than once.
 * - `flavor` and `brand` return the schema they were given, and `message`
 *   carries its metadata over to the one it returns, so metadata on the
 *   schema given to any of them is found.
 * - Nothing but a `lazy`'s function is called, and a kind defined outside the
 *   library is read and not looked into.
 *
 * @param key - a key of `SchemaMeta`, `description` or one added by declaration merging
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
			case 'lazy':
				visit(s.def(), cleared);
				break;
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
	/** The entry's key. */
	name: string;
	/** The entry as given. */
	schema: SchemaNode;
	/**
	 * Whether the outermost layer that is an `optional`, a `with_default`, or a
	 * `with_default_fn` is one of the two defaults: an `optional` outside one
	 * answers `undefined` before the default is asked. `default` is then the
	 * value of a `with_default`, even when that is `undefined`.
	 */
	has_default: boolean;
	/**
	 * Whether that default is a `with_default_fn`'s, made by its `make` on each
	 * parse that fills it in. `default` is then `undefined`, as `make` is not
	 * called to read it.
	 */
	default_computed: boolean;
	/**
	 * The value of that `with_default`, before any step of a `pipe` it starts,
	 * and `undefined` when there is none or it is a `with_default_fn`.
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
 * - A `keyed_record` renders as `Record<K, V>`, its key schema as `K`, a
 *   finite one too, whose keys are each optional.
 * - A `lazy` renders as the schema its function returns, once, and one
 *   that returns a `lazy` as what that returns: a `lazy` inside that renders
 *   as `...`, recursive or not. So a recursive schema shows one level of
 *   itself, whatever its functions build, short of a `lazy` that only
 *   returns a `lazy`, which a parse can't end either, and a `lazy` nested
 *   in another shows as `...` though it would end.
 * - A string literal is quoted as JSON, as the `expected` text of an issue
 *   has it, and a bigint ends in `n`.
 * - A kind with no text of its own, an action or one defined outside the
 *   library, renders as its kind.
 */
export const format_schema_type = (schema: AnySchema): string => to_type(schema as SchemaNode);

// `inside` says the walk is inside what a `lazy` returned, where a `lazy`
// renders as `...`, which bounds the text of any recursive schema short of
// a `lazy` that only returns a `lazy`
const to_type = (s: SchemaNode, inside?: boolean): string => {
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
			// a `lazy` it returns is rendered at the same level, as the one it defers to
			// eslint-disable-next-line no-param-reassign
			return inside ? '...' : to_type((s = s.def()), s.kind !== 'lazy');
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

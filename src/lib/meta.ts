/**
 * Metadata for schemas, kept beside them in a registry so a schema stays the
 * three-field object it is.
 *
 * `meta` returns a copy of a schema with metadata attached, and `get_meta`
 * reads it back. The metadata belongs to that one object:
 *
 * - `flavor` and `brand` return the object they were given, so its metadata
 *   is still there.
 * - `message` builds a new schema and carries the metadata over to it, the
 *   same object, so it is found on either.
 * - Every wrapper and container builds a new schema, which has none. It holds
 *   the schema it was given in its `def`, so that schema's metadata is found by
 *   walking to it. `introspect.ts` has the walks.
 *
 * From version 0.2.1 on, every copy of this module in a JS realm shares one
 * registry, so metadata attached through a second install or a bundler's duplicate
 * is read through any other. `docs/design.md` §Metadata has the reasons.
 *
 * @module
 */

import type { AnySchema, SchemaAction, SchemaRefinement } from './schema.ts';

/**
 * What can be attached to a schema. Every key is optional.
 *
 * Add keys by declaration merging, naming the module as it is imported:
 *
 * ```ts
 * declare module '@fuzdev/fuz_schema/meta.ts' {
 * 	interface SchemaMeta {
 * 		aliases?: Array<string>;
 * 	}
 * }
 * ```
 */
export interface SchemaMeta {
	/** What the value is, for help text and generated docs. */
	description?: string;
}

type Registry = WeakMap<AnySchema, SchemaMeta>;

/**
 * The registry the copies of this module in the realm share. They can be of
 * different versions, so its shape is a contract between them: a `WeakMap` from
 * schema object to metadata object, which `meta` replaces with a merged copy and
 * never mutates. A change to the shape takes a new key. `message` in `schema.ts`
 * reads and writes the registry by the same key.
 */
// The call is pure as far as a bundler needs: only this module and `message` read
// what it writes, and a copy that is kept writes it when it runs, so dropping an
// unused one loses nothing.
const registry: Registry = /* @__PURE__ */ (() =>
	((globalThis as unknown as Record<symbol, Registry | undefined>)[
		Symbol.for('@fuzdev/fuz_schema/meta')
	] ??= new WeakMap()))();

/**
 * Attaches metadata to a copy of `schema`, leaving `schema` as it was: one
 * with no options is a constant every use shares. The copy has the same
 * `kind`, `def`, and `run`, so it is otherwise indistinguishable from
 * `schema` and can go anywhere `schema` can.
 *
 * Metadata `schema` already has is merged key by key, the new keys winning.
 * A key given as `undefined` wins too, which is how one is cleared.
 *
 * @param meta - copied one level deep, so changing its keys afterwards changes nothing
 */
// @__NO_SIDE_EFFECTS__
export const meta: {
	// a refinement first, so a pipe keeps the type of the step before it, then an action, so one
	// built inside a `pipe` is typed from the step before it. An action that isn't a refinement
	// fails the first, as its `~refines` is a `boolean`, and any other schema the first two, as
	// its `~types` has no `action`, so the last takes it, unless it is an object literal written
	// in the call without a `~types`, which the first takes as a refinement
	<TInput, TOutput, TKind extends string, TDef>(
		schema: SchemaRefinement<TOutput, TInput, TKind, TDef>,
		meta: SchemaMeta
	): SchemaRefinement<TOutput, TInput, TKind, TDef>;
	<TInput, TOutput, TKind extends string, TDef>(
		schema: SchemaAction<TOutput, TInput, TKind, TDef>,
		meta: SchemaMeta
	): SchemaAction<TOutput, TInput, TKind, TDef>;
	<T extends AnySchema>(schema: T, meta: SchemaMeta): T;
} = <T extends AnySchema>(schema: T, meta: SchemaMeta): T => {
	const copy = { kind: schema.kind, def: schema.def, run: schema.run } as AnySchema as T;
	registry.set(copy, { ...registry.get(schema), ...meta });
	return copy;
};

/**
 * Reads the metadata attached to `schema` by `meta`, or `undefined` when it
 * has none. Only that object is looked at, not the schemas inside it.
 *
 * @returns the stored object, the same one on every call and the one a
 * `message` built over `schema` carries, so a change made to it through a
 * cast shows on both
 */
export const get_meta = (schema: AnySchema): Readonly<SchemaMeta> | undefined =>
	registry.get(schema);

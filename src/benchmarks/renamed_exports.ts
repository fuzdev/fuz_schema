/**
 * The library by the names it has now, for a graded version from before an
 * export was renamed: `picklist` and then `one_of` to `literals`, and
 * `variant` to `tagged_union`. What builds schemas for both versions of a
 * grade, the cases, the program of the `apart` regime, and the harvested
 * sets, goes through it, so a baseline from before a rename can still be
 * graded.
 *
 * @module
 */

import type * as schema_lib from '#lib/schema.ts';

type SchemaLib = typeof schema_lib;

/**
 * `s` itself where it has the names, and otherwise a copy of its exports
 * with them added. Only building a schema goes through the copy, never a
 * timed call.
 */
export const to_current_lib = (s: SchemaLib): SchemaLib => {
	const lib = s as unknown as Record<string, unknown>;
	if ('literals' in lib) return s;
	return {
		...lib,
		literals: lib.one_of ?? lib.picklist,
		tagged_union: lib.variant
	} as unknown as SchemaLib;
};

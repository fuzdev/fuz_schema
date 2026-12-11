/**
 * The names of the libraries under comparison, in display order, each the
 * basename of a module in `libs/`. `libs.ts` loads the modules themselves,
 * and `src/test/benchmarks.test.ts` holds what `load_libs` gives to this
 * list. A name can be a library in another mode, after the library it is
 * of: `fuz_schema_compiled` is this library with each schema compiled,
 * `zod_compiled` Zod with each root through `z.compile`, `arktype_aot` ArkType with each definition
 * compiled ahead of time by `@ark/aot`, and `fuz_schema_aot` this library with each
 * schema's guard written as a module by `to_guard_source`. The two have no
 * module in `libs/`: `built_libs.ts` builds theirs from ArkType's and this
 * library's.
 *
 * This module imports nothing, so a script that only names the libraries, to
 * start a process for each or to check one by `tsc`, loads none of them.
 *
 * @module
 */

export const LIB_NAMES = [
	'fuz_schema',
	'fuz_schema_compiled',
	'fuz_schema_aot',
	'valibot',
	'zod',
	'zod_compiled',
	'zod_mini',
	'typebox',
	'valita',
	'sury',
	'arktype',
	'arktype_aot'
] as const;

/** The name of a library under comparison, and of its module in `libs/`. */
export type LibName = (typeof LIB_NAMES)[number];

/** The library every ratio is reported against. */
export const BASELINE_LIB = 'valibot';

/**
 * The libraries that have a guard and no parse, as `fuz_schema_aot` writes
 * only a guard: they have figures of the guard rows, the bundle, cold start,
 * and memory held, each a scenario's guard where another library parses, and
 * none of a parse's time or bytes, which their cells say.
 */
export const GUARD_ONLY_LIBS: ReadonlyArray<LibName> = ['fuz_schema_aot'];

/** Whether a library has a parse, and so figures of one. */
export const has_parse = (lib: string): boolean => !GUARD_ONLY_LIBS.includes(lib as LibName);

/** Why a library of `GUARD_ONLY_LIBS` has no figure of a parse, as a results file's cell says it. */
export const NO_PARSE = 'it writes a guard, and no parse';

/**
 * The libraries with no guard of their own, as Valita has none: their guard
 * rows are their parse, and a bundle of a guard has no equivalent of theirs,
 * which their cells say.
 */
export const NO_GUARD_LIBS: ReadonlyArray<LibName> = ['valita'];

/** Whether a library has a guard of its own, apart from its parse. */
export const has_guard = (lib: string): boolean => !NO_GUARD_LIBS.includes(lib as LibName);

/** Why a library of `NO_GUARD_LIBS` has no bundle of a guard, as a results file's cell says it. */
export const NO_GUARD = 'it has no guard of its own: its guard is its parse';

/**
 * Why a library built ahead of time has no figure of building a schema, as a
 * results file's cell says it.
 */
export const NO_CREATION =
	'its schemas are made as the program is built, and it builds none as it runs';

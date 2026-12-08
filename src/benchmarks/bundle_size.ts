/**
 * Bundles a library's scenarios, and this library's exports, and measures the
 * result.
 *
 * @module
 */

import { brotliCompressSync, constants as zlib_constants, gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

import {
	load_build_plugins,
	load_distinct_plugins,
	to_distinct_source_path,
	to_lib_source_path,
	to_source_lib
} from './built_libs.ts';
import type { Scenario } from './scenarios.ts';

const ENTRY_ID = 'virtual:entry';
const SCHEMA_ID = '#lib/schema.ts';
const LIB_DIR = fileURLToPath(new URL('../lib/', import.meta.url));
const SCHEMA_PATH = `${LIB_DIR}schema.ts`;

/** The library's modules beside `schema.ts`, each a cost a consumer opts into. */
export const LIBRARY_MODULES = [
	'meta.ts',
	'standard_schema.ts',
	'schema_json.ts',
	'json_schema.ts',
	'introspect.ts',
	'compile.ts'
];

export interface BundleSize {
	minified: number;
	gzip: number;
}

export interface BuildScenarioBundleOptions {
	/**
	 * Whether the entry calls the factories (what a page that uses the schemas
	 * ships) or only exports them (what a process that wants to time the calls
	 * itself imports).
	 */
	call?: boolean;
	/**
	 * A file to resolve `#lib/schema.ts` to, for building against another version
	 * of it. A module of the library beside `schema.ts`, as `compile.ts` is,
	 * imports the working tree's by a relative path, so only a library module
	 * that imports `schema.ts` alone is built against another version.
	 */
	schema_path?: string;
	/**
	 * A file to use as the library's scenario module. Another version of the
	 * library may have another API, so it needs the scenario module written for it.
	 */
	lib_path?: string;
}

/**
 * Measures the code of a bundle.
 */
export const to_bundle_size = (code: string): BundleSize => ({
	minified: Buffer.byteLength(code),
	gzip: gzipSync(code, { level: 9 }).length
});

/**
 * The brotli bytes of a bundle's code at the highest quality, what a server that
 * compresses ahead of time sends. Reported beside gzip by `bundle.ts`, and read
 * by no rule and kept in no snapshot.
 */
export const to_brotli_size = (code: string): number =>
	brotliCompressSync(code, {
		params: { [zlib_constants.BROTLI_PARAM_QUALITY]: zlib_constants.BROTLI_MAX_QUALITY }
	}).length;

/**
 * Bundles and minifies the module `entry` is the source of.
 *
 * @param entry - the source of the entry module
 * @param schema_path - a file to resolve `#lib/schema.ts` to, by default the working tree's
 * @param label - names the bundle in the error when it isn't one chunk
 * @param modules - the sources of other modules the entry imports, by the specifier it imports each by
 * @param plugins - a build step's plugins, after the one that resolves the entry
 * @returns the code of the one chunk
 */
export const build_bundle = async (
	entry: string,
	schema_path: string = SCHEMA_PATH,
	label = 'the entry',
	modules: Record<string, string> = {},
	plugins: Array<any> = []
): Promise<string> => {
	const bundle = await rolldown({
		input: ENTRY_ID,
		platform: 'browser',
		logLevel: 'silent',
		plugins: [
			{
				name: 'virtual_entry',
				resolveId: (id) =>
					id === ENTRY_ID || Object.hasOwn(modules, id)
						? id
						: id === SCHEMA_ID
							? schema_path
							: null,
				load: (id) => (id === ENTRY_ID ? entry : Object.hasOwn(modules, id) ? modules[id] : null)
			},
			...plugins
		]
	});
	const { output } = await bundle.generate({ format: 'esm', minify: true });
	await bundle.close();
	if (output.length !== 1) throw new Error(`expected one chunk for ${label}, got ${output.length}`);
	return output[0].code;
};

/**
 * A bundle of each scenario's guard, from the library's builders module,
 * `libs/schemas/`: what its guard rows time, its `to_guard` of each schema
 * the scenario builds, the schemas of a scenario of many each guarded. A
 * built library's builders are its source library's through its build
 * step's plugins, as its scenarios are.
 *
 * @param lib - basename of a module in `libs/`
 * @returns the code of the one chunk
 */
export const build_guard_bundle = async (
	lib: string,
	scenarios: ReadonlyArray<Pick<Scenario, 'name' | 'many_schemas'>>
): Promise<string> => {
	const path = to_lib_source_path(to_source_lib(lib), 'schemas');
	const names = scenarios.map((scenario) => `schema_${scenario.name}`);
	const guards = scenarios.map((scenario) =>
		scenario.many_schemas
			? `...Object.values(schema_${scenario.name}()).map(to_guard)`
			: `to_guard(schema_${scenario.name}())`
	);
	const entry = `import {to_guard, ${names.join(', ')}} from ${JSON.stringify(path)};
export const guards = [${guards.join(', ')}];`;
	return build_bundle(entry, SCHEMA_PATH, `${lib}'s guards`, {}, await load_build_plugins(lib));
};

/**
 * Bundles and minifies an entry that imports the named scenario factories
 * from one library module, so the bundle holds the schemas' definitions plus
 * whatever library code they reach after tree shaking.
 *
 * @param lib - basename of a module in `libs/`
 * @returns the code of the one chunk
 */
export const build_scenario_bundle = async (
	lib: string,
	scenario_names: Array<string>,
	options: BuildScenarioBundleOptions = {}
): Promise<string> => {
	const { call = true, schema_path } = options;
	// a built library is its source library's module through its build step's plugins
	const lib_path = options.lib_path ?? to_lib_source_path(to_source_lib(lib), 'scenarios');
	const names = scenario_names.map((n) => `scenario_${n}`);
	const entry = call
		? `import {${names.join(', ')}} from ${JSON.stringify(lib_path)};
export const runners = [${names.map((n) => `${n}()`).join(', ')}];`
		: `export {${names.join(', ')}} from ${JSON.stringify(lib_path)};`;
	return build_bundle(entry, schema_path, lib, {}, await load_build_plugins(lib));
};

/**
 * Bundles and minifies an entry that exports one scenario's factory by index,
 * from the library's module of `libs/distinct/`: what a process that holds
 * distinct definitions imports, see `distinct.ts`. A built library's is its
 * source library's through `load_distinct_plugins`, of `count` definitions
 * written out.
 *
 * @param lib - basename of a module in `libs/`
 * @param count - how many definitions a built library's bundle holds, which a written library's does not depend on
 * @returns the code of the one chunk
 */
export const build_distinct_bundle = async (
	lib: string,
	scenario: Pick<Scenario, 'name' | 'many_schemas'>,
	count: number
): Promise<string> =>
	build_bundle(
		`export {distinct_${scenario.name}} from ${JSON.stringify(to_distinct_source_path(to_source_lib(lib)))};`,
		SCHEMA_PATH,
		`${lib}'s distinct ${scenario.name}`,
		{},
		await load_distinct_plugins(lib, scenario, count)
	);

/**
 * Measures the bundle `build_scenario_bundle` builds with the factories called.
 *
 * @param lib - basename of a module in `libs/`
 */
export const measure_bundle_size = async (
	lib: string,
	scenario_names: Array<string>,
	options: Pick<BuildScenarioBundleOptions, 'schema_path' | 'lib_path'> = {}
): Promise<BundleSize> => {
	return to_bundle_size(await build_scenario_bundle(lib, scenario_names, options));
};

/** What one export of `schema.ts` costs, in bytes of one of `BundleSize`'s measures. */
export interface ExportSize {
	name: string;
	/** A bundle of `parse` and the export, less one of `parse`. */
	alone: number;
	/**
	 * A bundle of every export, less one of every export but it: what it costs
	 * a consumer who has the rest, and so what nothing else shares.
	 */
	last_in: number;
}

export interface ExportSizes {
	/** A bundle of `parse`, which every other figure of an export has in it. */
	parse: number;
	/** A bundle of every runtime export of `schema.ts`. */
	library: number;
	/** Every runtime export but `parse`, the largest `last_in` first, then by name. */
	exports: Array<ExportSize>;
}

export interface LibrarySizes extends ExportSizes {
	/** What every export of each of `LIBRARY_MODULES` adds to `library`. */
	modules: Array<{ name: string; added: number }>;
}

/**
 * Measures a version of `schema.ts` export by export: every bundle is built at
 * once.
 *
 * @param schema_path - the version's file, by default the working tree's
 */
export const measure_export_sizes = async (
	schema_path: string = SCHEMA_PATH,
	metric: keyof BundleSize = 'gzip'
): Promise<ExportSizes> => {
	const names = Object.keys(await import(pathToFileURL(schema_path).href)).filter(
		(n) => n !== 'parse'
	);
	const measure_exports = async (list: Array<string>): Promise<number> =>
		to_bundle_size(
			await build_bundle(
				`export {${['parse', ...list].join(', ')}} from '${SCHEMA_ID}';`,
				schema_path
			)
		)[metric];
	const [parse, library, alone, without] = await Promise.all([
		measure_exports([]),
		measure_exports(names),
		Promise.all(names.map((name) => measure_exports([name]))),
		Promise.all(names.map((name) => measure_exports(names.filter((n) => n !== name))))
	]);
	return {
		parse,
		library,
		exports: names
			.map((name, i) => ({ name, alone: alone[i]! - parse, last_in: library - without[i]! }))
			.sort((a, b) => b.last_in - a.last_in || (a.name < b.name ? -1 : 1))
	};
};

/**
 * Measures this library export by export, and module by module, in the
 * working tree: every bundle is built at once. A module beside `schema.ts`
 * imports the working tree's, so only the working tree's has modules.
 */
export const measure_library_sizes = async (
	metric: keyof BundleSize = 'gzip'
): Promise<LibrarySizes> => {
	const [sizes, modules] = await Promise.all([
		measure_export_sizes(SCHEMA_PATH, metric),
		Promise.all(
			LIBRARY_MODULES.map(
				async (name) =>
					to_bundle_size(
						await build_bundle(
							`export * from '${SCHEMA_ID}';\nexport * from ${JSON.stringify(LIB_DIR + name)};`
						)
					)[metric]
			)
		)
	]);
	return {
		...sizes,
		modules: LIBRARY_MODULES.map((name, i) => ({ name, added: modules[i]! - sizes.library }))
	};
};

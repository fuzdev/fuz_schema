/**
 * The libraries of the roster whose modules are built, not written: a mode a
 * build step makes of another library's modules, as `arktype_aot` is ArkType
 * with each definition compiled ahead of time by `@ark/aot` and `fuz_schema_aot` this
 * library with each schema's guard written by `to_guard_source`, and where
 * every library's modules are, which the scripts that import one by its name
 * ask.
 *
 * A built library's modules are the production bundles a bundler with the
 * build step's plugin makes of its source library's two modules, the package
 * inlined, as an app that precompiles ships them. They are written under
 * `node_modules/.cache`, never committed, and built again when what they were
 * built from changed: the source module, the versions of the packages that
 * build it, or how this module builds.
 *
 * Only `build_lib` loads the bundler, and only when a module is stale, so a
 * process that measures imports this module for a path and holds nothing of
 * the build. The script that starts such a process builds first.
 *
 * @module
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { LibName } from './lib_names.ts';
import type { ScenarioModule } from './scenarios.ts';
import type { ScenarioSchemaModule } from './scenario_schemas.ts';

/** A library's two modules: its scenario factories, and its schemas as builders. */
export const LIB_MODULE_KINDS = ['scenarios', 'schemas'] as const;
export type LibModuleKind = (typeof LIB_MODULE_KINDS)[number];

/** How a built library is made. */
export interface BuiltLib {
	/** The library whose modules it is built from. */
	of: LibName;
	/** The packages whose versions a build depends on, the bundler aside. */
	packages: ReadonlyArray<string>;
	/** The files of this repo a build reads beyond the source module, by path from `src/`. */
	inputs: ReadonlyArray<string>;
}

/** The built libraries, by name. */
export const BUILT_LIBS: Readonly<Partial<Record<LibName, BuiltLib>>> = {
	fuz_schema_aot: {
		of: 'fuz_schema',
		packages: [],
		inputs: [
			'lib/schema.ts',
			'lib/compile.ts',
			'benchmarks/libs/schemas/fuz_schema.ts',
			'benchmarks/scenarios.ts',
			// the plugin that writes the modules, below
			'benchmarks/built_libs.ts'
		]
	},
	arktype_aot: { of: 'arktype', packages: ['arktype', '@ark/aot'], inputs: [] }
};

/** Whether a library's modules are built from another's. */
export const is_built_lib = (lib: string): boolean => Object.hasOwn(BUILT_LIBS, lib);

/**
 * The library whose modules hold a library's definitions as they are written:
 * the one a built library is built from, and any other itself.
 */
export const to_source_lib = (lib: string): string => BUILT_LIBS[lib as LibName]?.of ?? lib;

const BUILT_DIR = fileURLToPath(
	new URL('../../node_modules/.cache/fuz_schema/built/', import.meta.url)
);

/** Where a library's written module of a kind is, in `libs/`. */
export const to_lib_source_path = (lib: string, kind: LibModuleKind): string =>
	fileURLToPath(
		new URL(kind === 'scenarios' ? `./libs/${lib}.ts` : `./libs/schemas/${lib}.ts`, import.meta.url)
	);

/**
 * Where the module of a library a process imports is: the written one, or for
 * a built library the one `build_lib` wrote. A built module is `.mjs`: no
 * `package.json` reaches a file under `node_modules`, and Node would take a
 * `.js` there for CommonJS before it read it as a module.
 *
 * @param dir - where built modules are, the cache by default
 */
export const to_lib_module_path = (
	lib: string,
	kind: LibModuleKind,
	dir: string = BUILT_DIR
): string => (is_built_lib(lib) ? join(dir, `${lib}.${kind}.mjs`) : to_lib_source_path(lib, kind));

/** The same as a URL, for an `import()`. */
export const to_lib_module_url = (lib: string, kind: LibModuleKind): string =>
	pathToFileURL(to_lib_module_path(lib, kind)).href;

const require = createRequire(import.meta.url);

const to_package_version = (name: string): string =>
	(
		JSON.parse(
			readFileSync(
				fileURLToPath(new URL(`../../node_modules/${name}/package.json`, import.meta.url)),
				'utf8'
			)
		) as { version: string }
	).version;

// what a build is of: a change to any of it is a stale module. The last part is
// the options of `build`, by a name to change with them
const to_build_key = (built: BuiltLib, kind: LibModuleKind): string => {
	const hash = createHash('sha256').update(readFileSync(to_lib_source_path(built.of, kind)));
	for (const input of built.inputs) {
		hash.update(readFileSync(fileURLToPath(new URL(`../${input}`, import.meta.url))));
	}
	return hash
		.update(
			JSON.stringify([
				...built.packages.map((name) => [name, to_package_version(name)]),
				['rolldown', to_package_version('rolldown')],
				'esm, unminified, browser, one chunk'
			])
		)
		.digest('hex');
};

const write_whole = (path: string, content: string): void => {
	mkdirSync(dirname(path), { recursive: true });
	const temp_path = `${path}.${process.pid}.tmp`;
	writeFileSync(temp_path, content);
	renameSync(temp_path, path);
};

/**
 * The plugins that make a built library of its source library's modules, for
 * a bundle of those modules: what `build_lib` builds with, and what a bundle
 * of one scenario of the library is built with.
 */
export const load_build_plugins = async (lib: string): Promise<Array<any>> => {
	if (lib === 'fuz_schema_aot') return [await load_guard_source_plugin()];
	if (lib !== 'arktype_aot') return [];
	// resolved from here, so a missing package fails with its name
	const { precompile } = await import(pathToFileURL(require.resolve('@ark/aot/unplugin')).href);
	return [precompile.rolldown()];
};

const GUARD_ID = '\0fuz_schema_aot:';

/**
 * The build step of `fuz_schema_aot`: this library's two scenario modules
 * loaded in its place as modules of each schema's guard, which
 * `to_guard_source` writes from the schemas of `libs/schemas/fuz_schema.ts` as
 * a build of an app would. A factory gives the scenario's guard, and a builder
 * the same guard, so a schema built again is the one built before. It has no
 * parse, and its `to_issues` throws.
 */
const load_guard_source_plugin = async (): Promise<any> => {
	// imported here, so a process that only reads a path loads none of them
	const { to_guard_source } = await import('../lib/compile.ts');
	const schemas = await import('./libs/schemas/fuz_schema.ts');
	const { SCENARIOS } = await import('./scenarios.ts');
	const library = fileURLToPath(new URL('../lib/schema.ts', import.meta.url));
	// each guard's module, by the id the scenario modules import it by
	const guards: Map<string, string> = new Map();
	const imports: Array<string> = [];
	const factories: Array<string> = [];
	const builders: Array<string> = [];
	const add_guard = (name: string, schema: unknown): string => {
		const binding = `guard_${name}`;
		guards.set(GUARD_ID + name, to_guard_source(schema as any, 'guard', library));
		imports.push(`import { guard as ${binding} } from ${JSON.stringify(GUARD_ID + name)};`);
		return binding;
	};
	for (const scenario of SCENARIOS) {
		const name = scenario.name;
		const schema = (schemas as any)[`schema_${name}`]();
		if (!scenario.many_schemas) {
			const binding = add_guard(name, schema);
			factories.push(`export const scenario_${name} = () => ${binding};`);
			builders.push(`export const schema_${name} = () => ${binding};`);
			continue;
		}
		// every schema checks its own key, whatever the others gave, as the library's runner does
		const keys = Object.keys(schema);
		const object = `{${keys.map((key) => `${JSON.stringify(key)}: ${add_guard(`${name}_${key}`, schema[key])}`).join(', ')}}`;
		factories.push(
			`export const scenario_${name} = () => {\nconst guards = ${object};\n` +
				'return (value) => {\nlet ok = true;\nfor (const key in guards) ok = guards[key](value[key]) && ok;\nreturn ok;\n};\n};'
		);
		builders.push(`export const schema_${name} = () => (${object});`);
	}
	const scenarios_text = [...imports, ...factories].join('\n') + '\n';
	const schemas_text =
		[
			...imports,
			'export const to_guard = (guard) => guard;',
			"export const to_issues = () => {\nthrow new Error('fuz_schema_aot writes a guard, and no parse');\n};",
			...builders
		].join('\n') + '\n';
	const scenarios_path = to_lib_source_path('fuz_schema', 'scenarios');
	const schemas_path = to_lib_source_path('fuz_schema', 'schemas');
	return {
		name: 'fuz_schema_aot',
		resolveId: (id: string) => (guards.has(id) ? id : null),
		load: (id: string) =>
			guards.get(id) ??
			(id === scenarios_path ? scenarios_text : id === schemas_path ? schemas_text : null)
	};
};

/**
 * Builds a built library's two modules where they are stale, and does nothing
 * for any other library.
 *
 * @param dir - where to build, the cache by default
 * @returns whether a module was built
 */
export const build_lib = async (lib: string, dir: string = BUILT_DIR): Promise<boolean> => {
	const built = BUILT_LIBS[lib as LibName];
	if (!built) return false;
	let did = false;
	for (const kind of LIB_MODULE_KINDS) {
		const path = to_lib_module_path(lib, kind, dir);
		const key_path = `${path}.key`;
		const key = to_build_key(built, kind);
		if (existsSync(path) && existsSync(key_path) && readFileSync(key_path, 'utf8') === key)
			continue;
		const { rolldown } = await import('rolldown');
		const bundle = await rolldown({
			input: to_lib_source_path(built.of, kind),
			platform: 'browser',
			logLevel: 'silent',
			plugins: await load_build_plugins(lib)
		});
		const { output } = await bundle.generate({ format: 'esm' });
		await bundle.close();
		if (output.length !== 1) {
			throw new Error(`expected one chunk for ${lib}'s ${kind}, got ${output.length}`);
		}
		// the key last, so a module without its key is built again
		write_whole(path, output[0].code);
		write_whole(key_path, key);
		did = true;
	}
	return did;
};

/** Builds every built library where it is stale. */
export const build_libs = async (): Promise<void> => {
	for (const lib of Object.keys(BUILT_LIBS)) await build_lib(lib);
};

/** A built library's two modules, built first where they are stale. */
export const load_built_lib = async (
	lib: LibName
): Promise<{ scenarios: ScenarioModule; schemas: ScenarioSchemaModule }> => {
	await build_lib(lib);
	return {
		scenarios: await import(to_lib_module_url(lib, 'scenarios')),
		schemas: await import(to_lib_module_url(lib, 'schemas'))
	};
};

import { afterAll, assert, describe, test } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
	BUILT_LIBS,
	LIB_MODULE_KINDS,
	build_lib,
	is_built_lib,
	to_lib_module_path,
	to_lib_source_path,
	to_source_lib
} from '../benchmarks/built_libs.ts';
import { has_entry_form, prepare_entry } from '../benchmarks/child.ts';
import { LIB_NAMES } from '../benchmarks/lib_names.ts';
import type { ScenarioSchemaModule } from '../benchmarks/scenario_schemas.ts';

describe('the libraries whose modules are built', () => {
	test('each is of the roster, and built from a library of it that is written', () => {
		for (const [lib, built] of Object.entries(BUILT_LIBS)) {
			assert.include(LIB_NAMES, lib);
			assert.include(LIB_NAMES, built.of);
			assert.ok(!is_built_lib(built.of), `${built.of} is built too`);
			assert.strictEqual(to_source_lib(lib), built.of);
		}
	});

	test('a written library is its own source, at its module in `libs/`', () => {
		assert.ok(!is_built_lib('valibot'));
		assert.strictEqual(to_source_lib('valibot'), 'valibot');
		assert.match(to_lib_module_path('valibot', 'scenarios'), /src\/benchmarks\/libs\/valibot\.ts$/);
		assert.match(
			to_lib_module_path('valibot', 'schemas'),
			/src\/benchmarks\/libs\/schemas\/valibot\.ts$/
		);
		assert.strictEqual(
			to_lib_module_path('valibot', 'schemas'),
			to_lib_source_path('valibot', 'schemas')
		);
	});

	test('every library that is not built has both of its modules written', () => {
		for (const lib of LIB_NAMES) {
			for (const kind of LIB_MODULE_KINDS) {
				assert.strictEqual(
					existsSync(to_lib_source_path(lib, kind)),
					!is_built_lib(lib),
					`${lib} ${kind}`
				);
			}
		}
	});

	test('a built library has no module in `libs/`, and its own outside the source', () => {
		for (const lib of Object.keys(BUILT_LIBS)) {
			for (const kind of LIB_MODULE_KINDS) {
				assert.match(to_lib_module_path(lib, kind), /node_modules\/\.cache\/fuz_schema\/built\//);
			}
		}
	});
});

describe('has_entry_form', () => {
	test('every library has a bundled entry, and every one but a built library an unbundled one', () => {
		for (const lib of LIB_NAMES) {
			assert.ok(has_entry_form(lib, 'bundled'), lib);
			assert.strictEqual(has_entry_form(lib, 'unbundled'), !is_built_lib(lib), lib);
		}
	});

	test('an entry of a form a library lacks is refused, and never written', async () => {
		let message = '';
		try {
			await prepare_entry('arktype_aot', 'string', 'unbundled');
		} catch (error) {
			message = (error as Error).message;
		}
		assert.include(message, 'arktype_aot has no unbundled entry');
	});
});

describe('build_lib', () => {
	// built apart from the cache the scripts and the other tests read
	const dir = mkdtempSync(join(tmpdir(), 'fuz_schema_built_'));
	afterAll(() => rmSync(dir, { recursive: true, force: true }));
	const lib = 'arktype_aot';

	test('does nothing for a library that is written', async () => {
		assert.strictEqual(await build_lib('valibot', dir), false);
	});

	test('builds a module that is missing, leaves one that is fresh, and builds one whose key is another', async () => {
		assert.strictEqual(await build_lib(lib, dir), true, 'a missing module builds');
		assert.strictEqual(await build_lib(lib, dir), false, 'a fresh build is left');
		const path = to_lib_module_path(lib, 'scenarios', dir);
		const key_path = `${path}.key`;
		const key = readFileSync(key_path, 'utf8');
		assert.match(key, /^[0-9a-f]{64}$/);
		const source = readFileSync(path, 'utf8');

		writeFileSync(key_path, 'of another source');
		writeFileSync(path, '');
		assert.strictEqual(await build_lib(lib, dir), true, 'a stale key builds');
		assert.strictEqual(readFileSync(key_path, 'utf8'), key);
		assert.strictEqual(readFileSync(path, 'utf8'), source);
		// a module without its key is built again too
		rmSync(`${to_lib_module_path(lib, 'schemas', dir)}.key`);
		assert.strictEqual(await build_lib(lib, dir), true, 'a missing key builds');
		assert.strictEqual(await build_lib(lib, dir), false);
	});

	test('what it builds is compiled ahead of time: it imports nothing, and makes no code as it runs', async () => {
		await build_lib(lib, dir);
		for (const kind of LIB_MODULE_KINDS) {
			const path = to_lib_module_path(lib, kind, dir);
			assert.match(path, /\.mjs$/);
			const source = readFileSync(path, 'utf8');
			assert.notMatch(source, /^import /m, kind);
			assert.match(source, /^export \{[^}]*\b(?:scenario|schema)_string\b/m, kind);
			// the compiler ArkType runs as it is imported, which the build step leaves out
			assert.notInclude(source, 'new Function', kind);
		}
	});
});

describe('build_lib of this library with its guards written', () => {
	const dir = mkdtempSync(join(tmpdir(), 'fuz_schema_built_'));
	afterAll(() => rmSync(dir, { recursive: true, force: true }));
	const lib = 'fuz_schema_aot';

	test('what it builds is each guard `to_guard_source` writes: it imports nothing, and has no parse', async () => {
		assert.strictEqual(await build_lib(lib, dir), true);
		for (const kind of LIB_MODULE_KINDS) {
			const source = readFileSync(to_lib_module_path(lib, kind, dir), 'utf8');
			// no guard of a scenario holds a format action, so none imports the library
			assert.notMatch(source, /^import /m, kind);
			assert.notInclude(source, 'new Function', kind);
			assert.match(source, /^export \{[^}]*\b(?:scenario|schema)_string\b/m, kind);
		}
		const schemas: ScenarioSchemaModule = await import(
			pathToFileURL(to_lib_module_path(lib, 'schemas', dir)).href
		);
		assert.strictEqual(schemas.to_output, undefined);
		assert.throws(() => schemas.to_issues(schemas.schema_string()), /no parse/);
	});

	test('its key reads every file its modules are written from, and a fresh build is left', async () => {
		await build_lib(lib, dir);
		assert.strictEqual(await build_lib(lib, dir), false);
		assert.sameMembers(
			[...BUILT_LIBS[lib]!.inputs],
			[
				'lib/schema.ts',
				'lib/compile.ts',
				'benchmarks/libs/schemas/fuz_schema.ts',
				'benchmarks/scenarios.ts',
				'benchmarks/built_libs.ts'
			]
		);
	});
});

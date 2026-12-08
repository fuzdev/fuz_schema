/**
 * Retained heap across libraries. See `heap.ts` for the method.
 *
 * Usage:
 *   gro run src/benchmarks/run_heap.ts
 *   gro run src/benchmarks/run_heap.ts --lib fuz_schema --lib valibot --scenario type_json
 *
 * @module
 */

import {
	DataArg,
	LibNamesArg,
	ScenarioNamesArg,
	meta,
	parse_args,
	s,
	write_benchmark_data
} from './args.ts';
import { build_libs } from './built_libs.ts';
import { DISTINCT_UNVARIED } from './distinct.ts';
import { HEAP_COUNTS, measure_retained_heap, type RetainedHeap } from './heap.ts';
import { LIB_NAMES } from './lib_names.ts';
import { COMPARED_LIB_PACKAGES, format_benchmark_header } from './machine.ts';
import { NO_COMPILATION_CACHE_FLAG, format_table } from './measure.ts';
import type { ScenarioName } from './scenarios.ts';

const Args = s.object({
	_: s.with_default_fn(s.array(s.string), () => []),
	lib: meta(
		s.with_default_fn(LibNamesArg, () => [...LIB_NAMES]),
		{ description: 'library names to run' }
	),
	scenario: meta(
		s.with_default_fn(ScenarioNamesArg, (): Array<ScenarioName> => ['object_flat', 'type_json']),
		{ description: 'scenario names to run' }
	),
	data: DataArg
});

const args = parse_args(Args);

console.log(format_benchmark_header([...COMPARED_LIB_PACKAGES, 'rolldown']));

const to_kb = (bytes: number): string => (bytes / 1024).toFixed(1);

const rows: Array<Array<string>> = [
	[
		'scenario',
		'lib',
		'heap KB',
		'code KB',
		'external KB',
		'total KB',
		'B per further schema',
		'its code B'
	]
];

// a built library's modules, before the processes that import them
await build_libs();

// every reading, by scenario then library, for `--data`
const measured: Record<string, Record<string, RetainedHeap>> = {};

for (const scenario of args.scenario) {
	measured[scenario] = {};
	for (const lib of args.lib) {
		const heap = await measure_retained_heap(lib, scenario);
		measured[scenario][lib] = heap;
		rows.push([
			scenario,
			lib,
			to_kb(heap.heap_bytes),
			to_kb(heap.code_bytes),
			to_kb(heap.external_bytes),
			to_kb(heap.total_bytes),
			String(heap.further_schema_bytes),
			String(heap.further_schema_code_bytes)
		]);
	}
}

console.log(
	'\nretained heap after building one schema and parsing once, over a bare process;\n' +
		'the last column is what each further schema adds, read between processes holding ' +
		`${HEAP_COUNTS.few} and ${HEAP_COUNTS.many}, past the engine's tier-up,\n` +
		'machine code and the trusted spaces beside it (bytecode, deoptimization data) left out,\n' +
		'which the column after it is: what a library that makes or ships code per schema holds for each\n'
);
console.log(format_table(rows, 2));
console.log(
	"\nEvery further schema is the scenario's with one more optional key, named for its index, so each\n" +
		`is a definition of its own, as an app's schemas are, in processes under ${NO_COMPILATION_CACHE_FLAG}.\n` +
		`A scenario with no object (${DISTINCT_UNVARIED.join(', ')}) has no key to add, and is one definition built again.\n` +
		'A library built ahead of time holds each definition written out, in a bundle built for the count.'
);

if (args.data !== undefined) {
	// what the table above was printed from, unformatted
	write_benchmark_data(args.data, 'heap', {
		counts: HEAP_COUNTS,
		rows: args.scenario.map((scenario) => ({
			scenario,
			libs: Object.fromEntries(args.lib.map((lib) => [lib, measured[scenario]![lib]!]))
		}))
	});
}

/**
 * Bundle-size benchmark: what each library costs to ship for each scenario.
 *
 * Each measurement bundles an entry that imports one scenario factory from one
 * library module and calls it, so the bundle holds the schema's definition
 * plus whatever library code it reaches after tree shaking. The `all` column
 * bundles every scenario together, showing how the shared cost amortizes.
 *
 * Then each library's guard alone, the same way: an entry that imports a
 * scenario's schema from the library's builders module and makes its guard,
 * `to_guard`, which its guard rows time. A library with no guard of its own,
 * `NO_GUARD_LIBS`, has none, and a library with no parse is a guard in both
 * tables.
 *
 * Then how a bundle grows: every library's scenarios bundled together a step
 * at a time, in the order of `SCENARIOS`, each step adding one scenario, its
 * roots counted (`app` has one for each of `APP_KEYS`), and the same of each
 * library's guards, as a guard alone is. The scenarios are of different
 * kinds, so a step's bytes are of the kind it adds, in that place.
 *
 * Then this library alone, whole and export by export, see `LibrarySizes`.
 *
 * The scenario table is printed in gzipped bytes, then again in brotli's, which
 * no rule reads and `sizes.json` doesn't keep.
 *
 * Usage:
 *   gro run src/benchmarks/bundle.ts
 *   gro run src/benchmarks/bundle.ts --raw   # minified bytes instead of gzip, and no brotli
 *
 * @module
 */

import { DataArg, meta, parse_args, s, write_benchmark_data } from './args.ts';
import { APP_KEYS, SCENARIOS } from './scenarios.ts';
import { load_libs } from './libs.ts';
import { COMPARED_LIB_PACKAGES, format_benchmark_header } from './machine.ts';
import {
	build_guard_bundle,
	build_scenario_bundle,
	measure_library_sizes,
	to_brotli_size,
	to_bundle_size,
	type BundleSize
} from './bundle_size.ts';
import { format_table } from './measure.ts';
import type { BenchmarkMissing, BundleSizes } from './results_schema.ts';
import { BASELINE_LIB, NO_GUARD, has_guard } from './lib_names.ts';

const Args = s.object({
	_: s.with_default_fn(s.array(s.string), () => []),
	raw: meta(s.with_default(s.boolean, false), {
		description: 'minified bytes in place of gzip, and no brotli table'
	}),
	data: DataArg
});

const { raw, data: data_path } = parse_args(Args);

const libs = await load_libs();

console.log(format_benchmark_header([...COMPARED_LIB_PACKAGES, 'rolldown']));

const metric: keyof BundleSize = raw ? 'minified' : 'gzip';

const columns = [...SCENARIOS.map((s) => [s.name]), SCENARIOS.map((s) => s.name)];
const headers = [...SCENARIOS.map((s) => s.name), 'all'];

const rows: Array<{ lib: string; sizes: Array<number>; brotli: Array<number> }> = [];
// every measure of every bundle, by library then column, for `--data`
const measured: Record<string, Array<BundleSizes>> = {};
for (const lib of libs) {
	const sizes: Array<number> = [];
	const brotli: Array<number> = [];
	measured[lib.name] = [];
	for (const column of columns) {
		const code = await build_scenario_bundle(lib.name, column);
		const size = to_bundle_size(code);
		sizes.push(size[metric]);
		if (!raw) brotli.push(to_brotli_size(code));
		if (data_path !== undefined) {
			measured[lib.name]!.push({ ...size, brotli: raw ? to_brotli_size(code) : brotli.at(-1)! });
		}
	}
	rows.push({ lib: lib.name, sizes, brotli });
}

// each library's guard alone, by column, for those with a guard of their own
const guard_measured: Record<string, Array<BundleSizes>> = {};
for (const lib of libs.filter((lib) => has_guard(lib.name))) {
	guard_measured[lib.name] = [];
	for (const column of columns) {
		const code = await build_guard_bundle(
			lib.name,
			SCENARIOS.filter((scenario) => column.includes(scenario.name))
		);
		guard_measured[lib.name]!.push({ ...to_bundle_size(code), brotli: to_brotli_size(code) });
	}
}

// every library's scenarios together a step at a time, the first step a scenario alone
const growth_steps = SCENARIOS.map((scenario, i) => ({
	added: scenario.name,
	scenarios: i + 1,
	roots: SCENARIOS.slice(0, i + 1).reduce(
		(count, s) => count + (s.many_schemas ? APP_KEYS.length : 1),
		0
	),
	names: SCENARIOS.slice(0, i + 1).map((s) => s.name)
}));
const growth_measured: Record<string, Array<BundleSizes>> = {};
for (const lib of libs) {
	growth_measured[lib.name] = [];
	for (const step of growth_steps) {
		const code = await build_scenario_bundle(lib.name, step.names);
		growth_measured[lib.name]!.push({ ...to_bundle_size(code), brotli: to_brotli_size(code) });
	}
}
// the same of each library's guards, for those with a guard of their own
const guard_growth_measured: Record<string, Array<BundleSizes>> = {};
for (const lib of libs.filter((lib) => has_guard(lib.name))) {
	guard_growth_measured[lib.name] = [];
	for (const step of growth_steps) {
		const code = await build_guard_bundle(
			lib.name,
			SCENARIOS.filter((scenario) => step.names.includes(scenario.name))
		);
		guard_growth_measured[lib.name]!.push({
			...to_bundle_size(code),
			brotli: to_brotli_size(code)
		});
	}
}

const baseline = rows.find((r) => r.lib === BASELINE_LIB)!;

const format_cell = (size: number, baseline_size: number): string =>
	`${size} (${(size / baseline_size).toFixed(2)}x)`;

console.log(`\nbundle size, ${raw ? 'minified' : 'minified + gzip'} bytes (vs ${BASELINE_LIB})\n`);
console.log(
	format_table([
		['lib', ...headers],
		...rows.map((r) => [r.lib, ...r.sizes.map((s, i) => format_cell(s, baseline.sizes[i]!))])
	])
);
if (!raw) {
	console.log(
		`\nthe same, minified + brotli at its highest quality, reported beside gzip (vs ${BASELINE_LIB})\n`
	);
	console.log(
		format_table([
			['lib', ...headers],
			...rows.map((r) => [r.lib, ...r.brotli.map((s, i) => format_cell(s, baseline.brotli[i]!))])
		])
	);
}

const guard_baseline = guard_measured[BASELINE_LIB]!;
console.log(
	`\na guard alone, each library's \`to_guard\` of the scenario's schemas, ${raw ? 'minified' : 'minified + gzip'} bytes (vs ${BASELINE_LIB})\n`
);
console.log(
	format_table([
		['lib', ...headers],
		...libs.map((lib) => {
			const sizes = guard_measured[lib.name];
			return [
				lib.name,
				...headers.map((_, i) =>
					sizes ? format_cell(sizes[i]![metric], guard_baseline[i]![metric]) : '-'
				)
			];
		})
	])
);
if (libs.some((lib) => !has_guard(lib.name))) {
	console.log(`\n\`-\` is a library where ${NO_GUARD}.`);
}

console.log(
	`\nhow a bundle grows: the scenarios together, one more each step, ${raw ? 'minified' : 'minified + gzip'} bytes, and what the step added\n`
);
// a library's sizes a step at a time, each with what its step added, or `-` where it has none
const format_growth = (
	growth: Readonly<Record<string, ReadonlyArray<BundleSizes>>>
): Array<Array<string>> => [
	['lib', ...growth_steps.map((step) => `+${step.added} (${step.roots})`)],
	...libs.map((lib) => {
		const sizes = growth[lib.name];
		return [
			lib.name,
			...growth_steps.map((_, i) =>
				!sizes
					? '-'
					: i === 0
						? String(sizes[i]![metric])
						: `${sizes[i]![metric]} (+${sizes[i]![metric] - sizes[i - 1]![metric]})`
			)
		];
	})
];
console.log(format_table(format_growth(growth_measured)));
console.log(
	'\na column is every scenario up to it in one bundle, with how many roots it holds; a step adds\n' +
		'one scenario, of its own kind, so its bytes are of that kind in that place.'
);
console.log(
	`\nhow a bundle of guards grows, the same way, ${raw ? 'minified' : 'minified + gzip'} bytes\n`
);
console.log(format_table(format_growth(guard_growth_measured)));

const format_signed = (bytes: number): string => `${bytes >= 0 ? '+' : ''}${bytes}`;

const library = await measure_library_sizes(metric);

console.log(
	`\nthis library, ${raw ? 'minified' : 'minified + gzip'} bytes: ` +
		`every export of schema.ts ${library.library}, parse alone ${library.parse}\n`
);
console.log(
	format_table([
		['export', 'alone', 'last in'],
		...library.exports.map((e) => [e.name, format_signed(e.alone), format_signed(e.last_in)])
	])
);
console.log(
	'\nalone: a bundle of parse and the export, over one of parse\n' +
		'last in: every export, over every export but it\n' +
		'added: every export of schema.ts and of the module, over every export of schema.ts\n'
);
console.log(
	format_table([
		['module', 'added'],
		...library.modules.map((m) => [m.name, format_signed(m.added)])
	])
);

if (data_path !== undefined) {
	// what the tables above were printed from, unformatted, in every measure
	const to_libs = (column: number): Record<string, BundleSizes> =>
		Object.fromEntries(libs.map((lib) => [lib.name, measured[lib.name]![column]!]));
	const to_guard_libs = (column: number): Record<string, BundleSizes | BenchmarkMissing> =>
		Object.fromEntries(
			libs.map((lib) => [
				lib.name,
				guard_measured[lib.name]?.[column] ?? { none: 'no_equivalent' as const, why: NO_GUARD }
			])
		);
	write_benchmark_data(data_path, 'bundle', {
		rows: SCENARIOS.map((scenario, i) => ({ scenario: scenario.name, libs: to_libs(i) })),
		all: to_libs(SCENARIOS.length),
		growth: {
			rows: growth_steps.map((step, i) => ({
				added: step.added,
				scenarios: step.scenarios,
				roots: step.roots,
				libs: Object.fromEntries(libs.map((lib) => [lib.name, growth_measured[lib.name]![i]!]))
			}))
		},
		guards: {
			rows: SCENARIOS.map((scenario, i) => ({ scenario: scenario.name, libs: to_guard_libs(i) })),
			all: to_guard_libs(SCENARIOS.length),
			growth: {
				rows: growth_steps.map((step, i) => ({
					added: step.added,
					scenarios: step.scenarios,
					roots: step.roots,
					libs: Object.fromEntries(
						libs.map((lib) => [
							lib.name,
							guard_growth_measured[lib.name]?.[i] ?? {
								none: 'no_equivalent' as const,
								why: NO_GUARD
							}
						])
					)
				}))
			}
		},
		library: {
			measure: metric,
			parse: library.parse,
			library: library.library,
			exports: library.exports,
			modules: library.modules
		}
	});
}

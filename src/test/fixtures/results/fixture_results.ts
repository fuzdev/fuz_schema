/**
 * The fixture run: a whole results file with invented numbers, for the tests
 * and for building the site without a published run. Every figure is made by
 * a formula here from a base and a factor per library, so none of them is a
 * measurement, and the file says so wherever it names itself: its kind is
 * `fixture`, which is never publishable.
 *
 * It has one of every kind of cell a page must draw: a row `zod_compiled`
 * has no figure of, a survey shape a library can't express and an input one
 * answers otherwise, a row at the call floor, a spread wide enough that a gap
 * is inside it, two libraries whose means are inside each other's bands,
 * heap bytes every process read alike and heap bytes that range over a few
 * levels, and a library built ahead of time, with no figure of building a
 * schema.
 *
 * `fuz_schema_compiled` is this library in its compiled mode, with factors
 * that run the way the mode does: a bigger bundle than the interpreter's, a
 * slower cold start, and more held, for a parse of valid input and a guard
 * faster as a mean than every other library's but Sury's, which it is about
 * equal to. On invalid input it is level with the interpreter, a little over
 * it and inside the two spreads, as its parse of one is the interpreter's
 * after compiled code has run to its first failure. It has a figure of every
 * scenario, and of every survey row but one of a shape that throws.
 *
 * `fuz_schema_aot` is the guard `to_guard_source` writes, and no parse: a
 * guard level with the compiled mode's, the smallest bundle, and no figure of
 * a parse, its issues, or its allocation, which its cells say.
 *
 * The factors bear out the README's claims, `src/test/readme_claims.ts`: each
 * library ahead or behind where a claim says it is, and Valita and Sury about
 * equal to the mode of their kind on valid input and as a guard.
 *
 * `fixture_run.json` beside this is what it builds, written by
 * `update.task.ts`, and `src/test/results_schema.test.ts` fails when the file
 * is stale.
 *
 * @module
 */

import {
	LIB_NAMES,
	NO_CREATION,
	NO_GUARD,
	NO_PARSE,
	has_guard,
	has_parse,
	type LibName
} from '../../../benchmarks/lib_names.ts';
import { RESULTS_LIB_INFO, RESULTS_STEPS } from '../../../benchmarks/results_plan.ts';
import {
	BENCHMARK_FULL_ARGS,
	type BenchmarkData,
	type BenchmarkId,
	type BenchmarkMissing,
	type BenchmarkResults,
	type BenchmarkSection,
	type BenchmarkTiming
} from '../../../benchmarks/results_schema.ts';

/** The scenarios of the fixture, each with what one parse of it is taken to cost this library. */
const SCENARIOS: ReadonlyArray<{ name: string; ns: number; bytes: number; recursive: boolean }> = [
	{ name: 'string', ns: 20, bytes: 300, recursive: false },
	{ name: 'object_flat', ns: 100, bytes: 800, recursive: false },
	{ name: 'list', ns: 9000, bytes: 950, recursive: false },
	{ name: 'type_json', ns: 1500, bytes: 1700, recursive: true },
	{ name: 'app', ns: 1800, bytes: 2200, recursive: true }
];

type Factors = Readonly<Record<LibName, number>>;

// what each library is taken to cost, as a multiple of this library's figure
const VALID: Factors = {
	fuz_schema: 1,
	fuz_schema_compiled: 0.15,
	fuz_schema_aot: 0.15,
	valibot: 2.4,
	zod: 1.9,
	zod_compiled: 0.4,
	zod_mini: 4.2,
	typebox: 0.2,
	valita: 1.3,
	// level with this library compiled as a mean, the two bands inside each other
	sury: 0.17,
	// ArkType runs compiled code in either mode, and is about equal to this library compiled
	// in both as a mean
	arktype: 0.21,
	arktype_aot: 0.19
};
// this library compiled is level with the interpreter: each row inside its two spreads.
// Valita is the faster of the libraries that interpret, and of the ones that generate
// code TypeBox's check, ArkType, and ArkType AOT are faster than this library
// compiled, and Sury on a list alone, by `ROW_FACTORS`
const INVALID: Factors = {
	fuz_schema: 1.5,
	fuz_schema_compiled: 1.55,
	fuz_schema_aot: 1.55,
	valibot: 5,
	zod: 28,
	zod_compiled: 10,
	zod_mini: 16,
	typebox: 0.2,
	valita: 1.3,
	// past the margin of about equal behind this library compiled, as a mean
	sury: 2.6,
	// a failed call of ArkType builds its errors when they are read, and these rows read none
	arktype: 0.5,
	arktype_aot: 0.45
};
// This library compiled is ahead of TypeBox and compiled Zod by more than the margin of
// about equal, and Sury and ArkType AOT are about equal to it, and level with each
// other as means, the two bands inside each other, which the recursive scenario brings
// them to: on any other row both are behind TypeBox
const GUARD: Factors = {
	fuz_schema: 1,
	fuz_schema_compiled: 0.13,
	fuz_schema_aot: 0.13,
	valibot: 6.5,
	zod: 1.6,
	zod_compiled: 0.19,
	zod_mini: 4.3,
	typebox: 0.18,
	valita: 1.3,
	sury: 0.25,
	arktype: 0.42,
	arktype_aot: 0.255
};
// the invalid input again with the issues read: what a library that builds them in
// its parse takes on `INVALID`, and more for one that works them out when they are read,
// as Valita and ArkType do, and for TypeBox, whose check builds none. ArkType
// AOT stays ahead of this library with its issues read
const ISSUES: Factors = {
	fuz_schema: 1.5,
	fuz_schema_compiled: 1.55,
	fuz_schema_aot: 1.55,
	valibot: 5,
	zod: 28,
	zod_compiled: 10,
	zod_mini: 16,
	typebox: 4,
	valita: 2.6,
	sury: 2.6,
	arktype: 1.8,
	arktype_aot: 1
};
// a cold start's parses run code the engine has not optimized yet, where the compiled
// mode's lead over the interpreter is less, as the published run has it
const COLD_VALID: Factors = {
	...VALID,
	fuz_schema_compiled: 0.8,
	// quicker to a first parse than either mode, as it compiles nothing and carries no library
	fuz_schema_aot: 0.6,
	sury: 1.2,
	arktype: 1.6,
	// quicker to a first parse than this library compiled, whose compiles it does not pay
	arktype_aot: 0.9
};
const SIZE: Factors = {
	fuz_schema: 1,
	fuz_schema_compiled: 14,
	fuz_schema_aot: 0.4,
	valibot: 1.5,
	zod: 24,
	zod_compiled: 31,
	zod_mini: 5.5,
	typebox: 38,
	valita: 1.2,
	// more than this library compiled, as each library that compiles a schema carries
	sury: 16,
	// as it is imported ArkType carries its parser of definitions and its compiler, and
	// AOT neither
	arktype: 120,
	arktype_aot: 5
};
const HELD: Factors = {
	fuz_schema: 1,
	fuz_schema_compiled: 1.5,
	fuz_schema_aot: 0.8,
	valibot: 1.4,
	zod: 22,
	zod_compiled: 25,
	zod_mini: 5,
	typebox: 32,
	valita: 1.3,
	sury: 6,
	arktype: 60,
	// less than this library compiled, which carries its compiler, and more than as imported
	arktype_aot: 1.2
};
const TYPES: Factors = {
	fuz_schema: 1,
	fuz_schema_compiled: 1.1,
	fuz_schema_aot: 1,
	valibot: 1.9,
	zod: 7.7,
	zod_compiled: 7.8,
	zod_mini: 1.2,
	typebox: 0.5,
	valita: 1.6,
	sury: 2.2,
	// one figure: precompiling leaves a definition's type as it was written
	arktype: 3,
	arktype_aot: 3
};

/**
 * Where a library's factor on one row is not its factor on the rest, by
 * scenario and input: a library that is the slower as a mean and the faster
 * on a row, as plain Zod is on a list and Valita on a string, and the recursive scenario, where
 * TypeBox is the slower on valid input and as a guard, a flat object,
 * where TypeBox is faster than this library compiled, and a list of invalid
 * input, where Sury is.
 */
const ROW_FACTORS: Readonly<Record<string, Partial<Factors>>> = {
	'string:valid': { valita: 0.8 },
	'string:guard': { valita: 0.8 },
	'object_flat:valid': { fuz_schema_compiled: 0.3 },
	'list:valid': { zod: 0.8 },
	'list:guard': { zod: 0.8 },
	'list:invalid': { sury: 1.2 },
	'list:issues': { sury: 1.2 },
	'type_json:valid': { typebox: 1.2 },
	// compiled code is taken to gain least on the recursive scenario
	'type_json:guard': { typebox: 1.2, zod: 1.25, fuz_schema_compiled: 1.15, fuz_schema_aot: 1.15 }
};

const UNCOMPILED: BenchmarkMissing = {
	none: 'uncompiled',
	why: '`z.compile` hands the root back uncompiled'
};

const round = (n: number, digits = 2): number => Number(n.toFixed(digits));

/** The spread every timing of the fixture has, but the one made wide on purpose. */
const SPREAD = 0.03;

const to_timing = (ns: number, spread: number = SPREAD): BenchmarkTiming => ({
	ns: round(ns),
	batch_ns: round(ns * 0.95),
	min_ns: round(ns * (1 - spread)),
	max_ns: round(ns * (1 + spread)),
	spread
});

const to_libs = <T>(to_entry: (lib: LibName) => T): Record<string, T> =>
	Object.fromEntries(LIB_NAMES.map((lib) => [lib, to_entry(lib)]));

const to_section = <TId extends BenchmarkId>(
	id: TId,
	data: BenchmarkData[TId]
): BenchmarkSection<TId> => {
	const step = RESULTS_STEPS.find((s) => s.id === id)!;
	return {
		status: 'measured',
		script: step.script,
		command: `node src/benchmarks/fixture.ts ${id}`,
		args: [...BENCHMARK_FULL_ARGS],
		duration_ms: 60_000,
		data
	} as BenchmarkSection<TId>;
};

const create_run = (): BenchmarkData['run'] => ({
	regime: 'shared',
	passes: 5,
	duration_ms: 500,
	warm_ms: 100,
	call: { min_ns: 4, max_ns: 4.4 },
	rows: SCENARIOS.flatMap((scenario) =>
		(
			[
				['valid', VALID],
				['invalid', INVALID],
				['guard', GUARD],
				['issues', ISSUES]
			] as const
		).map(([input, factors]) => ({
			scenario: scenario.name,
			input,
			libs: to_libs((lib) =>
				!has_parse(lib) && input !== 'guard'
					? { none: 'no_equivalent' as const, why: NO_PARSE }
					: lib === 'zod_compiled' && scenario.name === 'type_json'
						? UNCOMPILED
						: // one spread made wide: compiled Zod's guard of a flat object, level with TypeBox's
							lib === 'zod_compiled' && scenario.name === 'object_flat' && input === 'guard'
							? to_timing(scenario.ns * GUARD.typebox * 1.04, 0.08)
							: to_timing(
									scenario.ns * (ROW_FACTORS[`${scenario.name}:${input}`]?.[lib] ?? factors[lib])
								)
			)
		}))
	)
});

const create_survey = (): BenchmarkData['survey'] => {
	const others = ['fuz_schema_compiled', 'valibot', 'zod', 'zod_compiled'] as const;
	const to_row = (
		shape: string,
		input: string,
		does: string,
		valid: boolean,
		ns: number,
		factors: Readonly<Record<(typeof others)[number], number | BenchmarkMissing>>
	): BenchmarkData['survey']['rows'][number] => ({
		shape,
		input,
		does,
		valid,
		libs: {
			fuz_schema: { ns: round(ns), spread: SPREAD },
			...Object.fromEntries(
				others.map((lib) => {
					const factor = factors[lib];
					return [
						lib,
						typeof factor === 'number' ? { ns: round(ns * factor), spread: SPREAD } : factor
					];
				})
			)
		}
	});
	return {
		regime: 'shared',
		passes: 3,
		duration_ms: 150,
		warm_ms: 60,
		subject: 'fuz_schema',
		others: [...others],
		call: { min_ns: 4.2, max_ns: 4.4 },
		call_floor_ns: 8.8,
		// the order the summary takes, which is not the order the rows come in
		kinds: [
			'primitive',
			'guard',
			'array',
			'object identity',
			'object copy',
			'union',
			'lazy',
			'issue at the root',
			'issue at depth 1',
			'many issues'
		],
		rows: [
			to_row('string', 'valid', 'primitive', true, 18, {
				fuz_schema_compiled: 0.9,
				valibot: 1.3,
				zod: 2.4,
				zod_compiled: 1.7
			}),
			to_row('string', 'invalid', 'issue at the root', false, 32, {
				fuz_schema_compiled: 1.04,
				valibot: 2.5,
				zod: 20,
				zod_compiled: 24
			}),
			// a shape that throws, which a compiled parse has no form of
			to_row('throw_string', 'valid', 'primitive', true, 19, {
				fuz_schema_compiled: {
					none: 'no_equivalent',
					why: 'a compiled parse returns a result, and has no form that throws'
				},
				valibot: 1.3,
				zod: 2.3,
				zod_compiled: 1.6
			}),
			// at the call floor: this library's time is under twice the empty call
			to_row('is_string', 'valid', 'guard', true, 8, {
				fuz_schema_compiled: 0.9,
				valibot: 1.5,
				zod: 1.6,
				zod_compiled: 1.1
			}),
			to_row('object', 'valid', 'object identity', true, 110, {
				fuz_schema_compiled: 0.55,
				valibot: 2.6,
				zod: 1.8,
				zod_compiled: 0.5
			}),
			to_row('object', 'one_bad', 'issue at depth 1', false, 150, {
				fuz_schema_compiled: 1.03,
				valibot: 3.4,
				zod: 9,
				zod_compiled: 8.5
			}),
			to_row('strip_object', 'valid', 'object copy', true, 210, {
				fuz_schema_compiled: 0.6,
				valibot: 1.6,
				zod: 0.8,
				zod_compiled: 0.36
			}),
			to_row('array_numbers', 'valid_100', 'array', true, 700, {
				fuz_schema_compiled: 0.3,
				valibot: 3,
				zod: 3.5,
				zod_compiled: 0.22
			}),
			to_row('union', 'second', 'union', true, 60, {
				fuz_schema_compiled: 0.7,
				valibot: 3.6,
				zod: 3.3,
				zod_compiled: 0.7
			}),
			// a recursive shape, which this library compiles and `z.compile` hands back
			to_row('lazy_tree', 'valid', 'lazy', true, 940, {
				fuz_schema_compiled: 0.6,
				valibot: 3,
				zod: 5.2,
				zod_compiled: UNCOMPILED
			}),
			to_row('memo_union', 'valid', 'union', true, 85, {
				fuz_schema_compiled: 0.75,
				valibot: { none: 'no_equivalent', why: 'it has no union that keeps what it probed' },
				zod: { none: 'no_equivalent', why: 'it has no union that keeps what it probed' },
				zod_compiled: { none: 'no_equivalent', why: 'it has no union that keeps what it probed' }
			}),
			to_row('number', 'nan', 'issue at the root', false, 36, {
				fuz_schema_compiled: 1.04,
				valibot: 2.3,
				zod: { none: 'differs', why: 'it takes NaN as a number' },
				zod_compiled: { none: 'differs', why: 'it takes NaN as a number' }
			}),
			to_row('form', 'all_bad', 'many issues', false, 210, {
				fuz_schema_compiled: 1.02,
				valibot: 3.5,
				zod: 10,
				zod_compiled: 10.5
			})
		]
	};
};

const create_harvest = (): BenchmarkData['harvest'] => {
	type HarvestSet = BenchmarkData['harvest']['sets'][number];
	const to_cell = (ns: number, bytes: number): HarvestSet['rows'][number]['sides'][string] => ({
		time: { ns: round(ns), batch_ns: round(ns * 0.96), spread: SPREAD },
		bytes: { bytes: Math.round(bytes) }
	});
	return {
		passes: 5,
		duration_ms: 1000,
		warm_ms: 200,
		sets: [
			{
				name: 'status_report',
				title: "an invented consumer's status report, in zod and in this library",
				reference: 'zod',
				root: 'StatusReport',
				sides: [
					{ id: 'zod', label: 'zod' },
					{ id: 'zod_jitless', label: 'zod jitless' },
					{ id: 'zod_compiled', label: 'zod compiled' },
					{ id: 'fuz_schema', label: 'fuz_schema' }
				],
				bundles: {
					zod: { minified: 99_000, gzip: 27_000 },
					zod_compiled: { minified: 129_000, gzip: 34_000 },
					fuz_schema: { minified: 16_000, gzip: 4000 }
				},
				rows: [
					{
						name: 'a report',
						valid: true,
						sides: {
							zod: to_cell(130_000, 310_000),
							zod_jitless: to_cell(480_000, 780_000),
							zod_compiled: to_cell(48_000, 50_000),
							fuz_schema: to_cell(86_000, 88)
						}
					},
					{
						name: 'an error',
						valid: true,
						sides: {
							zod: to_cell(2400, 7000),
							zod_jitless: to_cell(7000, 15_500),
							zod_compiled: { time: UNCOMPILED, bytes: UNCOMPILED },
							fuz_schema: to_cell(1300, 88)
						}
					},
					{
						name: 'a report, last presence unknown',
						valid: false,
						sides: {
							zod: to_cell(140_000, 316_000),
							zod_jitless: to_cell(477_000, 788_000),
							zod_compiled: to_cell(240_000, 331_000),
							fuz_schema: to_cell(82_000, 240)
						}
					}
				],
				asides: [
					{ name: 'the URL checks of a report', ns: 470, batch_ns: 440, spread: SPREAD, bytes: 168 }
				]
			},
			{
				name: 'analysis',
				title: "an invented consumer's analysis output, in valibot and in this library",
				reference: 'valibot',
				root: 'ModuleAnalysis',
				sides: [
					{ id: 'valibot', label: 'valibot' },
					{ id: 'fuz_schema', label: 'fuz_schema' }
				],
				bundles: {
					valibot: { minified: 9000, gzip: 3100 },
					fuz_schema: { minified: 6800, gzip: 2400 }
				},
				rows: [
					{
						name: 'a module',
						valid: true,
						sides: { valibot: to_cell(21_000, 9000), fuz_schema: to_cell(8000, 1200) }
					},
					{
						name: 'a module with a wrong kind',
						valid: false,
						sides: { valibot: to_cell(24_000, 11_000), fuz_schema: to_cell(8500, 1500) }
					}
				],
				asides: []
			}
		]
	};
};

/** How many processes the fixture's allocation figures are taken to be read in. */
const ALLOCATION_PROCESSES = 3;

/**
 * Heap bytes read alike in every process, or over a range: a share of the
 * figure below it and another above it, as a row the engine settles at one of
 * a few levels reads.
 */
const to_allocated = (
	bytes: number,
	below = 0,
	above = 0
): { bytes: number; min_bytes: number; max_bytes: number } => ({
	bytes,
	min_bytes: Math.round(bytes * (1 - below)),
	max_bytes: Math.round(bytes * (1 + above))
});

/** The spread of the time to build a schema, half of what its processes range over. */
const CREATION_SPREAD = 0.04;

const create_allocations = (): BenchmarkData['allocations'] => ({
	processes: ALLOCATION_PROCESSES,
	rows: SCENARIOS.map((scenario) => ({
		scenario: scenario.name,
		libs: to_libs((lib) => {
			if (!has_parse(lib)) return { none: 'no_equivalent' as const, why: NO_PARSE };
			// This library compiled is taken to allocate a parse of an invalid input what the
			// interpreter does, as that parse is the interpreter's, and less than it on a
			// valid one. Building its schema allocates more, the compile.
			const parsed_as = lib === 'fuz_schema_compiled' ? 'fuz_schema' : lib;
			const valid_bytes =
				// a check builds nothing, this library returns its input, and compiled Zod and
				// Valita are each taken to allocate less than it does on one scenario
				parsed_as === 'typebox'
					? 0
					: lib === 'fuz_schema_compiled'
						? Math.floor(scenario.ns / 25)
						: (parsed_as === 'zod_compiled' && scenario.name === 'object_flat') ||
							  (parsed_as === 'valita' && scenario.name === 'string')
							? Math.round(scenario.ns / 20)
							: Math.round(
									(scenario.ns / 10) * (parsed_as === 'fuz_schema' ? 1 : VALID[parsed_as] * 3)
								);
			const invalid_bytes =
				parsed_as === 'typebox' ? 0 : Math.round(scenario.ns * INVALID[parsed_as]);
			const create_ns = round(scenario.bytes * HELD[lib] * 0.15);
			return {
				valid: to_allocated(valid_bytes),
				// Zod's invalid parse is taken to settle at one of a few levels, a process at each,
				// and Valibot's `app` at a couple of kilobytes more in one process
				invalid:
					parsed_as === 'zod'
						? to_allocated(invalid_bytes, 0.005, 0.03)
						: parsed_as === 'valibot' && scenario.name === 'app'
							? to_allocated(invalid_bytes, 0, 2000 / invalid_bytes)
							: to_allocated(invalid_bytes),
				// a library built ahead of time builds no schema as the program runs
				create:
					lib === 'arktype_aot'
						? { none: 'no_equivalent' as const, why: NO_CREATION }
						: {
								...to_allocated(Math.round(scenario.bytes * HELD[lib])),
								ns: create_ns,
								min_ns: round(create_ns * (1 - CREATION_SPREAD)),
								max_ns: round(create_ns * (1 + CREATION_SPREAD)),
								spread: CREATION_SPREAD
							}
			};
		})
	}))
});

const create_bundle = (): BenchmarkData['bundle'] => {
	const to_sizes = (bytes: number, lib: LibName): BenchmarkData['bundle']['all'][string] => {
		// the library's code is paid once, so a larger scenario narrows the ratio
		const gzip = Math.round(bytes + 400 * (SIZE[lib] - 1));
		return { minified: Math.round(gzip * 2.6), gzip, brotli: Math.round(gzip * 0.9) };
	};
	const to_guard_sizes = (
		bytes: number,
		lib: LibName
	): NonNullable<BenchmarkData['bundle']['guards']>['all'][string] => {
		if (!has_guard(lib)) return { none: 'no_equivalent', why: NO_GUARD };
		const sizes = to_sizes(bytes, lib);
		const gzip = Math.round(sizes.gzip * 0.97);
		return { minified: Math.round(gzip * 2.6), gzip, brotli: Math.round(gzip * 0.9) };
	};
	// every scenario up to a row's in one bundle, each row's bytes made into a lib's by `to_cell`
	const to_growth_rows = <T>(to_cell: (bytes: number, lib: LibName) => T) =>
		SCENARIOS.map((scenario, i) => {
			const held = SCENARIOS.slice(0, i + 1);
			const bytes = held.reduce((sum, s) => sum + s.bytes, 0) / held.length;
			return {
				added: scenario.name,
				scenarios: i + 1,
				roots: held.reduce((count, s) => count + (s.name === 'app' ? 10 : 1), 0),
				libs: to_libs((lib) =>
					to_cell(
						Math.round(
							bytes * (1 + i * (lib === 'arktype_aot' ? 0.8 : lib.endsWith('_aot') ? 0.5 : 0.2))
						),
						lib
					)
				)
			};
		});
	return {
		rows: SCENARIOS.map((scenario) => ({
			scenario: scenario.name,
			libs: to_libs((lib) => to_sizes(scenario.bytes, lib))
		})),
		// ArkType AOT's validators are written for each schema, so its bundle of
		// every scenario grows past this library compiled, which carries its compiler once
		all: to_libs((lib) => to_sizes(lib === 'arktype_aot' ? 9000 : 3000, lib)),
		// every scenario up to one in a bundle: the library's code once, and each scenario's
		// bytes over it, so a library that writes code for each schema grows the fastest,
		// and ArkType AOT, whose validators carry more, faster than the written guards
		growth: { rows: to_growth_rows(to_sizes) },
		// a guard reaches about the code a parse does, a guard written ahead of time no
		// library, and a library with no guard of its own has none
		guards: {
			rows: SCENARIOS.map((scenario) => ({
				scenario: scenario.name,
				libs: to_libs((lib) => to_guard_sizes(scenario.bytes, lib))
			})),
			all: to_libs((lib) => to_guard_sizes(lib === 'arktype_aot' ? 9000 : 3000, lib)),
			growth: { rows: to_growth_rows(to_guard_sizes) }
		},
		library: {
			measure: 'gzip',
			parse: 170,
			library: 4100,
			exports: [
				{ name: 'object', alone: 530, last_in: 90 },
				{ name: 'pipe', alone: 210, last_in: 130 },
				{ name: 'union', alone: 420, last_in: 80 }
			],
			modules: [
				{ name: 'meta.ts', added: 50 },
				{ name: 'json_schema.ts', added: 4100 }
			]
		}
	};
};

const create_types = (): BenchmarkData['types'] => {
	const to_cost = (instantiations: number): BenchmarkData['types']['empty'] => ({
		instantiations: Math.round(instantiations),
		types: Math.round(instantiations / 3) + 85,
		memory_kb: 120_000 + Math.round(instantiations / 2),
		check_s: round(instantiations / 100_000)
	});
	return {
		runs: 3,
		empty: to_cost(0),
		modules: to_libs((lib) => to_cost(14_000 * TYPES[lib])),
		reads: ['t.string.length', 't.object_flat.name'],
		// TypeBox has fewer for a module that only builds its schemas, and more once their
		// types are inferred, read or not
		with_reads: to_libs((lib) => ({
			...to_cost(12_000 * (lib === 'typebox' ? 1.3 : TYPES[lib])),
			reads_add: Math.round(700 / TYPES[lib])
		}))
	};
};

const create_coldstart = (): BenchmarkData['coldstart'] => ({
	samples: 15,
	discard: 2,
	bare: { ms: 16.5, band_ms: 2.3, rss_kb: 47_900 },
	rows: SCENARIOS.filter(
		(scenario) => scenario.name === 'object_flat' || scenario.name === 'app'
	).flatMap((scenario) =>
		(['bundled', 'unbundled'] as const).map((form) => ({
			scenario: scenario.name,
			form,
			libs: to_libs((lib) => {
				// a library a build step makes has no entry that imports its package
				if (form === 'unbundled' && (lib === 'arktype_aot' || lib === 'fuz_schema_aot')) {
					return {
						none: 'no_equivalent' as const,
						why: 'its build step inlines the package, so it has no entry that imports one'
					};
				}
				// loading the code is most of a cold start, so it follows the bytes
				const load = round((form === 'bundled' ? 0.4 : 1.5) * (1 + (SIZE[lib] - 1) / 4));
				const first = round(load + (scenario.ns * COLD_VALID[lib]) / 1000);
				const to_stage = (work_ms: number) => ({ work_ms: round(work_ms), band_ms: 0.05 });
				return {
					stages: {
						import: to_stage(load),
						create: to_stage(load + 0.07),
						first_parse: to_stage(first + 0.07),
						parse_10: to_stage(first + 0.12),
						parse_100: to_stage(first + 0.25)
					},
					later_ms: round(0.17 * COLD_VALID[lib]),
					later_band_ms: round(0.017 * COLD_VALID[lib], 3),
					// under the bare band for the lightest, which a page must not draw as an addition
					added_ms: round(first + 0.07),
					added_rss_kb: Math.round(1300 * SIZE[lib] ** 0.5),
					rss_band_kb: 120
				};
			})
		}))
	)
});

const create_heap = (): BenchmarkData['heap'] => ({
	counts: { few: 50, many: 250 },
	rows: SCENARIOS.filter(
		(scenario) => scenario.name === 'object_flat' || scenario.name === 'type_json'
	).map((scenario) => ({
		scenario: scenario.name,
		libs: to_libs((lib) => {
			const heap_bytes = Math.round(30 * scenario.bytes * HELD[lib]);
			const code_bytes = Math.round(heap_bytes / 3);
			return {
				heap_bytes,
				code_bytes,
				external_bytes: 0,
				total_bytes: heap_bytes + code_bytes,
				further_schema_bytes: Math.round(scenario.bytes * HELD[lib] * 0.9),
				// a library that interprets holds next to none for a further schema
				further_schema_code_bytes:
					RESULTS_LIB_INFO[lib].tier === 'interpreted'
						? 24
						: Math.round(scenario.bytes * HELD[lib] * 0.3)
			};
		})
	}))
});

const create_wasm = (): BenchmarkData['wasm'] => {
	const to_rows = (
		js_ns: number,
		wasm_factor: number
	): BenchmarkData['wasm']['payloads'][number]['rows'] => [
		{
			holding: null,
			side: 'reference',
			label: 'JSON.parse(text)',
			ns: js_ns * 0.8,
			min_ns: js_ns * 0.78,
			vs_js: null
		},
		{
			holding: 'string',
			side: 'js',
			label: 'JSON.parse, is',
			ns: js_ns,
			min_ns: js_ns * 0.98,
			vs_js: null
		},
		{
			holding: 'string',
			side: 'wasm',
			label: 'wasm matches_json(text)',
			ns: js_ns * wasm_factor,
			min_ns: js_ns * wasm_factor * 0.98,
			vs_js: wasm_factor
		},
		{
			holding: 'bytes',
			side: 'js',
			label: 'TextDecoder, JSON.parse, is',
			ns: js_ns * 1.2,
			min_ns: js_ns * 1.18,
			vs_js: null
		},
		{
			holding: 'bytes',
			side: 'wasm',
			label: 'wasm matches_json_bytes(bytes)',
			ns: js_ns * 1.2 * wasm_factor * 0.9,
			min_ns: js_ns * 1.2 * wasm_factor * 0.88,
			vs_js: round(wasm_factor * 0.9)
		}
	];
	return {
		rounds: 15,
		round_ms: 20,
		wasm_bytes: 250_000,
		wasm_gzip_bytes: 99_000,
		payloads: [
			{
				size: '1 item',
				outcome: 'valid',
				items: 1,
				bytes: 134,
				code_units: 134,
				rows: to_rows(850, 0.6)
			},
			{
				size: '4 MB',
				outcome: 'valid',
				items: 28_000,
				bytes: 4_000_100,
				code_units: 4_000_100,
				rows: to_rows(24_000_000, 0.57)
			},
			{
				size: '4 MB',
				outcome: 'first_bad',
				items: 28_000,
				bytes: 4_000_090,
				code_units: 4_000_090,
				rows: to_rows(14_000_000, 0.03)
			}
		]
	};
};

const MACHINE_STATE: BenchmarkResults['meta']['machine_start'] = {
	node: 'v24.14.1',
	load: [0.1, 0.2, 0.3],
	cpu_mhz: [4000, 4100, 4200, 4300],
	governor: 'performance',
	scaling_driver: 'fixture-pstate',
	energy_performance_preference: 'performance',
	boost: true
};

/**
 * Builds the fixture: a complete results file whose every number is invented,
 * of the kind `fixture`, so it is never publishable.
 */
export const create_fixture_results = (): BenchmarkResults => ({
	meta: {
		generated_at: '2026-01-01T00:00:00.000Z',
		kind: 'fixture',
		only: null,
		machine: { name: 'fixture', cpu: 'Fixture CPU (invented numbers)' },
		machine_start: MACHINE_STATE,
		machine_end: { ...MACHINE_STATE, load: [1, 0.8, 0.5] },
		node: 'v24.14.1',
		v8: '13.6.0-fixture',
		commit: '0'.repeat(40),
		dirty: false,
		commit_end: '0'.repeat(40),
		dirty_end: false,
		duration_ms: 1_800_000,
		libs: LIB_NAMES.map((id, i) => ({
			id,
			...RESULTS_LIB_INFO[id],
			off_scale: RESULTS_LIB_INFO[id].off_scale ?? [],
			version: `0.0.${i}`
		})),
		tools: { rolldown: '0.0.0', typescript: '0.0.0', '@ark/aot': '0.0.0' }
	},
	bundle: to_section('bundle', create_bundle()),
	types: to_section('types', create_types()),
	allocations: to_section('allocations', create_allocations()),
	heap: to_section('heap', create_heap()),
	coldstart: to_section('coldstart', create_coldstart()),
	run: to_section('run', create_run()),
	survey: to_section('survey', create_survey()),
	harvest: to_section('harvest', create_harvest()),
	wasm: to_section('wasm', create_wasm())
});

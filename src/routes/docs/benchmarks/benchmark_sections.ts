/**
 * The sections of the benchmarks page, read from a results file: each a list
 * of `MatrixGroup`s, built here so the page and the landing summary draw the
 * same rows and no component reduces a number of its own.
 *
 * A section the file didn't measure gives no groups, and a cell that is not a
 * number becomes an entry that says what it is in its place.
 *
 * The results schema is taken as types only: the file is validated where it
 * is read, in the server loads.
 *
 * @module
 */

import type {
	BenchmarkData,
	BenchmarkId,
	BenchmarkLib,
	BenchmarkMissing,
	BenchmarkResults
} from '../../../benchmarks/results_schema.ts';
import { format_bytes, format_ms, format_ns } from './benchmark_format.ts';
import {
	NO_EQUIVALENT_TEXT,
	find_column_mode_of,
	to_geomean_row,
	to_matrix_row,
	to_value_entry,
	type MatrixColumn,
	type MatrixEntry,
	type MatrixGroup,
	type MatrixRow
} from './benchmark_matrix.ts';
import { to_geomean, to_spread_band, type ValueBand } from './benchmark_ratio.ts';

/**
 * The titles of the benchmarks page's sections, which its in-page anchors and
 * the landing page's links slugify, so a rename can't orphan a link.
 */
export const BENCHMARK_SECTION_TITLES = {
	size: 'Bundle size',
	time: 'Parse time',
	coldstart: 'Cold start',
	memory: 'Memory',
	types: 'Type-checking cost',
	survey: 'Survey',
	harvest: 'Harvested sets',
	method: 'How it was measured'
} as const;
export type BenchmarkSectionId = keyof typeof BENCHMARK_SECTION_TITLES;

/**
 * One color per library, by its place in the roster, so a library's bars are
 * the same color in every chart. The ratio beside a bar carries the verdict,
 * colored by the ratio scale. There is one more than the roster of a full run
 * has, for a side of a harvested set that is no library of the roster: past
 * the ten hues, a lighter shade of three of them.
 */
export const LIB_COLORS: ReadonlyArray<string> = [
	'var(--palette_d_40)',
	'var(--palette_g_40)',
	'var(--palette_h_40)',
	'var(--palette_i_40)',
	'var(--palette_a_40)',
	'var(--palette_e_40)',
	'var(--palette_j_40)',
	'var(--palette_f_40)',
	'var(--palette_b_40)',
	'var(--palette_c_40)',
	'var(--palette_g_70)',
	'var(--palette_a_70)',
	'var(--palette_d_70)'
];

/** The color of the library at `index` in the roster, cycling past the last. */
const to_lib_color = (index: number): string => LIB_COLORS[index % LIB_COLORS.length]!;

/** The roster as columns, in its order. */
export const to_lib_columns = (libs: ReadonlyArray<BenchmarkLib>): Array<MatrixColumn> =>
	libs.map((lib, i) => ({
		id: lib.id,
		label: lib.label,
		by_maintainer: lib.by_maintainer,
		color: to_lib_color(i),
		note: lib.note,
		notes: lib.notes,
		off_scale: lib.off_scale,
		tier: lib.tier
	}));

/** The data of a section, or null when the file didn't measure it. */
export const to_section_data = <TId extends BenchmarkId>(
	results: BenchmarkResults,
	id: TId
): BenchmarkData[TId] | null => {
	const section = results[id];
	return section.status === 'measured' ? (section.data as BenchmarkData[TId]) : null;
};

const is_missing = (cell: object): cell is BenchmarkMissing => 'none' in cell;

/** What a cell with no number reads, by why it has none. */
const MISSING_TEXT: Readonly<Record<BenchmarkMissing['none'], string>> = {
	uncompiled: 'not compiled',
	no_equivalent: NO_EQUIVALENT_TEXT,
	differs: 'other verdict'
};

const to_missing_entry = (cell: BenchmarkMissing): MatrixEntry => ({
	kind: 'none',
	text: MISSING_TEXT[cell.none],
	why: cell.why
});

/** All a further schema holds: its heap and external memory, and its bytecode and machine code. */
export const to_further_schema_total = (figures: {
	further_schema_bytes: number;
	further_schema_code_bytes: number;
}): number => figures.further_schema_bytes + figures.further_schema_code_bytes;

/** What a group of figures read from distinct definitions says of them, see `src/benchmarks/distinct.ts`. */
export const DISTINCT_NOTE =
	"each schema the scenario's with one more optional key, so no two are the same definition";

const to_entries = <T>(
	libs: Readonly<Record<string, T>>,
	to_entry: (cell: T, lib: string) => MatrixEntry
): Record<string, MatrixEntry> =>
	Object.fromEntries(Object.entries(libs).map(([lib, cell]) => [lib, to_entry(cell, lib)]));

/**
 * What heap bytes a parse allocates are read with at the least, as a share of
 * the figure either side. `benchmark:allocations` reads a figure in several
 * fresh processes, and its band is what they ranged over, widened to this
 * where it is narrower: processes that agree can still all have settled at
 * one of the few levels a row reads at, see the benchmarks' documentation
 * under "Reading the numbers". `benchmark:harvest` reads its bytes in one
 * process, and has this alone.
 */
export const ALLOCATION_TOLERANCE = 0.01;

/**
 * The band of heap bytes read in several processes: the least to the most of
 * them, and at least `ALLOCATION_TOLERANCE` either side of the median.
 */
export const to_allocation_band = (figures: {
	bytes: number;
	min_bytes: number;
	max_bytes: number;
}): ValueBand => {
	const floor = to_spread_band(figures.bytes, ALLOCATION_TOLERANCE);
	return {
		low: Math.min(figures.min_bytes, floor.low),
		high: Math.max(figures.max_bytes, floor.high)
	};
};

/**
 * What a retained-heap total repeats to, in bytes either side of it: about a
 * kilobyte, by the same passage of the documentation.
 */
export const HEAP_TOTAL_TOLERANCE_BYTES = 1000;

/**
 * What a retained-heap figure per further schema repeats to, in bytes either
 * side of it: the documentation has it within a byte, and this allows two.
 */
export const HEAP_FURTHER_TOLERANCE_BYTES = 2;

// a figure with a stated tolerance in its own unit either side, never under zero
const to_tolerance_band = (value: number, tolerance: number): ValueBand => ({
	low: Math.max(0, value - tolerance),
	high: value + tolerance
});

/** The measures a bundle is reported in, the one the page leads with first. */
export const SIZE_MEASURES = ['gzip', 'brotli', 'minified'] as const;
export type SizeMeasure = (typeof SIZE_MEASURES)[number];

/**
 * Bundle size: every scenario in one bundle, then each scenario's own, in one
 * measure. Bytes are exact, so no row has a spread.
 *
 * @returns the group, or null when the file measured no bundle
 */
export const to_size_group = (
	results: BenchmarkResults,
	measure: SizeMeasure
): MatrixGroup | null => {
	const data = to_section_data(results, 'bundle');
	if (!data) return null;
	const to_row = (key: string, label: string, libs: (typeof data)['all']): MatrixRow =>
		to_matrix_row({
			key: `size:${measure}:${key}`,
			label,
			unit: 'bytes',
			direction: 'lower',
			entries: to_entries(libs, (sizes) => to_value_entry(sizes[measure]))
		});
	return {
		key: `size:${measure}`,
		label:
			measure === 'minified'
				? 'Minified'
				: `Minified and ${measure === 'gzip' ? 'gzipped' : 'brotli-compressed'}`,
		note: null,
		rows: [
			{ ...to_row('all', 'every scenario in one bundle', data.all), kind: 'summary' },
			...data.rows.map((row) => to_row(row.scenario, row.scenario, row.libs))
		]
	};
};

/**
 * Each library's guard alone, gzipped: what a page that only asks whether a
 * value matches ships, from the library's builders, a row a scenario after
 * the row of every scenario in one bundle. A library with no guard of its own
 * has a cell that says so.
 *
 * @returns the group, or null for a file that didn't measure bundles
 */
export const to_guard_size_group = (results: BenchmarkResults): MatrixGroup | null => {
	const guards = to_section_data(results, 'bundle')?.guards;
	if (!guards) return null;
	const to_row = (key: string, label: string, libs: (typeof guards)['all']): MatrixRow =>
		to_matrix_row({
			key: `size:guard:${key}`,
			label,
			unit: 'bytes',
			direction: 'lower',
			entries: to_entries(libs, (cell) =>
				is_missing(cell) ? to_missing_entry(cell) : to_value_entry(cell.gzip)
			)
		});
	return {
		key: 'size:guard',
		label: 'A guard alone, minified and gzipped',
		note: null,
		rows: [
			{ ...to_row('all', 'every scenario in one bundle', guards.all), kind: 'summary' },
			...guards.rows.map((row) => to_row(row.scenario, row.scenario, row.libs))
		]
	};
};

/** What a growth table is of: every library's parse, or every library's guard. */
export type GrowthOf = 'parse' | 'guard';

/** A growth table: its totals a step at a time, and what each step added. */
export interface GrowthGroups {
	totals: MatrixGroup;
	steps: MatrixGroup;
}

/**
 * How a bundle grows, gzipped: every scenario up to a row's in one bundle,
 * in the order of the scenarios, then what each row added to the one before,
 * its first row the scenario alone, of each library's parse or of its guard.
 * A row is labeled with the scenario it adds and the roots the bundle then
 * holds. A step's scenario is of a kind of its own, so what it adds is of
 * that kind in that place. A library with no guard of its own has a cell of
 * the guards that says so.
 *
 * @returns the totals and the steps, or null for a file that didn't measure bundles
 */
export const to_growth_groups = (results: BenchmarkResults, of: GrowthOf): GrowthGroups | null => {
	const data = to_section_data(results, 'bundle');
	const growth = of === 'parse' ? data?.growth : data?.guards.growth;
	if (!growth) return null;
	const whose = of === 'parse' ? 'scenario' : "scenario's guards";
	const to_label = (row: (typeof growth)['rows'][number]): string =>
		`${row.scenarios === 1 ? '' : '+ '}${row.added}, ${row.roots} ${row.roots === 1 ? 'root' : 'roots'}`;
	const to_group = (step: boolean): MatrixGroup => {
		const key = `size:${of === 'parse' ? '' : 'guard_'}${step ? 'growth_step' : 'growth'}`;
		return {
			key,
			label: step
				? `What each ${whose} added, minified and gzipped`
				: `Every ${whose} up to the row, in one bundle, minified and gzipped`,
			note: null,
			rows: growth.rows.map((row, i) =>
				to_matrix_row({
					key: `${key}:${row.added}`,
					label: to_label(row),
					unit: 'bytes',
					direction: 'lower',
					entries: to_entries(row.libs, (cell, lib) => {
						if (is_missing(cell)) return to_missing_entry(cell);
						const before = step && i > 0 ? growth.rows[i - 1]!.libs[lib] : undefined;
						return to_value_entry(cell.gzip - (before && !is_missing(before) ? before.gzip : 0));
					})
				})
			)
		};
	};
	return { totals: to_group(false), steps: to_group(true) };
};

/**
 * The libraries a file has no parse of: every cell of a parse it has says it
 * has no equivalent, as a guard written ahead of time has none. A table of
 * what a parse costs leaves them out, as a guard beside a parse would read as
 * the same work. None for a file with no parse times.
 */
export const to_guard_only_libs = (results: BenchmarkResults): Array<string> => {
	const parses = to_section_data(results, 'run')?.rows.filter((row) => row.input !== 'guard') ?? [];
	if (!parses.length) return [];
	return results.meta.libs
		.map((lib) => lib.id)
		.filter((id) =>
			parses.every((row) => {
				const cell = row.libs[id];
				return cell !== undefined && 'none' in cell && cell.none === 'no_equivalent';
			})
		);
};

/**
 * The four questions a scenario is timed on, with how the page names each, in
 * the order the pages draw them: the two parses that find everything, then
 * the two that answer only whether the input matches. `issues` reads the list
 * of issues of a parse that failed, and `invalid` only whether it failed,
 * which a library that works its issues out when they are read has built
 * none of by then.
 */
export const TIME_INPUTS = [
	{ id: 'valid', label: 'Parsing valid input' },
	{ id: 'issues', label: 'Rejecting invalid input, issues read' },
	{ id: 'invalid', label: 'Rejecting invalid input, issues unread' },
	{ id: 'guard', label: 'Answering only whether it matches' }
] as const;
export type TimeInput = (typeof TIME_INPUTS)[number]['id'];

/**
 * How many times what a function that does nothing takes a time may be and
 * still be at the call floor, which is the survey script's rule: at twice the
 * call or under, a time is mostly the call it was timed through.
 */
export const CALL_FLOOR_CALLS = 2;

/** The call floor of the parse-time rows: `CALL_FLOOR_CALLS` of the slowest empty call. */
export const to_run_call_floor = (data: BenchmarkData['run']): number =>
	CALL_FLOOR_CALLS * data.call.max_ns;

/**
 * Parse time: a group for each of `TIME_INPUTS`, led by the geometric mean
 * over the scenarios every library has a figure of, then a row a scenario.
 * A row carries the call floor, read as the survey reads its own, and each
 * time its fastest and slowest pass, which a mean's band is made of.
 *
 * A row a compiled mode has no figure of, as its compiler handed the root
 * back uncompiled, is in the mean all the same, with the time of the library
 * the mode is of standing in for it there: that library's parser is what a
 * consumer of the mode runs on such a root. `to_time_stand_ins` names each such
 * row, which a page says once, and the row itself keeps its cell without a
 * figure. Without the stand-in one column would take a row out of every
 * library's mean.
 *
 * @returns the groups, none when the file timed no scenario
 */
export const to_time_groups = (results: BenchmarkResults): Array<MatrixGroup> => {
	const data = to_section_data(results, 'run');
	if (!data) return [];
	const columns = results.meta.libs.map((lib) => lib.id);
	const call_floor = to_run_call_floor(data);
	return TIME_INPUTS.flatMap(({ id, label }) => {
		const rows = data.rows
			.filter((row) => row.input === id)
			.map((row) =>
				to_matrix_row({
					key: `time:${id}:${row.scenario}`,
					label: row.scenario,
					unit: 'ns',
					direction: 'lower',
					call_floor,
					entries: to_entries(row.libs, (cell) =>
						is_missing(cell)
							? to_missing_entry(cell)
							: to_value_entry(cell.ns, {
									spread: cell.spread,
									band: { low: cell.min_ns, high: cell.max_ns },
									details: [
										`passes from ${format_ns(cell.min_ns)} to ${format_ns(cell.max_ns)}`,
										`median batch ${format_ns(cell.batch_ns)}`
									]
								})
					)
				})
			);
		// the rows the mean is of: each, with a stand-in for a cell that is uncompiled
		const of_input = data.rows.filter((row) => row.input === id);
		const mean_rows = rows.map((row, i) => {
			const entries = { ...row.entries };
			for (const column of Object.keys(of_input[i]!.libs)) {
				const stand_in = to_stand_in(results, of_input[i]!.libs, column);
				if (stand_in !== null) entries[column] = row.entries[stand_in]!;
			}
			return { ...row, entries };
		});
		const mean = to_geomean_row(mean_rows, columns, `time:${id}`, 'every scenario');
		if (!mean) return [];
		return [{ key: `time:${id}`, label, note: null, rows: [mean, ...rows] }];
	});
};

/**
 * The library whose time stands in for a column's in a mean of a row of parse
 * times: the one the column is a mode of, where the column's compiler handed
 * the row's root back uncompiled and that library has a time of the row.
 *
 * @returns its id, or null where the column's own cell is what a mean reads
 */
const to_stand_in = (
	results: BenchmarkResults,
	libs: BenchmarkData['run']['rows'][number]['libs'],
	column: string
): string | null => {
	const cell = libs[column];
	if (!cell || !is_missing(cell) || cell.none !== 'uncompiled') return null;
	// the library a mode with no figure of an uncompiled root runs there: the one it is a mode of
	const stand_in = find_column_mode_of({ id: column }, results.meta.libs)?.id ?? null;
	const other = stand_in === null ? undefined : libs[stand_in];
	return other && !is_missing(other) ? stand_in : null;
};

/** A scenario one library's time stands in for another's on, in the means of `to_time_groups`. */
export interface TimeStandIn {
	/** The id of the library whose mean counts another's time. */
	column: string;
	/** What a page says of it, a sentence, with names of code between backticks. */
	text: string;
}

/**
 * The stand-ins of the means of `to_time_groups`, each scenario once for a
 * library whichever inputs it stands in on, in the order of the file's rows.
 * A page that draws several of the means says these once, and not under each.
 */
export const to_time_stand_ins = (results: BenchmarkResults): Array<TimeStandIn> => {
	const data = to_section_data(results, 'run');
	if (!data) return [];
	const label_of = (lib: string): string =>
		results.meta.libs.find((l) => l.id === lib)?.label ?? lib;
	const stand_ins: Array<TimeStandIn> = [];
	for (const row of data.rows) {
		for (const column of Object.keys(row.libs)) {
			const stand_in = to_stand_in(results, row.libs, column);
			if (stand_in === null) continue;
			const text = `A mean of times counts \`${row.scenario}\` for ${label_of(column)} at ${label_of(stand_in)}'s time, since ${label_of(stand_in)}'s parser is what runs when a root comes back uncompiled.`;
			if (!stand_ins.some((s) => s.text === text)) stand_ins.push({ column, text });
		}
	}
	return stand_ins;
};

/** The stages of a cold start, with how the page names each. */
const COLDSTART_STAGE_LABELS = [
	['import', 'import'],
	['create', 'and build the schema'],
	['first_parse', 'and parse once'],
	['parse_10', 'to the tenth parse'],
	['parse_100', 'to the hundredth parse']
] as const;

/** The stage a cold start is summarized by: everything up to one parse. */
export const COLDSTART_SUMMARY_STAGE = 'first_parse';

/**
 * Cold start: a group for each scenario in each form of entry, led by the
 * work inside a fresh process up to its first parse, then every stage, the
 * parses after the first, and what the first parse added to the whole
 * process and to its peak memory over a bare one.
 *
 * A stage's spread is half of its samples' p10 to p90 band. An addition to the
 * whole process is read against the bare process's own band: inside it the
 * addition can't be told from zero and is not ranked, and past it that band is
 * its spread. The parses after the first and the peak memory each carry half
 * of their own samples' p10 to p90 band as a spread.
 *
 * @returns the groups, none when the file measured no cold start
 */
export const to_coldstart_groups = (results: BenchmarkResults): Array<MatrixGroup> => {
	const data = to_section_data(results, 'coldstart');
	if (!data) return [];
	const { bare } = data;
	return data.rows.map((row) => {
		// the libraries that have an entry of the form: one without is a cell that says so
		const libs = Object.values(row.libs).filter(
			(cell): cell is Exclude<typeof cell, BenchmarkMissing> => !is_missing(cell)
		);
		const key = `coldstart:${row.scenario}:${row.form}`;
		const to_row = (
			id: string,
			label: string,
			unit: MatrixRow['unit'],
			to_entry: (figures: (typeof libs)[number]) => MatrixEntry,
			options: Partial<MatrixRow> = {}
		): MatrixRow =>
			to_matrix_row({
				key: `${key}:${id}`,
				label,
				unit,
				direction: 'lower',
				entries: to_entries(row.libs, (cell) =>
					is_missing(cell) ? to_missing_entry(cell) : to_entry(cell)
				),
				...options
			});
		return {
			key,
			label: `${row.scenario}, ${row.form}`,
			note: null,
			rows: [
				...COLDSTART_STAGE_LABELS.map(([stage, label]) => ({
					...to_row(stage, label, 'ms', (figures) => {
						const { work_ms, band_ms } = figures.stages[stage];
						return to_value_entry(work_ms, {
							spread: work_ms > 0 ? band_ms / 2 / work_ms : null,
							details: [`p10 to p90 band ${format_ms(band_ms)}`]
						});
					}),
					kind: stage === COLDSTART_SUMMARY_STAGE ? ('summary' as const) : ('cell' as const)
				})),
				to_row('later', 'parses 2 to 100 alone', 'ms', (figures) =>
					to_value_entry(figures.later_ms, {
						spread: figures.later_ms > 0 ? figures.later_band_ms / 2 / figures.later_ms : null,
						details: [`p10 to p90 band ${format_ms(figures.later_band_ms)}`]
					})
				),
				to_row('process', 'the whole process, over a bare one', 'ms', (figures) =>
					figures.added_ms < bare.band_ms
						? to_value_entry(figures.added_ms, {
								text: `under ${format_ms(bare.band_ms)}`,
								unranked:
									"inside the bare process's own p10 to p90 band, so it can't be told from zero"
							})
						: to_value_entry(figures.added_ms, {
								spread: bare.band_ms / 2 / figures.added_ms,
								details: [
									`read against the bare process's p10 to p90 band, ${format_ms(bare.band_ms)}`
								]
							})
				),
				to_row('memory', 'peak memory, over a bare one', 'bytes', (figures) =>
					figures.added_rss_kb <= 0
						? to_value_entry(0, { text: '≈ bare', unranked: 'no more than a bare process' })
						: to_value_entry(figures.added_rss_kb * 1024, {
								spread: figures.rss_band_kb / 2 / figures.added_rss_kb,
								details: [`p10 to p90 band ${format_bytes(figures.rss_band_kb * 1024)}`]
							})
				)
			]
		};
	});
};

/**
 * Allocation: heap bytes a parse of valid input allocates, then one of
 * invalid input, then building a schema, a row a scenario. A figure is exact
 * for the code the engine is running, which is settled per process and not
 * always the same way, so each is the median of several processes and is
 * read with what they ranged over, by `to_allocation_band`. Building a
 * schema is of a definition of its own each build, and a library built ahead
 * of time has no figure of it.
 *
 * @returns the groups, none when the file measured no allocation
 */
export const to_allocation_groups = (results: BenchmarkResults): Array<MatrixGroup> => {
	const data = to_section_data(results, 'allocations');
	if (!data) return [];
	const to_entry = (figures: {
		bytes: number;
		min_bytes: number;
		max_bytes: number;
	}): MatrixEntry =>
		to_value_entry(figures.bytes, {
			band: to_allocation_band(figures),
			details:
				data.processes > 1
					? [
							`processes from ${format_bytes(figures.min_bytes)} to ${format_bytes(figures.max_bytes)}`
						]
					: []
		});
	const to_group = (
		id: 'valid_bytes' | 'invalid_bytes' | 'create_bytes',
		label: string,
		note: string | null = null
	): MatrixGroup => ({
		key: `allocation:${id}`,
		label,
		note,
		rows: data.rows.map((row) =>
			to_matrix_row({
				key: `allocation:${id}:${row.scenario}`,
				label: row.scenario,
				unit: 'bytes',
				direction: 'lower',
				entries: to_entries(row.libs, (figures) => {
					if (is_missing(figures)) return to_missing_entry(figures);
					if (id === 'valid_bytes') return to_entry(figures.valid);
					if (id === 'invalid_bytes') return to_entry(figures.invalid);
					return is_missing(figures.create)
						? to_missing_entry(figures.create)
						: to_entry(figures.create);
				})
			})
		)
	});
	return [
		to_group('valid_bytes', 'A parse of valid input'),
		to_group('invalid_bytes', 'A parse of invalid input'),
		to_group('create_bytes', 'Building a schema', DISTINCT_NOTE)
	];
};

/**
 * The time to build a scenario's schema, warm, from the allocation
 * benchmark's processes, a row a scenario. It is timed once in each process,
 * so it is the median of the processes and is compared as a time of passes
 * is, by the spreads, half of what each ranged over. A file of one process
 * has no measure of what a time ranges over, and its times are shown and not
 * compared.
 *
 * @returns the group, or null when the file measured no allocation
 */
export const to_creation_group = (results: BenchmarkResults): MatrixGroup | null => {
	const data = to_section_data(results, 'allocations');
	if (!data) return null;
	const compared = data.processes > 1;
	return {
		key: 'creation',
		label: 'Building a schema, warm',
		note: compared
			? `the median of ${data.processes} processes; ${DISTINCT_NOTE}`
			: `one timing in one process a library: shown, not compared; ${DISTINCT_NOTE}`,
		rows: data.rows.map((row) =>
			to_matrix_row({
				key: `creation:${row.scenario}`,
				label: row.scenario,
				unit: 'ns',
				direction: 'lower',
				compared,
				entries: to_entries(row.libs, (figures) =>
					is_missing(figures)
						? to_missing_entry(figures)
						: is_missing(figures.create)
							? to_missing_entry(figures.create)
							: to_value_entry(figures.create.ns, {
									spread: figures.create.spread,
									band: { low: figures.create.min_ns, high: figures.create.max_ns },
									details: compared
										? [
												`processes from ${format_ns(figures.create.min_ns)} to ${format_ns(figures.create.max_ns)}`
											]
										: []
								})
				)
			})
		)
	};
};

/**
 * Retained heap: what a library holds after one schema is built and has
 * parsed once, over a bare process, then what each further schema adds, a row
 * a scenario. A total is read with `HEAP_TOTAL_TOLERANCE_BYTES` either side
 * of it and a figure per further schema with `HEAP_FURTHER_TOLERANCE_BYTES`,
 * what each repeats to. A further schema is a definition of its own, and its
 * figure is all it holds: the heap and external memory, and the bytecode and
 * machine code of it, which a library that compiles a schema holds for each.
 * That part is a third group too, shown and not compared.
 *
 * @returns the groups, none when the file measured no retained heap
 */
export const to_heap_groups = (results: BenchmarkResults): Array<MatrixGroup> => {
	const data = to_section_data(results, 'heap');
	if (!data) return [];
	const to_row = (
		id: string,
		scenario: string,
		libs: (typeof data.rows)[number]['libs'],
		to_entry: (figures: (typeof libs)[string]) => MatrixEntry
	): MatrixRow =>
		to_matrix_row({
			key: `heap:${id}:${scenario}`,
			label: scenario,
			unit: 'bytes',
			direction: 'lower',
			entries: to_entries(libs, to_entry)
		});
	return [
		{
			key: 'heap:total',
			label: 'Held after one schema is built and has parsed once',
			note: null,
			rows: data.rows.map((row) =>
				to_row('total', row.scenario, row.libs, (figures) =>
					to_value_entry(figures.total_bytes, {
						band: to_tolerance_band(figures.total_bytes, HEAP_TOTAL_TOLERANCE_BYTES),
						details: [
							`heap ${format_bytes(figures.heap_bytes)}`,
							`machine code ${format_bytes(figures.code_bytes)}`,
							`external ${format_bytes(figures.external_bytes)}`
						]
					})
				)
			)
		},
		{
			key: 'heap:further',
			label: 'Each further schema',
			note: `its code among it, read between processes holding ${data.counts.few} schemas and ${data.counts.many}, ${DISTINCT_NOTE}`,
			rows: data.rows.map((row) =>
				to_row('further', row.scenario, row.libs, (figures) =>
					to_value_entry(to_further_schema_total(figures), {
						band: to_tolerance_band(to_further_schema_total(figures), HEAP_FURTHER_TOLERANCE_BYTES),
						details: [
							`heap and external ${format_bytes(figures.further_schema_bytes)}`,
							`bytecode and machine code ${format_bytes(figures.further_schema_code_bytes)}`
						]
					})
				)
			)
		},
		{
			key: 'heap:further_code',
			label: 'Of which, bytecode and machine code',
			note: 'a part of the figures above, which a library that makes or ships code per schema holds for each: shown, not compared',
			rows: data.rows.map((row) =>
				to_matrix_row({
					key: `heap:further_code:${row.scenario}`,
					label: row.scenario,
					unit: 'bytes',
					direction: 'lower',
					compared: false,
					entries: to_entries(row.libs, (figures) =>
						to_value_entry(figures.further_schema_code_bytes)
					)
				})
			)
		}
	];
};

/**
 * Type-checking cost: the instantiations of each library's scenario module
 * and of its schemas module with a consumer's reads, which are the same on
 * every run, then the check time of the first, which is not, so it is shown
 * and not compared.
 *
 * @returns the group, or null when the file measured no type-checking
 */
export const to_types_group = (results: BenchmarkResults): MatrixGroup | null => {
	const data = to_section_data(results, 'types');
	if (!data) return null;
	const to_details = (cost: (typeof data)['empty']): Array<string> => [
		`${cost.types.toLocaleString('en-US')} types`,
		`${format_bytes(cost.memory_kb * 1000)} of compiler memory`
	];
	return {
		key: 'types',
		label: 'What tsc reports of one file',
		note: null,
		rows: [
			to_matrix_row({
				key: 'types:module',
				label: 'instantiations, a module of every scenario',
				unit: 'count',
				direction: 'lower',
				entries: to_entries(data.modules, (cost) =>
					to_value_entry(cost.instantiations, { details: to_details(cost) })
				)
			}),
			to_matrix_row({
				key: 'types:reads',
				label: "instantiations, the schemas with a consumer's reads of what they infer",
				unit: 'count',
				direction: 'lower',
				entries: to_entries(data.with_reads, (cost) =>
					to_value_entry(cost.instantiations, {
						details: [
							`the reads add ${cost.reads_add.toLocaleString('en-US')}`,
							...to_details(cost)
						]
					})
				)
			}),
			to_matrix_row({
				key: 'types:check',
				label: 'check time, a module of every scenario',
				note: `the median of ${data.runs} ${data.runs === 1 ? 'run' : 'runs'}, which moves from run to run: shown, not compared`,
				unit: 'seconds',
				direction: 'lower',
				compared: false,
				entries: to_entries(data.modules, (cost) => to_value_entry(cost.check_s))
			})
		]
	};
};

/** How this library compares with one other over the survey rows of one kind. */
export interface SurveySummaryCell {
	/**
	 * The geometric mean of this library's time over the other's, without the
	 * rows at the call floor: under 1 this library is faster. Null with no row
	 * past the floor.
	 */
	ratio: number | null;
	/**
	 * What the mean ranges over: from the mean of the rows' ratios with this
	 * library at its least and the other at its most, to the mean with each the
	 * other way. Null with no row past the floor.
	 */
	band: ValueBand | null;
	/** Whether the band holds 1, so the mean says neither library is the faster. */
	level: boolean;
	/** The rows the other library is ahead on by more than the two spreads together. */
	ahead: number;
	/** The rows the two are compared on: the ones the other library has a figure of. */
	compared: number;
}

/** The survey rows of one kind of work, summarized against each other library. */
export interface SurveySummaryRow {
	/** What the rows' parses do, or `all` for every row. */
	does: string;
	/** How many rows there are of it, in this library. */
	rows: number;
	/** By library id. Null for a library with no figure of any of the rows. */
	others: Record<string, SurveySummaryCell | null>;
}

/** The kinds of work the survey has a row of, in the order the script summarizes them. */
const to_survey_kinds = (data: BenchmarkData['survey']): Array<string> =>
	data.kinds.filter((kind) => data.rows.some((row) => row.does === kind));

/** The name of the summary row over every survey row. */
export const SURVEY_ALL = 'all';

/**
 * The survey by what a row does, as the script summarizes it: for each other
 * library the geometric mean of this library's time over its own, and how
 * many of the rows it is ahead on. A row where either time is at the call
 * floor is mostly a ratio of two calls, so it is in no mean and is never
 * counted as ahead, and a row of one pass has no spread, so it is never
 * counted either. A mean is read with its band, and one whose band holds 1 is
 * level: it names neither library the faster.
 *
 * @returns a row for each kind of work that has a row, in the order the script summarizes them, then one over every row
 */
export const to_survey_summary = (data: BenchmarkData['survey']): Array<SurveySummaryRow> => {
	const kinds = to_survey_kinds(data);
	return [...kinds, SURVEY_ALL].map((does) => {
		const rows = data.rows.filter((row) => does === SURVEY_ALL || row.does === does);
		return {
			does,
			rows: rows.length,
			others: Object.fromEntries(
				data.others.map((other) => {
					const ratios: Array<number> = [];
					const lows: Array<number> = [];
					const highs: Array<number> = [];
					let ahead = 0;
					let compared = 0;
					for (const row of rows) {
						const subject = row.libs[data.subject];
						const theirs = row.libs[other];
						if (!subject || !theirs || is_missing(subject) || is_missing(theirs)) continue;
						compared++;
						if (Math.min(subject.ns, theirs.ns) <= data.call_floor_ns) continue;
						ratios.push(subject.ns / theirs.ns);
						const ours = to_spread_band(subject.ns, subject.spread);
						const other_band = to_spread_band(theirs.ns, theirs.spread);
						lows.push(ours.low / other_band.high);
						// a spread of the whole number or more leaves no least reading to divide by
						highs.push(other_band.low > 0 ? ours.high / other_band.low : Infinity);
						if (
							subject.spread !== null &&
							theirs.spread !== null &&
							subject.ns - theirs.ns > subject.ns * subject.spread + theirs.ns * theirs.spread
						) {
							ahead++;
						}
					}
					const ratio = to_geomean(ratios);
					const band = ratio === null ? null : { low: to_geomean(lows)!, high: to_geomean(highs)! };
					return [
						other,
						compared
							? {
									ratio,
									band,
									level: band !== null && band.low <= 1 && 1 <= band.high,
									ahead,
									compared
								}
							: null
					];
				})
			)
		};
	});
};

/**
 * The survey row by row: a group for each kind of work, each row one input of
 * one shape, with the call floor every ratio is read against.
 *
 * @returns the groups, none when the file ran no survey
 */
export const to_survey_groups = (results: BenchmarkResults): Array<MatrixGroup> => {
	const data = to_section_data(results, 'survey');
	if (!data) return [];
	return to_survey_kinds(data).map((does) => ({
		key: `survey:${does}`,
		label: does,
		note: null,
		rows: data.rows
			.filter((row) => row.does === does)
			.map((row) =>
				to_matrix_row({
					key: `survey:${row.shape}/${row.input}`,
					label: `${row.shape}/${row.input}`,
					unit: 'ns',
					direction: 'lower',
					call_floor: data.call_floor_ns,
					entries: to_entries(row.libs, (cell) =>
						is_missing(cell)
							? to_missing_entry(cell)
							: to_value_entry(cell.ns, { spread: cell.spread })
					)
				})
			)
	}));
};

/**
 * The libraries of the survey as columns, each as the roster has it: the
 * subject first, wherever the roster has it, then the others in the roster's
 * order. The subject is the library the file names, and never one picked by
 * its place.
 */
export const to_survey_columns = (results: BenchmarkResults): Array<MatrixColumn> => {
	const data = to_section_data(results, 'survey');
	if (!data) return [];
	const columns = to_lib_columns(results.meta.libs);
	return [
		...columns.filter((column) => column.id === data.subject),
		...columns.filter((column) => column.id !== data.subject && data.others.includes(column.id))
	];
};

/** One harvested set as the page shows it. */
export interface HarvestSetView {
	name: string;
	title: string;
	/** The set's sides as columns. */
	columns: Array<MatrixColumn>;
	/** The bundle of a module that parses one document, then time, then allocation. */
	groups: Array<MatrixGroup>;
	/** Checks that are a rewrite's own code and no library's, each as a sentence's worth of figures. */
	asides: Array<{ name: string; time: string; bytes: string }>;
}

/**
 * The harvested sets: each with its sides as columns and three groups, the
 * bundle of a module that parses one document, parse time, and allocation,
 * each led by a row that summarizes it: the gzipped bundle, and a geometric
 * mean over the rows every side has a number of. A side that is a library of
 * the roster takes its label, its color, and its mark, and any other, a mode
 * of the consumer's library, that library's label before its own and a color
 * no library has.
 *
 * @returns the sets, none when the file ran no harvest
 */
export const to_harvest_sets = (results: BenchmarkResults): Array<HarvestSetView> => {
	const data = to_section_data(results, 'harvest');
	if (!data) return [];
	const lib_columns = to_lib_columns(results.meta.libs);
	return data.sets.map((set) => {
		const columns = set.sides.map((side): MatrixColumn => {
			const lib = lib_columns.find((column) => column.id === side.id);
			// a mode of a library, as `zod_jitless` is of `zod`, is named after it
			const of = find_column_mode_of(side, lib_columns);
			return {
				id: side.id,
				label:
					lib?.label ??
					(of ? `${of.label} ${side.id.slice(of.id.length + 1).replaceAll('_', ' ')}` : side.label),
				by_maintainer: lib?.by_maintainer ?? false,
				color: lib?.color ?? to_lib_color(lib_columns.length),
				note: lib?.note ?? null,
				notes: lib?.notes ?? [],
				off_scale: lib?.off_scale ?? [],
				tier: lib?.tier ?? null
			};
		});
		const key = `harvest:${set.name}`;
		const side_ids = columns.map((column) => column.id);
		const to_led_rows = (id: string, rows: Array<MatrixRow>): Array<MatrixRow> => {
			const mean = to_geomean_row(rows, side_ids, `${key}:${id}`, 'every row');
			return mean ? [mean, ...rows] : rows;
		};
		const to_bundle_row = (measure: 'gzip' | 'minified', label: string): MatrixRow =>
			to_matrix_row({
				key: `${key}:bundle:${measure}`,
				label,
				unit: 'bytes',
				direction: 'lower',
				entries: Object.fromEntries(
					set.sides.map((side): [string, MatrixEntry] => [
						side.id,
						Object.hasOwn(set.bundles, side.id)
							? to_value_entry(set.bundles[side.id]![measure])
							: { kind: 'none', text: 'no bundle of its own', why: null }
					])
				)
			});
		return {
			name: set.name,
			title: set.title,
			columns,
			groups: [
				{
					key: `${key}:bundle`,
					label: `A module that parses one ${set.root}`,
					note: null,
					rows: [
						{ ...to_bundle_row('gzip', 'minified and gzipped'), kind: 'summary' },
						to_bundle_row('minified', 'minified')
					]
				},
				{
					key: `${key}:time`,
					label: 'Parse time',
					note: null,
					rows: to_led_rows(
						'time',
						set.rows.map((row) =>
							to_matrix_row({
								key: `${key}:time:${row.name}`,
								label: row.name,
								note: row.valid ? null : "a document that doesn't match",
								unit: 'ns',
								direction: 'lower',
								entries: to_entries(row.sides, ({ time }) =>
									is_missing(time)
										? to_missing_entry(time)
										: to_value_entry(time.ns, {
												spread: time.spread,
												details: [`median batch ${format_ns(time.batch_ns)}`]
											})
								)
							})
						)
					)
				},
				{
					key: `${key}:bytes`,
					label: 'Heap bytes a parse allocates',
					note: null,
					rows: to_led_rows(
						'bytes',
						set.rows.map((row) =>
							to_matrix_row({
								key: `${key}:bytes:${row.name}`,
								label: row.name,
								note: row.valid ? null : "a document that doesn't match",
								unit: 'bytes',
								direction: 'lower',
								entries: to_entries(row.sides, ({ bytes }) =>
									is_missing(bytes)
										? to_missing_entry(bytes)
										: to_value_entry(bytes.bytes, {
												band: to_spread_band(bytes.bytes, ALLOCATION_TOLERANCE)
											})
								)
							})
						)
					)
				}
			],
			asides: set.asides.map((aside) => ({
				name: aside.name,
				time: format_ns(aside.ns),
				bytes: format_bytes(aside.bytes)
			}))
		};
	});
};

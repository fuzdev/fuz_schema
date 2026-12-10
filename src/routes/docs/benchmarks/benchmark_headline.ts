/**
 * The headline figures, each one row drawn as bars, read from a results file
 * by the functions the benchmarks page builds its tables with, so a chart
 * never shows a number the page doesn't. Each opens the section of the
 * benchmarks page it summarizes, and the landing page draws the ones marked
 * `landing`.
 *
 * They are chosen by rule and not by outcome: the whole of each section's
 * comparison, as a geometric mean over every row all the libraries have a
 * figure of, or the one bundle of every scenario. So a figure this library
 * trails on is drawn like one it leads.
 *
 * A library with no parse, which has a guard alone, is drawn in the chart of
 * a guard and in no other: its bundle, cold start, and memory are of a guard
 * where every other library's are of a parse, which a bar beside theirs would
 * read as the same work. The benchmarks page has its every figure, with what
 * each is of.
 *
 * @module
 */

import type { BenchmarkFigureKind, BenchmarkResults } from '../../../benchmarks/results_schema.ts';
import { to_geomean_row, type MatrixColumn, type MatrixRow } from './benchmark_matrix.ts';
import {
	COLDSTART_SUMMARY_STAGE,
	TIME_INPUTS,
	to_coldstart_groups,
	to_heap_groups,
	to_guard_only_libs,
	to_size_group,
	to_time_groups,
	type BenchmarkSectionId
} from './benchmark_sections.ts';

/** A headline figure drawn as bars, with what its heading says and the section it summarizes. */
export interface HeadlineChart {
	row: MatrixRow;
	title: string;
	/** Under the bars: the unit and what was measured, and what qualifies the figure. */
	note: string;
	/** The kinds of figure it is of, by which the roster's notes about it are found. */
	about: Array<BenchmarkFigureKind>;
	/** The section of the benchmarks page that has every row behind the figure. */
	section: BenchmarkSectionId;
	/** The ids of the libraries it draws, in the roster's order: every one, or every one with a parse. */
	columns: Array<string>;
	/**
	 * Whether the landing page draws it. Every chart opens its section of the
	 * benchmarks page.
	 */
	landing: boolean;
}

/** The form of entry the cold-start headline reads: the chunk a bundler makes. */
const HEADLINE_COLDSTART_FORM = 'bundled';

/**
 * The headline figures: the bundle of every scenario gzipped, parse time on
 * valid input, on invalid input with its issues read and unread, and as a
 * guard, the cold start of a bundled entry to its first parse, the memory
 * held after one schema, and what each further schema adds to it. Memory is
 * two figures, as the first is mostly a library's own code, paid once, and
 * the second is what an app of many schemas pays for each. Each timed one is
 * a geometric mean over the rows every library has a figure of, and its note
 * says how many of how many. A figure the file holds no number for is left
 * out.
 *
 * The landing page draws every one but the memory per further schema. About
 * a kilobyte of each of its figures is the method's, the same for every
 * library, its rows are two scenarios', and each schema in it has parsed
 * once, so it reads as an order of magnitude and not a headline: the
 * benchmarks page draws it at the top of its memory section, beside the rows
 * it is of.
 */
export const to_headline_charts = (results: BenchmarkResults): Array<HeadlineChart> => {
	const all = results.meta.libs.map((lib) => lib.id);
	const guard_only = to_guard_only_libs(results);
	// every chart draws these, and a guard's every library
	const columns = all.filter((id) => !guard_only.includes(id));
	const charts: Array<HeadlineChart> = [];
	const to_note = (unit: string, row: MatrixRow): string =>
		row.note ? `${unit}, ${row.note}` : unit;

	const size = to_size_group(results, 'gzip')?.rows.find((row) => row.kind === 'summary');
	if (size) {
		charts.push({
			row: size,
			title: 'Bundle size',
			// an AOT bundle grows fastest per schema and a compiled one carries its compiler,
			// which the growth table of the size section shows and the bars alone don't
			note:
				'bytes of every scenario in one bundle, minified and gzipped. ' +
				'The few small scenarios set the order, and compiled bars are not like for like with interpreted ones',
			about: ['bundle'],
			section: 'size',
			columns,
			landing: true
		});
	}

	const time_groups = to_time_groups(results);
	for (const { id, label } of TIME_INPUTS) {
		const row = time_groups
			.find((group) => group.key === `time:${id}`)
			?.rows.find((r) => r.kind === 'summary');
		if (row) {
			charts.push({
				row,
				title: label,
				note: to_note('time per call', row),
				about: [id],
				section: 'time',
				columns: id === 'guard' ? all : columns,
				landing: true
			});
		}
	}

	const first_parses = to_coldstart_groups(results)
		.filter((group) => group.key.endsWith(`:${HEADLINE_COLDSTART_FORM}`))
		.flatMap((group) =>
			group.rows.filter((row) => row.key.endsWith(`:${COLDSTART_SUMMARY_STAGE}`))
		);
	const coldstart = to_geomean_row(first_parses, columns, 'headline:coldstart', 'every scenario');
	if (coldstart) {
		charts.push({
			row: coldstart,
			title: 'Cold start',
			note: to_note(
				`work inside a fresh process to import a ${HEADLINE_COLDSTART_FORM} entry, build a schema, and parse once`,
				coldstart
			),
			about: ['coldstart'],
			section: 'coldstart',
			columns,
			landing: true
		});
	}

	const held = to_heap_groups(results).find((group) => group.key === 'heap:total');
	const memory = held && to_geomean_row(held.rows, columns, 'headline:memory', 'every scenario');
	if (memory) {
		charts.push({
			row: memory,
			title: 'Memory held',
			note: to_note(
				'what a process holds after one schema is built and has parsed once, over a bare one',
				memory
			),
			about: ['heap'],
			section: 'memory',
			columns,
			landing: true
		});
	}

	const further_group = to_heap_groups(results).find((group) => group.key === 'heap:further');
	const further =
		further_group &&
		to_geomean_row(further_group.rows, columns, 'headline:memory_further', 'every scenario');
	if (further_group && further) {
		charts.push({
			row: further,
			title: 'Memory per further schema',
			note: to_note(
				`what each further schema adds to what a process holds, ${further_group.note}`,
				further
			),
			about: ['heap_further'],
			section: 'memory',
			columns,
			landing: false
		});
	}

	return charts.filter(
		(chart) => chart.row.empty === null && Object.keys(chart.row.entries).length > 0
	);
};

/** The headline figures the landing page draws: those marked `landing`, see `to_headline_charts`. */
export const to_landing_charts = (results: BenchmarkResults): Array<HeadlineChart> =>
	to_headline_charts(results).filter((chart) => chart.landing);

/**
 * The notes of each library that qualify more than one of the charts, by the
 * library's id, each text once and in the roster's order. A page that draws
 * the charts together says these once, beside them, and under each chart
 * only what qualifies that chart alone: `without_shared_notes` is the columns
 * to draw a chart with. A note counts for a chart that draws its library and
 * measures a kind of figure the note is about.
 */
export const to_shared_notes = (
	charts: ReadonlyArray<HeadlineChart>,
	columns: ReadonlyArray<MatrixColumn>
): Map<string, Array<string>> => {
	const shared: Map<string, Array<string>> = new Map();
	for (const column of columns) {
		const drawn = charts.filter((chart) => chart.columns.includes(column.id));
		const texts = [...new Set(column.notes.map((note) => note.text))].filter(
			(text) =>
				drawn.filter((chart) =>
					column.notes.some(
						(note) =>
							note.text === text &&
							note.about.some((kind) => (chart.about as ReadonlyArray<string>).includes(kind))
					)
				).length > 1
		);
		if (texts.length) shared.set(column.id, texts);
	}
	return shared;
};

/** The columns without the notes said once for every chart, by `to_shared_notes`. */
export const without_shared_notes = (
	columns: ReadonlyArray<MatrixColumn>,
	shared: ReadonlyMap<string, ReadonlyArray<string>>
): Array<MatrixColumn> =>
	columns.map((column) => {
		const texts = shared.get(column.id);
		return texts
			? { ...column, notes: column.notes.filter((note) => !texts.includes(note.text)) }
			: column;
	});

import { assert, describe, test } from 'vitest';

import {
	find_column_mode_of,
	matrix_row_entry,
	matrix_row_is_at_floor,
	matrix_row_is_complete,
	matrix_row_value,
	to_maintained_columns,
	to_matrix_ratios,
	type MatrixGroup
} from '#routes/docs/benchmarks/benchmark_matrix.ts';
import { format_bytes } from '#routes/docs/benchmarks/benchmark_format.ts';
import { to_geomean } from '#routes/docs/benchmarks/benchmark_ratio.ts';
import {
	ALLOCATION_TOLERANCE,
	HEAP_FURTHER_TOLERANCE_BYTES,
	HEAP_TOTAL_TOLERANCE_BYTES,
	DISTINCT_NOTE,
	LIB_COLORS,
	SURVEY_ALL,
	to_allocation_groups,
	to_coldstart_groups,
	to_creation_group,
	to_further_schema_total,
	to_harvest_sets,
	to_heap_groups,
	to_lib_columns,
	to_run_call_floor,
	to_section_data,
	to_size_group,
	to_survey_columns,
	to_survey_groups,
	to_survey_summary,
	to_growth_groups,
	to_guard_only_libs,
	to_guard_size_group,
	to_time_groups,
	to_types_group
} from '#routes/docs/benchmarks/benchmark_sections.ts';
import {
	format_machine_state,
	format_run_regime,
	to_provenance_commands
} from '#routes/docs/benchmarks/benchmark_provenance.ts';
import { parse_benchmark_results } from '../benchmarks/results_schema.ts';
import { NO_CREATION, has_guard, has_parse } from '../benchmarks/lib_names.ts';
import {
	load_fixture,
	to_allocation_figures,
	to_coldstart_figures,
	to_creation_figures,
	to_coldstart_measured,
	to_measured
} from './results_test_helpers.ts';

const LIBS = load_fixture().meta.libs.map((lib) => lib.id);
// every column but this library's compiled and AOT modes, which lead the fixture's guards
const LIBS_INTERPRETED = LIBS.filter(
	(lib) => lib !== 'fuz_schema_compiled' && lib !== 'fuz_schema_aot'
);

const find_row = (groups: ReadonlyArray<MatrixGroup>, key: string) => {
	const row = groups.flatMap((group) => group.rows).find((r) => r.key === key);
	assert.ok(row, `no row ${key}`);
	return row;
};

describe('columns', () => {
	test('the roster in its order, each with a color of its own and the maintainer marked', () => {
		const columns = to_lib_columns(load_fixture().meta.libs);
		assert.deepStrictEqual(
			columns.map((column) => column.id),
			LIBS
		);
		assert.strictEqual(new Set(columns.map((column) => column.color)).size, columns.length);
		assert.deepStrictEqual(
			columns.filter((column) => column.by_maintainer).map((column) => column.id),
			['fuz_schema', 'fuz_schema_compiled', 'fuz_schema_aot']
		);
		// and a color is left for a side of a harvested set that is no library of the roster
		assert.isAbove(new Set(LIB_COLORS).size, columns.length);
	});

	test("the maintainer's columns are one library, and that library in its other modes", () => {
		const columns = to_lib_columns(load_fixture().meta.libs);
		const { libs, modes } = to_maintained_columns(columns);
		assert.deepStrictEqual(
			libs.map((column) => column.id),
			['fuz_schema']
		);
		assert.deepStrictEqual(
			modes.map(({ column, of }) => [column.id, of.id]),
			[
				['fuz_schema_compiled', 'fuz_schema'],
				['fuz_schema_aot', 'fuz_schema']
			]
		);
		// a mode is named for its library, whose label its own begins with
		for (const { column, of } of modes) assert.ok(column.label.startsWith(`${of.label} `));
		// a roster with no such mode, as a file written before the mode was entered has, names none
		const without = columns.filter(
			(column) => column.id !== 'fuz_schema_compiled' && column.id !== 'fuz_schema_aot'
		);
		assert.deepStrictEqual(to_maintained_columns(without).modes, []);
		assert.deepStrictEqual(
			to_maintained_columns(without).libs.map((column) => column.id),
			['fuz_schema']
		);
	});

	test('a column is a mode of the column its id begins with, and a library is of none', () => {
		const columns = to_lib_columns(load_fixture().meta.libs);
		const of = (id: string): string | undefined => find_column_mode_of({ id }, columns)?.id;
		assert.strictEqual(of('fuz_schema_compiled'), 'fuz_schema');
		assert.strictEqual(of('zod_compiled'), 'zod');
		// by the id alone, which is why the page asks it only of the maintainer's columns and
		// of a harvested set's sides
		assert.strictEqual(of('zod_mini'), 'zod');
		assert.strictEqual(of('zod_jitless'), 'zod');
		// the longest id it begins with, whatever the order of the columns
		assert.strictEqual(of('zod_mini_compiled'), 'zod_mini');
		assert.strictEqual(
			find_column_mode_of({ id: 'zod_mini_compiled' }, columns.toReversed())?.id,
			'zod_mini'
		);
		for (const id of ['fuz_schema', 'valibot', 'zod', 'typebox']) {
			assert.strictEqual(of(id), undefined, id);
		}
	});
});

describe('to_size_group', () => {
	test('leads with every scenario in one bundle, then a row a scenario, in the measure asked', () => {
		const results = load_fixture();
		const data = to_measured(results, 'bundle');
		const group = to_size_group(results, 'gzip')!;
		assert.strictEqual(group.rows[0]!.kind, 'summary');
		assert.strictEqual(matrix_row_value(group.rows[0]!, 'zod'), data.all.zod!.gzip);
		assert.strictEqual(group.rows.length, data.rows.length + 1);
		assert.strictEqual(
			matrix_row_value(to_size_group(results, 'brotli')!.rows[1]!, 'valibot'),
			data.rows[0]!.libs.valibot!.brotli
		);
		assert.strictEqual(
			matrix_row_value(to_size_group(results, 'minified')!.rows[1]!, 'valibot'),
			data.rows[0]!.libs.valibot!.minified
		);
	});

	test('a file with no bundle section gives no group', () => {
		const results = load_fixture();
		results.bundle = { status: 'skipped', reason: 'left out' };
		assert.strictEqual(to_size_group(results, 'gzip'), null);
		assert.strictEqual(to_section_data(results, 'bundle'), null);
	});
});

describe('to_growth_groups', () => {
	test('the totals a step at a time, and what each step added, the first the scenario alone', () => {
		const results = load_fixture();
		const { totals, steps } = to_growth_groups(results, 'parse')!;
		const { rows } = to_measured(results, 'bundle').growth!;
		assert.strictEqual(totals.rows.length, rows.length);
		assert.include(totals.rows[0]!.label, '1 root');
		assert.include(totals.rows.at(-1)!.label, `${rows.at(-1)!.roots} roots`);
		for (const lib of LIBS) {
			for (const [i, row] of rows.entries()) {
				assert.strictEqual(matrix_row_value(totals.rows[i]!, lib), row.libs[lib]!.gzip);
				const before = i === 0 ? 0 : rows[i - 1]!.libs[lib]!.gzip;
				assert.strictEqual(matrix_row_value(steps.rows[i]!, lib), row.libs[lib]!.gzip - before);
			}
		}
		// a file written before it was measured has none
		delete to_measured(results, 'bundle').growth;
		assert.strictEqual(to_growth_groups(results, 'parse'), null);
	});

	test("the guards' the same way, a library with no guard of its own saying so", () => {
		const results = load_fixture();
		const { totals, steps } = to_growth_groups(results, 'guard')!;
		const { rows } = to_measured(results, 'bundle').guards!.growth!;
		assert.notStrictEqual(totals.key, to_growth_groups(results, 'parse')!.totals.key);
		for (const lib of LIBS) {
			for (const [i, row] of rows.entries()) {
				const cell = row.libs[lib]!;
				if ('none' in cell) {
					assert.strictEqual(matrix_row_entry(totals.rows[i]!, lib).kind, 'none', lib);
					assert.strictEqual(matrix_row_entry(steps.rows[i]!, lib).kind, 'none', lib);
					continue;
				}
				assert.strictEqual(matrix_row_value(totals.rows[i]!, lib), cell.gzip);
				const before = rows[i - 1]?.libs[lib];
				assert.strictEqual(
					matrix_row_value(steps.rows[i]!, lib),
					cell.gzip - (before && !('none' in before) ? before.gzip : 0)
				);
			}
		}
		assert.ok(rows.some((row) => 'none' in row.libs.valita!));
		// a file written before it was measured has none
		delete to_measured(results, 'bundle').guards!.growth;
		assert.strictEqual(to_growth_groups(results, 'guard'), null);
	});
});

describe('to_guard_only_libs', () => {
	test('a library with no parse of any row, and none for a file with no parse times', () => {
		const results = load_fixture();
		assert.deepStrictEqual(to_guard_only_libs(results), ['fuz_schema_aot']);
		results.run = { status: 'skipped', reason: 'left out' };
		assert.deepStrictEqual(to_guard_only_libs(results), []);
	});
});

describe('to_guard_size_group', () => {
	test('a guard alone, every scenario in one first, and a library with no guard says so', () => {
		const results = load_fixture();
		const group = to_guard_size_group(results)!;
		const guards = to_measured(results, 'bundle').guards!;
		assert.strictEqual(group.rows[0]!.kind, 'summary');
		assert.strictEqual(group.rows.length, guards.rows.length + 1);
		for (const row of group.rows) {
			for (const lib of LIBS) {
				const entry = matrix_row_entry(row, lib);
				assert.strictEqual(entry.kind, has_guard(lib) ? 'value' : 'none', `${row.key} ${lib}`);
			}
		}
		assert.strictEqual(
			matrix_row_value(group.rows[0]!, 'fuz_schema_aot'),
			(guards.all.fuz_schema_aot as { gzip: number }).gzip
		);
		// a file written before the guards were measured has no such group
		delete to_measured(results, 'bundle').guards;
		assert.strictEqual(to_guard_size_group(results), null);
	});
});

describe('to_time_groups', () => {
	const results = load_fixture();
	const groups = to_time_groups(results);

	test('a group for valid input, invalid input, the guard, and the issues read, each led by its mean', () => {
		assert.deepStrictEqual(
			groups.map((group) => group.key),
			['time:valid', 'time:invalid', 'time:guard', 'time:issues']
		);
		for (const group of groups) assert.strictEqual(group.rows[0]!.kind, 'summary');
	});

	test('a cell with no figure is an entry that says what it is, never a number', () => {
		const row = find_row(groups, 'time:valid:type_json');
		const entry = matrix_row_entry(row, 'zod_compiled');
		assert.ok(entry.kind === 'none');
		assert.strictEqual(entry.text, 'not compiled');
		assert.include(entry.why, 'z.compile');
		assert.strictEqual(matrix_row_value(row, 'zod_compiled'), null);
	});

	test('this library compiled has a figure of every row, the recursive scenario among them', () => {
		const rows = groups.flatMap((group) => group.rows).filter((row) => row.kind === 'cell');
		assert.isAbove(rows.length, 0);
		for (const row of rows) {
			assert.strictEqual(matrix_row_entry(row, 'fuz_schema_compiled').kind, 'value', row.key);
		}
		assert.isNumber(
			matrix_row_value(find_row(groups, 'time:valid:type_json'), 'fuz_schema_compiled')
		);
	});

	test('the fixture has this library compiled ahead of the interpreter on valid input and as a guard, and level with it on invalid', () => {
		// read against the interpreter, as a reader who hovers its column does
		const of = (key: string) =>
			to_matrix_ratios(find_row(groups, key), LIBS, 'fuz_schema').fuz_schema_compiled!;
		for (const input of ['valid', 'guard']) {
			const mean = of(`time:${input}`);
			assert.strictEqual(mean.level, null, input);
			assert.isBelow(mean.ratio, 1, input);
		}
		// the mean, and every scenario past the call floor: the gap is inside the two spreads
		const invalid = of('time:invalid');
		assert.strictEqual(invalid.level, 'spread');
		assert.isAbove(invalid.ratio, 1);
		const floor = to_run_call_floor(to_measured(results, 'run'));
		const invalid_rows = groups
			.find((group) => group.key === 'time:invalid')!
			.rows.filter(
				(row) =>
					row.kind === 'cell' &&
					!['fuz_schema', 'fuz_schema_compiled'].some((lib) => matrix_row_value(row, lib)! <= floor)
			);
		assert.isAbove(invalid_rows.length, 0);
		for (const row of invalid_rows) assert.strictEqual(of(row.key).level, 'spread', row.key);
	});

	// the rows of an input the mean covers: every library with a figure of the input has
	// one, or a root its compiler handed back, which another's time stands in for, and none
	// is at the call floor. A library with no parse sits a parse's mean out
	const to_covered = (input: 'valid' | 'invalid' | 'guard') => {
		const data = to_measured(results, 'run');
		const floor = to_run_call_floor(data);
		return data.rows.filter(
			(row) =>
				row.input === input &&
				Object.entries(row.libs)
					.filter(([lib]) => input === 'guard' || has_parse(lib))
					.every(([, cell]) => ('none' in cell ? cell.none === 'uncompiled' : cell.ns > floor))
		);
	};

	test('the mean covers only the scenarios every library has a figure of, and says how many', () => {
		const data = to_measured(results, 'run');
		const mean = groups[0]!.rows[0]!;
		const complete = to_covered('valid');
		const valid = data.rows.filter((row) => row.input === 'valid');
		// the fixture leaves out one row, at the call floor
		assert.strictEqual(complete.length, valid.length - 1);
		assert.include(mean.note, `${complete.length} of ${valid.length} rows`);
		const expected = to_geomean(complete.map((row) => (row.libs.valibot as { ns: number }).ns))!;
		assert.approximately(matrix_row_value(mean, 'valibot')!, expected, 1e-9);
	});

	test('a root a compiled mode has no figure of is in the mean, at the time of its library', () => {
		const mean = groups[0]!.rows[0]!;
		const complete = to_covered('valid');
		// the fixture's compiled Zod has no figure of the recursive scenario
		const uncompiled = complete.filter((row) => 'none' in row.libs.zod_compiled!);
		assert.deepStrictEqual(
			uncompiled.map((row) => row.scenario),
			['type_json']
		);
		assert.approximately(
			matrix_row_value(mean, 'zod_compiled')!,
			to_geomean(
				complete.map(
					(row) =>
						(('none' in row.libs.zod_compiled! ? row.libs.zod : row.libs.zod_compiled) as {
							ns: number;
						}).ns
				)
			)!,
			1e-9
		);
		assert.include(mean.note, '`type_json` counts for Zod compiled at the time of Zod');
		// the row itself keeps its cell without a figure, and no other library's mean moves
		assert.strictEqual(
			matrix_row_entry(find_row(groups, 'time:valid:type_json'), 'zod_compiled').kind,
			'none'
		);
		// a cell missing for another reason takes its row out of the mean, as before
		const other = load_fixture();
		for (const row of to_measured(other, 'run').rows) {
			if (row.scenario === 'type_json') row.libs.zod_compiled = { none: 'differs', why: null };
		}
		assert.include(
			to_time_groups(other)[0]!.rows[0]!.note,
			`${complete.length - 1} of ${complete.length + 1} rows`
		);
	});

	test("a mean's band is the mean of its rows' fastest passes to the mean of their slowest", () => {
		const mean = groups[0]!.rows[0]!;
		const complete = to_covered('valid');
		const entry = matrix_row_entry(mean, 'zod');
		assert.ok(entry.kind === 'value' && entry.band !== null);
		assert.strictEqual(entry.spread, null);
		const cells = complete.map((row) => row.libs.zod as { min_ns: number; max_ns: number });
		assert.approximately(entry.band.low, to_geomean(cells.map((cell) => cell.min_ns))!, 1e-9);
		assert.approximately(entry.band.high, to_geomean(cells.map((cell) => cell.max_ns))!, 1e-9);
		assert.isBelow(entry.band.low, entry.value);
		assert.isAbove(entry.band.high, entry.value);
	});

	test('two means whose bands overlap are level, and are not ranked', () => {
		// the fixture makes Sury and ArkType AOT level as guards, the best but for this
		// library's compiled mode
		const mean = find_row(groups, 'time:guard');
		const ratios = to_matrix_ratios(mean, LIBS_INTERPRETED, null);
		assert.ok(ratios.sury!.baseline);
		assert.strictEqual(ratios.arktype_aot!.level, 'spread');
		assert.strictEqual(ratios.zod!.level, null);
		assert.strictEqual(ratios.fuz_schema!.level, null);
		// with every pass of a row the same, the means are exact and the same gap is a difference
		const exact = load_fixture();
		for (const row of to_measured(exact, 'run').rows) {
			for (const cell of Object.values(row.libs)) {
				if (!('none' in cell)) cell.min_ns = cell.max_ns = cell.ns;
			}
		}
		const of_exact = to_matrix_ratios(
			find_row(to_time_groups(exact), 'time:guard'),
			LIBS_INTERPRETED,
			null
		);
		assert.strictEqual(of_exact.arktype_aot!.level, null);
	});

	test('a row carries its spread, so a gap inside it is not a difference', () => {
		// the fixture makes compiled Zod's guard of a flat object level with the best
		const row = find_row(groups, 'time:guard:object_flat');
		const ratios = to_matrix_ratios(row, LIBS_INTERPRETED, null);
		assert.ok(ratios.typebox!.baseline);
		assert.strictEqual(ratios.zod_compiled!.level, 'spread');
		assert.strictEqual(ratios.fuz_schema!.level, null);
	});

	test('a row carries the call floor, and one with a time at it is marked and in no mean', () => {
		const data = to_measured(results, 'run');
		const floor = to_run_call_floor(data);
		assert.strictEqual(floor, 2 * data.call.max_ns);
		const rows = groups.flatMap((group) => group.rows).filter((row) => row.kind === 'cell');
		assert.ok(rows.every((row) => row.call_floor === floor));
		// the fixture's guard of a string is at the floor for the fastest of them
		const row = find_row(groups, 'time:guard:string');
		assert.isAtMost(matrix_row_value(row, 'typebox')!, floor);
		const ratios = to_matrix_ratios(row, LIBS, null);
		assert.strictEqual(ratios.fuz_schema!.level, 'floor');
		assert.ok(matrix_row_is_at_floor(row, LIBS));
		assert.ok(!to_covered('guard').some((r) => r.scenario === 'string'));
		// the mean is of the covered rows alone
		const mean = find_row(groups, 'time:guard');
		assert.approximately(
			matrix_row_value(mean, 'typebox')!,
			to_geomean(to_covered('guard').map((r) => (r.libs.typebox as { ns: number }).ns))!,
			1e-9
		);
	});
});

describe('to_coldstart_groups', () => {
	const results = load_fixture();
	const groups = to_coldstart_groups(results);

	test('a group for each scenario and form, summarized by the work up to a first parse', () => {
		const data = to_measured(results, 'coldstart');
		assert.strictEqual(groups.length, data.rows.length);
		for (const group of groups) {
			assert.deepStrictEqual(
				group.rows.filter((row) => row.kind === 'summary').map((row) => row.key),
				[`${group.key}:first_parse`]
			);
		}
		const { scenario, form, libs } = data.rows[0]!;
		const row = find_row(groups, `coldstart:${scenario}:${form}:first_parse`);
		assert.strictEqual(
			matrix_row_value(row, 'zod'),
			to_coldstart_figures(libs.zod).stages.first_parse.work_ms
		);
	});

	test('an addition inside the bare band, and memory no more than bare, are not ranked', () => {
		const changed = load_fixture();
		const data = to_measured(changed, 'coldstart');
		const figures = to_coldstart_figures(data.rows[0]!.libs.fuz_schema);
		figures.added_ms = data.bare.band_ms / 2;
		figures.added_rss_kb = -40;
		const { scenario, form } = data.rows[0]!;
		const of_changed = to_coldstart_groups(changed);
		const process = matrix_row_entry(
			find_row(of_changed, `coldstart:${scenario}:${form}:process`),
			'fuz_schema'
		);
		assert.ok(process.kind === 'value' && process.unranked !== null);
		assert.match(process.text!, /^under /);
		const memory = matrix_row_entry(
			find_row(of_changed, `coldstart:${scenario}:${form}:memory`),
			'fuz_schema'
		);
		assert.ok(memory.kind === 'value' && memory.unranked !== null);
		assert.strictEqual(memory.text, '≈ bare');
		// so the row has no baseline of its own: the runner-up is not called the best
		assert.deepStrictEqual(
			to_matrix_ratios(find_row(of_changed, `coldstart:${scenario}:${form}:process`), LIBS, null),
			{}
		);
	});

	test('the parses after the first and peak memory are compared by the band of their samples', () => {
		const data = to_measured(results, 'coldstart');
		const { scenario, form, libs } = data.rows[0]!;
		const later = find_row(groups, `coldstart:${scenario}:${form}:later`);
		const memory = find_row(groups, `coldstart:${scenario}:${form}:memory`);
		assert.ok(later.compared && memory.compared);
		assert.strictEqual(later.note, null);
		const of_later = matrix_row_entry(later, 'zod');
		assert.ok(of_later.kind === 'value');
		assert.approximately(
			of_later.spread!,
			to_coldstart_figures(libs.zod).later_band_ms! / 2 / to_coldstart_figures(libs.zod).later_ms,
			1e-12
		);
		const of_memory = matrix_row_entry(memory, 'zod');
		assert.ok(of_memory.kind === 'value');
		assert.strictEqual(of_memory.value, to_coldstart_figures(libs.zod).added_rss_kb * 1024);
		assert.approximately(
			of_memory.spread!,
			to_coldstart_figures(libs.zod).rss_band_kb! / 2 / to_coldstart_figures(libs.zod).added_rss_kb,
			1e-12
		);
		// so two libraries inside each other's bands are level, and two apart are not
		const close = load_fixture();
		const figures = to_measured(close, 'coldstart').rows[0]!.libs;
		to_coldstart_figures(figures.zod_mini).added_rss_kb =
			to_coldstart_figures(figures.zod).added_rss_kb + 100;
		to_coldstart_figures(figures.zod_mini).later_ms =
			to_coldstart_figures(figures.zod).later_ms * 1.02;
		for (const id of ['later', 'memory']) {
			const ratios = to_matrix_ratios(
				find_row(to_coldstart_groups(close), `coldstart:${scenario}:${form}:${id}`),
				LIBS,
				'zod'
			);
			assert.strictEqual(ratios.zod_mini!.level, 'spread', id);
			assert.strictEqual(ratios.typebox!.level, null, id);
		}
	});

	test('a file with no band for them shows those two rows and compares neither', () => {
		// what a file written before the script recorded the bands holds
		const older = load_fixture();
		const { scenario, form, libs } = to_measured(older, 'coldstart').rows[0]!;
		for (const figures of to_coldstart_measured(libs)) {
			delete figures.later_band_ms;
			delete figures.rss_band_kb;
		}
		// the schema takes such a file
		parse_benchmark_results(older);
		const of_older = to_coldstart_groups(older);
		for (const id of ['later', 'memory']) {
			const row = find_row(of_older, `coldstart:${scenario}:${form}:${id}`);
			assert.ok(!row.compared, id);
			assert.include(row.note, 'shown, not compared', id);
			assert.ok(
				LIBS.every((lib) => matrix_row_value(row, lib) !== null),
				id
			);
			assert.deepStrictEqual(to_matrix_ratios(row, LIBS, null), {}, id);
			assert.deepStrictEqual(to_matrix_ratios(row, LIBS, 'zod'), {}, id);
		}
		// one library without it is enough: a row is compared whole or not at all
		const partial = load_fixture();
		delete to_coldstart_figures(to_measured(partial, 'coldstart').rows[0]!.libs.typebox)
			.rss_band_kb;
		const memory = find_row(to_coldstart_groups(partial), `coldstart:${scenario}:${form}:memory`);
		assert.ok(!memory.compared);
		// and the stages, which have always had a band, are compared either way
		assert.ok(find_row(of_older, `coldstart:${scenario}:${form}:first_parse`).compared);
	});

	test('an addition to the whole process past the bare band is read against that band', () => {
		const data = to_measured(results, 'coldstart');
		const { scenario, form, libs } = data.rows[0]!;
		const process = find_row(groups, `coldstart:${scenario}:${form}:process`);
		const lib = LIBS.find((id) => to_coldstart_figures(libs[id]).added_ms >= data.bare.band_ms)!;
		const entry = matrix_row_entry(process, lib);
		assert.ok(entry.kind === 'value' && entry.unranked === null);
		assert.approximately(
			entry.spread!,
			data.bare.band_ms / 2 / to_coldstart_figures(libs[lib]).added_ms,
			1e-9
		);
	});

	test('a stage carries half of its band as its spread, so a gap inside two is level', () => {
		const changed = load_fixture();
		const data = to_measured(changed, 'coldstart');
		const { scenario, form, libs } = data.rows[0]!;
		const key = `coldstart:${scenario}:${form}:first_parse`;
		const stage = to_coldstart_figures(libs.zod).stages.first_parse;
		const entry = matrix_row_entry(find_row(to_coldstart_groups(changed), key), 'zod');
		assert.ok(entry.kind === 'value');
		assert.approximately(entry.spread!, stage.band_ms / 2 / stage.work_ms, 1e-9);
		// Zod Mini a little slower than Zod, inside the two bands
		to_coldstart_figures(libs.zod_mini).stages.first_parse = {
			work_ms: stage.work_ms + 0.02,
			band_ms: 0.05
		};
		const ratios = to_matrix_ratios(find_row(to_coldstart_groups(changed), key), LIBS, 'zod');
		assert.strictEqual(ratios.zod_mini!.level, 'spread');
		// and with no band, the same gap is a difference
		to_coldstart_figures(libs.zod).stages.first_parse.band_ms = 0;
		to_coldstart_figures(libs.zod_mini).stages.first_parse.band_ms = 0;
		const exact = to_matrix_ratios(find_row(to_coldstart_groups(changed), key), LIBS, 'zod');
		assert.strictEqual(exact.zod_mini!.level, null);
	});
});

describe('memory', () => {
	const results = load_fixture();

	test('allocation is a group for a valid parse, an invalid one, and building a schema', () => {
		const groups = to_allocation_groups(results);
		assert.deepStrictEqual(
			groups.map((group) => group.key),
			['allocation:valid_bytes', 'allocation:invalid_bytes', 'allocation:create_bytes']
		);
		const data = to_measured(results, 'allocations');
		assert.strictEqual(
			matrix_row_value(find_row(groups, 'allocation:invalid_bytes:list'), 'zod'),
			to_allocation_figures(data.rows.find((row) => row.scenario === 'list')!.libs.zod).invalid
				.bytes
		);
	});

	test('building a schema has no figure for a library built ahead of time, which says why', () => {
		const results = load_fixture();
		const groups = [...to_allocation_groups(results), to_creation_group(results)!];
		for (const key of ['allocation:create_bytes:string', 'creation:string']) {
			const entry = matrix_row_entry(find_row(groups, key), 'arktype_aot');
			assert.ok(entry.kind === 'none', key);
			assert.strictEqual(entry.why, NO_CREATION, key);
			assert.ok(matrix_row_entry(find_row(groups, key), 'arktype').kind === 'value', key);
		}
		// what it allocates as it parses is a figure
		assert.ok(
			matrix_row_entry(find_row(groups, 'allocation:valid_bytes:string'), 'arktype_aot').kind ===
				'value'
		);
		// and the groups read from distinct definitions say so
		for (const group of [
			groups.find((g) => g.key === 'allocation:create_bytes')!,
			to_creation_group(results)!,
			to_heap_groups(results).find((g) => g.key === 'heap:further')!
		]) {
			assert.include(group.note, DISTINCT_NOTE, group.key);
		}
	});

	test('the code of each further schema is its own group, shown and not compared', () => {
		const results = load_fixture();
		const groups = to_heap_groups(results);
		assert.deepEqual(
			groups.map((group) => group.key),
			['heap:total', 'heap:further', 'heap:further_code']
		);
		const code = groups[2]!;
		assert.include(code.note, 'shown, not compared');
		const data = to_section_data(results, 'heap')!;
		for (const row of code.rows) {
			assert.ok(!row.compared, row.key);
			assert.deepStrictEqual(to_matrix_ratios(row, LIBS, null), {}, row.key);
			const scenario = row.key.slice('heap:further_code:'.length);
			const libs = data.rows.find((r) => r.scenario === scenario)!.libs;
			for (const lib of LIBS) {
				assert.strictEqual(
					matrix_row_value(row, lib),
					libs[lib]!.further_schema_code_bytes,
					`${row.key} ${lib}`
				);
			}
		}
		// and the figure per further schema has it in it, with the two parts said
		const zod = data.rows.find((r) => r.scenario === 'object_flat')!.libs.zod!;
		const further = matrix_row_entry(find_row(groups, 'heap:further:object_flat'), 'zod');
		assert.ok(further.kind === 'value');
		assert.strictEqual(further.value, zod.further_schema_bytes + zod.further_schema_code_bytes);
		assert.lengthOf(further.details, 2);
	});

	test('heap bytes are read with what their processes ranged over, and at least a percent either side', () => {
		assert.strictEqual(ALLOCATION_TOLERANCE, 0.01);
		const groups = to_allocation_groups(results);
		const list = to_measured(results, 'allocations').rows.find((r) => r.scenario === 'list')!;
		// Zod's invalid parse ranged past the percent above its median, and less below it
		const zod = to_allocation_figures(list.libs.zod).invalid;
		assert.isAbove(zod.max_bytes, zod.bytes * (1 + ALLOCATION_TOLERANCE));
		assert.isAbove(zod.min_bytes, zod.bytes * (1 - ALLOCATION_TOLERANCE));
		const entry = matrix_row_entry(find_row(groups, 'allocation:invalid_bytes:list'), 'zod');
		assert.ok(entry.kind === 'value' && entry.spread === null);
		assert.deepStrictEqual(entry.band, {
			low: zod.bytes * (1 - ALLOCATION_TOLERANCE),
			high: zod.max_bytes
		});
		assert.deepStrictEqual(entry.details, [
			`processes from ${format_bytes(zod.min_bytes)} to ${format_bytes(zod.max_bytes)}`
		]);
		// and a figure every process read alike has the percent alone
		const valibot = to_allocation_figures(list.libs.valibot).invalid;
		assert.strictEqual(valibot.min_bytes, valibot.max_bytes);
		const alike = matrix_row_entry(find_row(groups, 'allocation:invalid_bytes:list'), 'valibot');
		assert.ok(alike.kind === 'value');
		assert.deepStrictEqual(alike.band, {
			low: valibot.bytes * (1 - ALLOCATION_TOLERANCE),
			high: valibot.bytes * (1 + ALLOCATION_TOLERANCE)
		});
		// two figures read alike in their processes are level 1.5% apart, and not 2.5% apart
		const exact = (bytes: number) => ({ bytes, min_bytes: bytes, max_bytes: bytes });
		for (const [factor, level] of [
			[1.015, 'spread'],
			[1.025, null]
		] as const) {
			for (const id of ['valid_bytes', 'create_bytes'] as const) {
				const close = load_fixture();
				const libs = to_measured(close, 'allocations').rows.find(
					(r) => r.scenario === 'list'
				)!.libs;
				const [from, to] = [to_allocation_figures(libs.zod), to_allocation_figures(libs.zod_mini)];
				if (id === 'create_bytes') {
					const created = to_creation_figures(to);
					Object.assign(created, exact(to_creation_figures(from).bytes * factor));
					Object.assign(to_creation_figures(from), exact(to_creation_figures(from).bytes));
				} else {
					from.valid = exact(from.valid.bytes);
					to.valid = exact(from.valid.bytes * factor);
				}
				const ratios = to_matrix_ratios(
					find_row(to_allocation_groups(close), `allocation:${id}:list`),
					LIBS,
					'zod'
				);
				assert.strictEqual(ratios.zod_mini!.level, level, `${id} ${factor}`);
			}
		}
		// past the percent, a figure is level with one inside what its processes ranged over
		for (const [factor, level] of [
			[1.035, 'spread'],
			[1.05, null]
		] as const) {
			const close = load_fixture();
			const libs = to_measured(close, 'allocations').rows.find((r) => r.scenario === 'list')!.libs;
			const [from, to] = [to_allocation_figures(libs.zod), to_allocation_figures(libs.zod_mini)];
			to.invalid = exact(from.invalid.bytes * factor);
			const ratios = to_matrix_ratios(
				find_row(to_allocation_groups(close), 'allocation:invalid_bytes:list'),
				LIBS,
				'zod'
			);
			assert.strictEqual(ratios.zod_mini!.level, level, `invalid ${factor}`);
		}
		// a zero has no band to reach another figure with, and is not ranked
		const zero = matrix_row_entry(find_row(groups, 'allocation:valid_bytes:list'), 'typebox');
		assert.ok(zero.kind === 'value' && zero.value === 0);
		assert.deepStrictEqual(zero.band, { low: 0, high: 0 });
	});

	test('a retained total is read with a kilobyte either side, and a further schema with two bytes', () => {
		assert.strictEqual(HEAP_TOTAL_TOLERANCE_BYTES, 1000);
		assert.strictEqual(HEAP_FURTHER_TOLERANCE_BYTES, 2);
		const data = to_measured(results, 'heap');
		const { scenario, libs } = data.rows[0]!;
		const groups = to_heap_groups(results);
		const total = matrix_row_entry(find_row(groups, `heap:total:${scenario}`), 'zod');
		assert.ok(total.kind === 'value' && total.spread === null);
		assert.deepStrictEqual(total.band, {
			low: libs.zod!.total_bytes - 1000,
			high: libs.zod!.total_bytes + 1000
		});
		const further = matrix_row_entry(find_row(groups, `heap:further:${scenario}`), 'zod');
		assert.ok(further.kind === 'value');
		assert.deepStrictEqual(further.band, {
			low: to_further_schema_total(libs.zod!) - 2,
			high: to_further_schema_total(libs.zod!) + 2
		});
		// totals under two kilobytes apart are level, and further schemas under four bytes apart
		for (const [gap_total, gap_further, level] of [
			[1900, 3, 'spread'],
			[2100, 5, null]
		] as const) {
			const close = load_fixture();
			const figures = to_measured(close, 'heap').rows[0]!.libs;
			figures.zod_mini!.total_bytes = figures.zod!.total_bytes + gap_total;
			figures.zod_mini!.further_schema_bytes = figures.zod!.further_schema_bytes + gap_further;
			const of_close = to_heap_groups(close);
			assert.strictEqual(
				to_matrix_ratios(find_row(of_close, `heap:total:${scenario}`), LIBS, 'zod').zod_mini!.level,
				level
			);
			assert.strictEqual(
				to_matrix_ratios(find_row(of_close, `heap:further:${scenario}`), LIBS, 'zod').zod_mini!
					.level,
				level
			);
		}
		// a band never starts under zero
		const small = load_fixture();
		to_measured(small, 'heap').rows[0]!.libs.zod!.further_schema_bytes = 1;
		to_measured(small, 'heap').rows[0]!.libs.zod!.further_schema_code_bytes = 0;
		const entry = matrix_row_entry(
			find_row(to_heap_groups(small), `heap:further:${scenario}`),
			'zod'
		);
		assert.ok(entry.kind === 'value');
		assert.deepStrictEqual(entry.band, { low: 0, high: 3 });
	});

	test('the time to build a schema is compared by the spreads of its processes, as a time of passes is', () => {
		const group = to_creation_group(results)!;
		assert.include(group.note, 'the median of 3 processes');
		for (const row of group.rows) {
			assert.ok(row.compared, row.key);
			assert.ok(
				// a library built ahead of time builds none as the program runs
				LIBS.filter(has_parse).every(
					(lib) => (matrix_row_value(row, lib) !== null) === (lib !== 'arktype_aot')
				),
				row.key
			);
		}
		const row = find_row([group], 'creation:list');
		const figures = to_creation_figures(
			to_allocation_figures(
				to_measured(results, 'allocations').rows.find((r) => r.scenario === 'list')!.libs.zod
			)
		);
		const entry = matrix_row_entry(row, 'zod');
		assert.ok(entry.kind === 'value');
		assert.strictEqual(entry.spread, figures.spread);
		assert.deepStrictEqual(entry.band, { low: figures.min_ns, high: figures.max_ns });
		assert.ok(Object.keys(to_matrix_ratios(row, LIBS, 'zod')).length > 0);
		// a file of one process has no measure of what a time ranges over: shown, not compared
		const one = load_fixture();
		const data = to_measured(one, 'allocations');
		data.processes = 1;
		const of_one = to_creation_group(one)!;
		assert.include(of_one.note, 'shown, not compared');
		for (const row of of_one.rows) {
			assert.ok(!row.compared, row.key);
			assert.deepStrictEqual(to_matrix_ratios(row, LIBS, null), {}, row.key);
			assert.deepStrictEqual(to_matrix_ratios(row, LIBS, 'zod'), {}, row.key);
		}
	});

	test('retained heap is the total, with what it is made of, then each further schema', () => {
		const groups = to_heap_groups(results);
		const data = to_measured(results, 'heap');
		const figures = data.rows[0]!.libs.typebox!;
		const total = matrix_row_entry(
			find_row(groups, `heap:total:${data.rows[0]!.scenario}`),
			'typebox'
		);
		assert.ok(total.kind === 'value');
		assert.strictEqual(total.value, figures.total_bytes);
		assert.lengthOf(total.details, 3);
		assert.include(groups[1]!.note, `${data.counts.few} schemas and ${data.counts.many}`);
	});
});

describe('to_types_group', () => {
	test('instantiations are compared, and check time is shown and not', () => {
		const results = load_fixture();
		const group = to_types_group(results)!;
		const data = to_measured(results, 'types');
		assert.strictEqual(
			matrix_row_value(find_row([group], 'types:module'), 'zod'),
			data.modules.zod!.instantiations
		);
		assert.strictEqual(
			matrix_row_value(find_row([group], 'types:reads'), 'zod'),
			data.with_reads.zod!.instantiations
		);
		const check = find_row([group], 'types:check');
		assert.ok(!check.compared);
		assert.deepStrictEqual(to_matrix_ratios(check, LIBS, null), {});
	});
});

describe('the survey', () => {
	const results = load_fixture();
	const data = to_measured(results, 'survey');
	const summary = to_survey_summary(data);

	test('a row for each kind of work in the order the script summarizes them, then one over every row', () => {
		assert.deepStrictEqual(
			summary.map((row) => row.does),
			[...data.kinds, SURVEY_ALL]
		);
		// which is not the order the rows come in
		assert.notDeepEqual(data.kinds, [...new Set(data.rows.map((row) => row.does))]);
		assert.strictEqual(summary.at(-1)!.rows, data.rows.length);
		// a kind with no row is left out, and the groups of rows take the same order
		const fewer = { ...data, rows: data.rows.filter((row) => row.does !== 'lazy') };
		assert.deepStrictEqual(
			to_survey_summary(fewer).map((row) => row.does),
			[...data.kinds.filter((kind) => kind !== 'lazy'), SURVEY_ALL]
		);
		assert.deepStrictEqual(
			to_survey_groups(load_fixture()).map((group) => group.label),
			data.kinds
		);
	});

	test('a mean is read with its band, and one whose band holds 1 names neither library', () => {
		const array = summary.find((row) => row.does === 'array')!;
		const cell = array.others.zod_compiled!;
		// one row: this library's least over the other's most, to its most over the other's least
		const row = data.rows.find((r) => r.does === 'array')!;
		const ours = row.libs.fuz_schema as { ns: number; spread: number };
		const theirs = row.libs.zod_compiled as { ns: number; spread: number };
		assert.approximately(
			cell.band!.low,
			(ours.ns * (1 - ours.spread)) / (theirs.ns * (1 + theirs.spread)),
			1e-9
		);
		assert.approximately(
			cell.band!.high,
			(ours.ns * (1 + ours.spread)) / (theirs.ns * (1 - theirs.spread)),
			1e-9
		);
		assert.ok(!cell.level);
		// a mean just under 1 with spreads that reach past it is level
		const close = structuredClone(data);
		(close.rows.find((r) => r.does === 'array')!.libs.zod_compiled as { ns: number }).ns =
			ours.ns * 1.02;
		const level = to_survey_summary(close).find((r) => r.does === 'array')!.others.zod_compiled!;
		assert.isBelow(level.ratio!, 1);
		assert.ok(level.level);
		// and with one pass there is no band to hold it
		for (const r of close.rows) {
			for (const c of Object.values(r.libs)) if (!('none' in c)) c.spread = null;
		}
		const exact = to_survey_summary(close).find((r) => r.does === 'array')!.others.zod_compiled!;
		assert.ok(!exact.level);
		assert.strictEqual(exact.band!.low, exact.band!.high);
	});

	test('a row a library has no figure of is compared on fewer, and is no zero in a mean', () => {
		const all = summary.at(-1)!;
		const count = (lib: string): number =>
			data.rows.filter((row) => !('none' in row.libs[lib]!)).length;
		for (const lib of data.others) assert.strictEqual(all.others[lib]!.compared, count(lib), lib);
		assert.isBelow(all.others.zod_compiled!.compared, all.others.valibot!.compared);
		// a kind of work no row of which a library has is no cell at all
		const union = to_survey_summary({
			...data,
			rows: data.rows.filter((row) => row.shape === 'memo_union')
		})[0]!;
		assert.strictEqual(union.others.valibot, null);
	});

	test('a row at the call floor is in no mean and is never counted as ahead', () => {
		const guard = summary.find((row) => row.does === 'guard')!;
		assert.strictEqual(guard.others.valibot!.ratio, null);
		assert.strictEqual(guard.others.valibot!.compared, 1);
		assert.strictEqual(guard.others.valibot!.ahead, 0);
	});

	test('ahead is a row the other library wins by more than the two spreads together', () => {
		const array = summary.find((row) => row.does === 'array')!;
		assert.strictEqual(array.others.zod_compiled!.ahead, 1);
		assert.strictEqual(array.others.valibot!.ahead, 0);
		assert.approximately(array.others.zod_compiled!.ratio!, 1 / 0.22, 1e-9);
		// inside the spreads it is not ahead, and with one pass nothing is
		const close = structuredClone(data);
		const row = close.rows.find((r) => r.does === 'array')!;
		const subject = row.libs.fuz_schema as { ns: number; spread: number | null };
		(row.libs.zod_compiled as { ns: number }).ns = subject.ns * 0.96;
		assert.strictEqual(
			to_survey_summary(close).find((r) => r.does === 'array')!.others.zod_compiled!.ahead,
			0
		);
		for (const r of data.rows) {
			for (const cell of Object.values(r.libs)) if (!('none' in cell)) cell.spread = null;
		}
		assert.strictEqual(to_survey_summary(data).at(-1)!.others.zod_compiled!.ahead, 0);
	});

	test('the rows are grouped by what a parse does, each with the call floor, in the survey columns', () => {
		const fresh = load_fixture();
		const groups = to_survey_groups(fresh);
		const floor = to_measured(fresh, 'survey').call_floor_ns;
		assert.ok(groups.flatMap((group) => group.rows).every((row) => row.call_floor === floor));
		const missing = matrix_row_entry(find_row(groups, 'survey:number/nan'), 'zod');
		assert.ok(missing.kind === 'none');
		assert.strictEqual(missing.text, 'other verdict');
		assert.deepStrictEqual(
			to_survey_columns(fresh).map((column) => column.id),
			['fuz_schema', 'fuz_schema_compiled', 'valibot', 'zod', 'zod_compiled']
		);
	});

	test('this library compiled is a column of the survey, left out of a shape that throws', () => {
		// compared with as every other column is: this library's time over its own
		const all = summary.at(-1)!;
		const compiled = all.others.fuz_schema_compiled!;
		assert.strictEqual(compiled.compared, data.rows.length - 1);
		const missing = matrix_row_entry(
			find_row(to_survey_groups(load_fixture()), 'survey:throw_string/valid'),
			'fuz_schema_compiled'
		);
		assert.ok(missing.kind === 'none');
		assert.strictEqual(missing.text, 'no equivalent');
		assert.include(missing.why, 'no form that throws');
		// it has a figure where `z.compile` hands the root back, and of a shape only this library has
		for (const key of ['survey:lazy_tree/valid', 'survey:memo_union/valid']) {
			const row = find_row(to_survey_groups(load_fixture()), key);
			assert.strictEqual(matrix_row_entry(row, 'fuz_schema_compiled').kind, 'value', key);
		}
		// ahead of the interpreter on the rows that match, and level on those that fail
		const array = summary.find((row) => row.does === 'array')!.others.fuz_schema_compiled!;
		assert.isAbove(array.ratio!, 1);
		assert.strictEqual(array.ahead, 1);
		const failing = summary.find((row) => row.does === 'issue at the root')!.others
			.fuz_schema_compiled!;
		assert.ok(failing.level);
		assert.strictEqual(failing.ahead, 0);
	});
});

describe('to_harvest_sets', () => {
	const results = load_fixture();
	const sets = to_harvest_sets(results);

	test('a set has its sides as columns, a roster library with its own color and mark', () => {
		const lib_columns = to_lib_columns(results.meta.libs);
		const [status] = sets;
		assert.deepStrictEqual(
			status!.columns.map((column) => column.id),
			['zod', 'zod_jitless', 'zod_compiled', 'fuz_schema']
		);
		const ours = status!.columns.at(-1)!;
		assert.ok(ours.by_maintainer);
		assert.strictEqual(ours.color, lib_columns.find((column) => column.id === 'fuz_schema')!.color);
		// a mode that is no library of the roster takes a color none of them has
		const jitless = status!.columns[1]!;
		assert.strictEqual(jitless.label, 'Zod jitless');
		assert.ok(!lib_columns.some((column) => column.color === jitless.color));
		// every label is the roster's, or made of one: none is the script's lowercase name
		for (const set of sets) {
			for (const column of set.columns) assert.match(column.label, /^(?:[A-Z]|fuz_schema)/);
		}
	});

	test('each group leads with a row that summarizes it, shown while the group is folded', () => {
		const [status, analysis] = sets;
		for (const set of sets) {
			for (const group of set.groups) {
				assert.strictEqual(group.rows[0]!.kind, 'summary', group.key);
				assert.lengthOf(
					group.rows.filter((row) => row.kind === 'summary'),
					1,
					group.key
				);
			}
		}
		const side_ids = status!.columns.map((column) => column.id);
		const [bundle, time, bytes] = status!.groups;
		assert.strictEqual(bundle!.rows[0]!.label, 'minified and gzipped');
		// time: the mean over the rows every side has a time of, with how many
		const rows = time!.rows.slice(1);
		const complete = rows.filter((row) => matrix_row_is_complete(row, side_ids));
		assert.strictEqual(complete.length, rows.length - 1);
		assert.include(time!.rows[0]!.note, `${complete.length} of ${rows.length} rows`);
		assert.approximately(
			matrix_row_value(time!.rows[0]!, 'zod')!,
			to_geomean(complete.map((row) => matrix_row_value(row, 'zod')!))!,
			1e-9
		);
		// a time's mean has a band from its rows' spreads, and a mean of bytes is exact
		const time_mean = matrix_row_entry(time!.rows[0]!, 'zod');
		assert.ok(time_mean.kind === 'value' && time_mean.band !== null);
		// and a mean of heap bytes the tolerance of its rows, a percent either side
		const bytes_mean = matrix_row_entry(bytes!.rows[0]!, 'zod');
		assert.ok(bytes_mean.kind === 'value' && bytes_mean.band !== null);
		assert.approximately(bytes_mean.band.low, bytes_mean.value * (1 - ALLOCATION_TOLERANCE), 1e-6);
		assert.approximately(bytes_mean.band.high, bytes_mean.value * (1 + ALLOCATION_TOLERANCE), 1e-6);
		// the bytes of a bundle are exact
		const bundle_row = matrix_row_entry(bundle!.rows[0]!, 'zod');
		assert.ok(bundle_row.kind === 'value' && bundle_row.band === null);
		assert.include(analysis!.groups[1]!.rows[0]!.note, '2 of 2 rows');
	});

	test('a set is its bundle, its times, and its bytes, with the cells that are no number', () => {
		const [status] = sets;
		assert.deepStrictEqual(
			status!.groups.map((group) => group.key),
			['harvest:status_report:bundle', 'harvest:status_report:time', 'harvest:status_report:bytes']
		);
		const bundle = matrix_row_entry(status!.groups[0]!.rows[0]!, 'zod_jitless');
		assert.ok(bundle.kind === 'none');
		for (const group of status!.groups.slice(1)) {
			const entry = matrix_row_entry(
				group.rows.find((row) => row.label === 'an error')!,
				'zod_compiled'
			);
			assert.ok(entry.kind === 'none', group.key);
			assert.strictEqual(entry.text, 'not compiled');
		}
		assert.lengthOf(status!.asides, 1);
		assert.lengthOf(sets[1]!.asides, 0);
	});
});

describe('provenance', () => {
	test('the parse times say the regime the file has, and its passes', () => {
		assert.strictEqual(
			format_run_regime({ regime: 'shared', passes: 5 }),
			'Each library is timed in a process of its own that holds every scenario, and in another for its guards, the whole repeated in 5 passes of fresh processes.'
		);
		assert.strictEqual(
			format_run_regime({ regime: 'alone', passes: 1 }),
			'Each row of each library is timed in a process of its own, the whole repeated in 1 pass of fresh processes.'
		);
	});

	test('a machine state leaves out what the OS did not expose', () => {
		const { machine_start } = load_fixture().meta;
		assert.strictEqual(
			format_machine_state(machine_start),
			'load 0.10 0.20 0.30, CPUs at 4000 to 4300 MHz, performance governor, fixture-pstate driver, energy preference performance, boost on'
		);
		assert.strictEqual(
			format_machine_state({ node: 'v24.0.0', load: [1, 2, 3] }),
			'load 1.00 2.00 3.00'
		);
		assert.include(format_machine_state({ ...machine_start, boost: false }), 'boost off');
	});

	test('the commands are the measured sections, each as a reader would type it', () => {
		const results = load_fixture();
		results.wasm = { status: 'skipped', reason: 'not asked for' };
		assert.ok(results.run.status === 'measured');
		results.run.args = ['--passes', '9'];
		const commands = to_provenance_commands(results);
		assert.ok(!commands.some((command) => command.id === 'wasm'));
		const run = commands.find((command) => command.id === 'run')!;
		assert.strictEqual(run.command, 'npm run benchmark -- --passes 9');
		assert.strictEqual(run.runs, results.run.command);
	});
});

// The fixture's invented figures of the compiled mode run the way the mode does where
// no claim reads it: it ships the compiler, compiles as its schema is built, and holds
// the function made. Nothing here is measured
test('a library with no entry of a form has a cold start cell that says so, in every row of the form', () => {
	const results = load_fixture();
	const groups = to_coldstart_groups(results);
	const unbundled = groups.filter((group) => group.key.endsWith(':unbundled'));
	assert.isNotEmpty(unbundled);
	for (const group of unbundled) {
		for (const row of group.rows) {
			const entry = matrix_row_entry(row, 'arktype_aot');
			assert.strictEqual(entry.kind, 'none', row.key);
			assert.strictEqual(entry.kind === 'none' && entry.text, 'no equivalent', row.key);
			// every other library keeps its number
			assert.strictEqual(matrix_row_entry(row, 'arktype').kind, 'value', row.key);
		}
	}
	for (const group of groups.filter((g) => g.key.endsWith(':bundled'))) {
		for (const row of group.rows) {
			assert.strictEqual(matrix_row_entry(row, 'arktype_aot').kind, 'value', row.key);
		}
	}
});

describe("the fixture's invented figures of this library compiled", () => {
	const fixture = load_fixture();
	const of = <T>(libs: Record<string, T | undefined>): [T, T] => [
		libs.fuz_schema!,
		libs.fuz_schema_compiled!
	];
	test('ships more than the interpreter, on every scenario', () => {
		for (const row of to_measured(fixture, 'bundle').rows) {
			const [ours, compiled] = of(row.libs);
			assert.isAbove(compiled.gzip, ours.gzip, row.scenario);
		}
	});
	test('starts slower than the interpreter, at each stage to the first parse', () => {
		for (const row of to_measured(fixture, 'coldstart').rows) {
			const [ours, compiled] = of(row.libs);
			for (const stage of ['import', 'create', 'first_parse'] as const) {
				assert.isAbove(
					to_coldstart_figures(compiled).stages[stage].work_ms,
					to_coldstart_figures(ours).stages[stage].work_ms,
					`${row.scenario} ${row.form} ${stage}`
				);
			}
		}
	});
	test('holds and allocates more as its schema is built than the interpreter', () => {
		for (const row of to_measured(fixture, 'heap').rows) {
			const [ours, compiled] = of(row.libs);
			assert.isAbove(compiled.total_bytes, ours.total_bytes, row.scenario);
		}
		for (const row of to_measured(fixture, 'allocations').rows) {
			const [ours, compiled] = of(row.libs).map(to_allocation_figures);
			assert.isAbove(
				to_creation_figures(compiled!).bytes,
				to_creation_figures(ours!).bytes,
				row.scenario
			);
		}
	});
	test('costs the checker more than the interpreter', () => {
		const data = to_measured(fixture, 'types');
		assert.isAbove(
			data.modules.fuz_schema_compiled!.instantiations,
			data.modules.fuz_schema!.instantiations
		);
	});
});

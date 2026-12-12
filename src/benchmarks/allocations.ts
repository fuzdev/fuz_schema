/**
 * Allocation profile across libraries: heap bytes each allocates per parse
 * and per schema creation, plus warm creation time. See `measure.ts` for the
 * method and its limits.
 *
 * **A library is two processes a pass.** This script starts itself again for
 * each library, under `ALLOCATION_NODE_FLAGS`, twice, and each process imports
 * that library's scenario module and no other. In one process of every library,
 * Valibot's and Zod's `app` rows read a couple of kilobytes more than in a
 * process of their own, which loads no other library. Every scenario asked
 * for is measured in its library's process, in order, so a row's library code
 * has seen the scenarios before it and no other. Creation is timed after every
 * row's bytes are read. The two processes run the same calls in the same
 * order: the bytes of a parse are read from the first, and creation from the
 * second.
 *
 * **The whole is repeated in passes.** Which code the engine runs is settled
 * per process, not always the same way, so a row can read at one of a few
 * figures, each process at one of them. A pass starts every library's two
 * processes, `--processes` passes in all, and a figure is the median of its
 * passes beside the least and the most, as a timing's passes are pooled: the
 * range is what the figure was seen to move by. A library's processes are
 * spread through the run, so what the machine did for a while lands on one of
 * them and not on all.
 *
 * **Creation builds a definition of its own each time.** A row's creation
 * calls the scenario's factory by index, of the library's module in
 * `libs/distinct/`, with the next index each call, so no two builds are of
 * one definition, as no two schemas of an app are, see `distinct.ts` for what
 * that is and is not. A library that keeps the schema of a definition then
 * builds one each call and keeps each, so its process grows as it is
 * measured. A scenario with no object, `DISTINCT_UNVARIED`, builds its one
 * definition again and again. The second process runs under
 * `NO_COMPILATION_CACHE_FLAG` too, so a library that makes code per schema
 * compiles every build where two definitions give it one text, as those
 * scenarios' do. The first runs without it: a parse compiles nothing past its
 * warming, and the flag moved Zod's bytes a parse by up to about one percent,
 * which no figure of a parse is to carry. Each reads the figures of the other
 * too, and they are dropped, so neither process's history differs from the
 * other's but by the flag.
 *
 * **A library built ahead of time has no creation.** Its schemas are made as
 * the program is built and as its module loads, which a cold start pays, and
 * a running program builds none: its creation cells say so, `NO_CREATION`.
 *
 * **A library with no parse has no row.** `fuz_schema_aot` writes a guard
 * and no parse, and is started in no process: its cells say so.
 *
 * Usage (`npm run benchmark:allocations` passes the node flags it needs):
 *   npm run benchmark:allocations -- --lib fuz_schema --lib valibot --scenario union
 *
 * @module
 */

import { fileURLToPath } from 'node:url';

import {
	DataArg,
	LibNamesArg,
	ScenarioNamesArg,
	meta,
	parse_args,
	s,
	to_count_arg,
	write_benchmark_data
} from './args.ts';
import { LIB_NAMES, NO_CREATION, NO_PARSE, has_parse, type LibName } from './lib_names.ts';
import {
	build_libs,
	is_built_lib,
	to_distinct_source_url,
	to_lib_module_url
} from './built_libs.ts';
import { DISTINCT_UNVARIED, type DistinctModule } from './distinct.ts';
import { SCENARIOS, type ScenarioModule } from './scenarios.ts';
import { COMPARED_LIB_PACKAGES, format_benchmark_header } from './machine.ts';
import {
	ALLOCATION_NODE_FLAGS,
	format_bytes,
	format_number,
	format_table,
	measure_bytes,
	measure_ms,
	NO_COMPILATION_CACHE_FLAG,
	has_no_compilation_cache_flag,
	require_allocation_node_flags
} from './measure.ts';

const Args = s.object({
	_: s.with_default_fn(s.array(s.string), () => []),
	scenario: meta(s.optional(ScenarioNamesArg), {
		description: 'scenario names to run, defaulting to all'
	}),
	lib: meta(s.optional(LibNamesArg), { description: 'library names to run, defaulting to all' }),
	processes: meta(to_count_arg(3), {
		description:
			"fresh processes each library's figures are read in, for a parse and again for " +
			'creation, a figure the median of theirs'
	}),
	child: meta(s.optional(s.literals(['parse', 'create'])), {
		description:
			'measure the bytes of a parse, or creation, of the one library `--lib` names and print ' +
			'its rows as JSON: the processes this script starts for each library'
	}),
	data: DataArg
});

const args = parse_args(Args);

require_allocation_node_flags();

const scenarios = SCENARIOS.filter((s) => !args.scenario || args.scenario.includes(s.name));
const libs = LIB_NAMES.filter((name) => !args.lib || args.lib.includes(name));

/** What one library's process read of one scenario. */
interface AllocationRow {
	scenario: string;
	lib: LibName;
	valid_bytes: number;
	invalid_bytes: number;
	/** Heap bytes building a schema allocates, or null for a library that builds none as it runs. */
	create_bytes: number | null;
	create_ns: number | null;
}

// every scenario asked for, in this process's one library, every figure read
// whichever part the process is for
const measure_lib = async (lib: LibName): Promise<Array<AllocationRow>> => {
	const module: ScenarioModule = await import(to_lib_module_url(lib, 'scenarios'));
	const rows: Array<AllocationRow> = [];
	// a library built ahead of time builds no schema as the program runs
	const distinct: DistinctModule | null = is_built_lib(lib)
		? null
		: await import(to_distinct_source_url(lib));
	// what builds a schema, a row each, timed once every row's bytes are read: the
	// scenario's factory by index, given the next index each call
	const creates: Array<(() => unknown) | null> = [];
	for (const scenario of scenarios) {
		const factory = module[`scenario_${scenario.name}`];
		const run = factory();
		const { valid, invalid } = scenario;
		// reach optimized code before measuring
		for (let i = 0; i < 20_000; i++) {
			run(valid);
			run(invalid);
		}
		let create: (() => unknown) | null = null;
		if (distinct) {
			const by_index = distinct[`distinct_${scenario.name}`];
			let next = 0;
			create = () => by_index(next++);
			for (let i = 0; i < 50; i++) create();
		}
		rows.push({
			scenario: scenario.name,
			lib,
			valid_bytes: measure_bytes(() => run(valid)),
			invalid_bytes: measure_bytes(() => run(invalid)),
			create_bytes: create && measure_bytes(create),
			create_ns: create && 0
		});
		creates.push(create);
	}
	// Timed after every row's bytes, so the calls a timing makes are in no row's
	// history when its bytes are read.
	for (const [i, create] of creates.entries()) {
		if (create) rows[i]!.create_ns = measure_ms(create) * 1e6;
	}
	return rows;
};

if (args.child) {
	if (libs.length !== 1) throw new Error('--child measures one library, named by --lib');
	// creation pays every compile, and a parse runs as a consumer's does
	if (has_no_compilation_cache_flag() !== (args.child === 'create')) {
		throw new Error(
			`--child ${args.child} measures ${args.child === 'create' ? 'under' : 'without'} ` +
				`${NO_COMPILATION_CACHE_FLAG}, as the script starts it`
		);
	}
	const rows = await measure_lib(libs[0]!);
	process.stdout.write(JSON.stringify(rows) + '\n', (error) => process.exit(error ? 1 : 0));
} else {
	console.log(format_benchmark_header([...COMPARED_LIB_PACKAGES, 'rolldown']));
	// imported here, as the processes it starts measure in this module and load none of it
	const { start_child, to_child_env } = await import('./child.ts');
	const { format_spread, to_pooled_timing } = await import('./timing_passes.ts');
	// a built library's modules, before the processes that import them
	await build_libs();
	const script = fileURLToPath(import.meta.url);
	const scenario_args = scenarios.flatMap((scenario) => ['--scenario', scenario.name]);
	// each pass of processes, by library, a row a scenario of every figure
	const passes: Map<LibName, Array<Array<AllocationRow>>> = new Map();
	const measure_part = async (
		lib: LibName,
		part: 'parse' | 'create',
		pass: number
	): Promise<Array<AllocationRow>> => {
		const start = (): Promise<unknown> =>
			start_child(script, {
				flags: [
					...ALLOCATION_NODE_FLAGS.split(' '),
					...(part === 'create' ? [NO_COMPILATION_CACHE_FLAG] : [])
				],
				args: ['--child', part, '--lib', lib, ...scenario_args],
				env: to_child_env(process.env),
				label: `allocations, ${lib}, ${part}, pass ${pass + 1} of ${args.processes}`
			});
		// A process now and then has bytes that never settle, as Zod's invalid
		// `strict_nested` parse can read at several levels in one process, or a
		// collection in too many samples, so it gets one more process, as a process
		// of bytes does in `grade` and the timings. The creation it times is
		// started again with it, for its bytes and never for its time
		return (await start().catch((error: unknown) => {
			const lines = (error as Error).message.split('\n');
			const reason = lines.find((line) => line.startsWith('Error: '));
			console.error(
				`${lines[0]}${reason ? ` (${reason.slice('Error: '.length)})` : ''}: once more`
			);
			return start();
		})) as Array<AllocationRow>;
	};
	// a pass starts every library once, so a library's processes are spread through the
	// run; each process reads every figure, and only its part's are kept
	for (let pass = 0; pass < args.processes; pass++) {
		for (const lib of libs) {
			if (!has_parse(lib)) continue;
			const parsed = await measure_part(lib, 'parse', pass);
			const created = await measure_part(lib, 'create', pass);
			const of_lib = passes.get(lib) ?? [];
			of_lib.push(
				parsed.map((row, i) => {
					const { create_bytes, create_ns } = created[i]!;
					return { ...row, create_bytes, create_ns };
				})
			);
			passes.set(lib, of_lib);
		}
	}

	/** A figure of every pass: the median, the least, and the most, with the spread. */
	interface Pooled {
		median: number;
		min: number;
		max: number;
		/** Half the range as a share of the median, `NaN` of one pass or a median of zero. */
		spread: number;
	}
	const pool = (values: Array<number>): Pooled => {
		const { median, spread } = to_pooled_timing(values);
		const min = Math.min(...values);
		const max = Math.max(...values);
		// a range of nothing is no spread, whatever the median
		return { median, min, max, spread: values.length > 1 && min === max ? 0 : spread };
	};
	// the figures of a row of a library, or null for one that has no figure of it
	const to_pooled = (
		lib: LibName,
		scenario: string,
		figure: 'valid_bytes' | 'invalid_bytes' | 'create_bytes' | 'create_ns'
	): Pooled | null => {
		const values = passes
			.get(lib)!
			.map((rows) => rows.find((row) => row.scenario === scenario)![figure]);
		return values.some((value) => value === null) ? null : pool(values as Array<number>);
	};
	// as the timing tables print a spread; a median of zero that a process read past has no
	// share of it to spread by, so the most is printed
	const format_pooled_spread = (pooled: Pooled | null): string =>
		pooled === null
			? '-'
			: !Number.isNaN(pooled.spread) || pooled.max === pooled.min
				? format_spread(pooled.spread)
				: `to ${format_bytes(pooled.max)}`;

	const rows: Array<Array<string>> = [
		[
			'scenario',
			'lib',
			'valid B/parse',
			'spread',
			'invalid B/parse',
			'spread',
			'create B',
			'spread',
			'create ns',
			'spread'
		]
	];
	for (const scenario of scenarios) {
		for (const lib of libs) {
			if (!has_parse(lib)) {
				rows.push([scenario.name, lib, '-', '-', '-', '-', '-', '-', '-', '-']);
				continue;
			}
			const cells = (
				['valid_bytes', 'invalid_bytes', 'create_bytes', 'create_ns'] as const
			).flatMap((figure) => {
				const pooled = to_pooled(lib, scenario.name, figure);
				return [
					pooled === null
						? '-'
						: figure === 'create_ns'
							? format_number(pooled.median)
							: format_bytes(pooled.median),
					format_pooled_spread(pooled)
				];
			});
			rows.push([scenario.name, lib, ...cells]);
		}
	}
	console.log(
		'\nallocations: heap bytes per call, and warm creation time, each library in a process of its own,\n' +
			`the median of ${args.processes} ${args.processes === 1 ? 'pass' : 'passes'}, and its spread, half of what they range over\n`
	);
	console.log(format_table(rows, 2));
	console.log(
		"\n`create` builds a scenario's schema with one more optional key, named for the call, so each\n" +
			`is a definition of its own, as an app's schemas are, each process under ${NO_COMPILATION_CACHE_FLAG}.\n` +
			`${DISTINCT_UNVARIED.join(' and ')} have no object to add a key to, and build one definition again and again.` +
			(libs.some((lib) => has_parse(lib) && is_built_lib(lib))
				? `\nA library built ahead of time has no figure, \`-\`: ${NO_CREATION}.`
				: '')
	);

	if (libs.some((lib) => !has_parse(lib))) {
		console.log(
			'\n`fuz_schema_aot` is a guard `to_guard_source` wrote, and no parse: its rows are `-`.'
		);
	}

	if (args.data !== undefined) {
		// what the table above was printed from, unformatted
		const to_bytes = (pooled: Pooled): { bytes: number; min_bytes: number; max_bytes: number } => ({
			bytes: pooled.median,
			min_bytes: pooled.min,
			max_bytes: pooled.max
		});
		write_benchmark_data(args.data, 'allocations', {
			processes: args.processes,
			rows: scenarios.map((scenario) => ({
				scenario: scenario.name,
				libs: Object.fromEntries(
					libs.map((lib) => {
						if (!has_parse(lib)) return [lib, { none: 'no_equivalent' as const, why: NO_PARSE }];
						const create_bytes = to_pooled(lib, scenario.name, 'create_bytes');
						const create_ns = to_pooled(lib, scenario.name, 'create_ns');
						return [
							lib,
							{
								valid: to_bytes(to_pooled(lib, scenario.name, 'valid_bytes')!),
								invalid: to_bytes(to_pooled(lib, scenario.name, 'invalid_bytes')!),
								create:
									create_bytes === null || create_ns === null
										? { none: 'no_equivalent' as const, why: NO_CREATION }
										: {
												...to_bytes(create_bytes),
												ns: create_ns.median,
												min_ns: create_ns.min,
												max_ns: create_ns.max,
												spread: args.processes === 1 ? null : create_ns.spread
											}
							}
						];
					})
				)
			}))
		});
	}
}

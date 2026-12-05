/**
 * The rows of one library for `run.ts`, loaded by a process `timing_child.ts`
 * is: a row for each scenario on its valid input and on its invalid one, or,
 * in a process of guards, a row for each scenario's guard on its valid input,
 * or, in a process of issues, a row for each scenario's parse of its invalid
 * input with the issues read.
 *
 * The library's module is imported by name, and no other library's, so the
 * process holds one library. A built library's is the module `built_libs.ts`
 * built, which the script that started the process built first. A scenario's two rows share its schema, as a
 * consumer's valid and invalid inputs do, and each cycles through copies of
 * its input (`inputs.ts`). A process of guards, and one of issues, imports the
 * library's schemas module and not its scenario module.
 *
 * @module
 */

import { to_lib_module_url } from './built_libs.ts';
import { to_input_copies } from './inputs.ts';
import { SCENARIOS, type ScenarioModule, type ScenarioRunner } from './scenarios.ts';
import {
	to_scenario_guard,
	to_scenario_issues,
	type ScenarioSchemaModule
} from './scenario_schemas.ts';
import type { LoadTimingRows, TimingRow } from './timing_job.ts';

export const RUN_VALIDITIES = ['valid', 'invalid'] as const;
export type RunValidity = (typeof RUN_VALIDITIES)[number];

/** What a process of `run.ts` holds. */
export interface RunRowsOf {
	/** The basename of a module in `libs/`. */
	lib: string;
	/** The rows to build, every scenario's when left out. */
	rows?: Array<string>;
	/** Whether the process holds the guards, each on its scenario's valid input, and no parse. */
	guard?: boolean;
	/**
	 * Whether the process holds the parses whose issues are read, each on its
	 * scenario's invalid input, and nothing else.
	 */
	issues?: boolean;
}

export const to_run_row_name = (scenario: string, validity: RunValidity): string =>
	`${scenario}/${validity}`;

/** The row of a scenario's guard, on its valid input. */
export const to_guard_row_name = (scenario: string): string => `${scenario}/guard`;

/** The row of a scenario's parse of its invalid input with the issues read. */
export const to_issues_row_name = (scenario: string): string => `${scenario}/issues`;

// a row's call: `matches` on the next of the input's copies, and what it
// returns read, since a match is told from a miss by it
const to_row_run = (matches: ScenarioRunner, input: unknown): (() => unknown) => {
	const inputs = to_input_copies(input);
	const mask = inputs.length - 1;
	let at = 0;
	return () => {
		const given = inputs[(at = (at + 1) & mask)];
		return matches(given) ? given : undefined;
	};
};

export const load_rows: LoadTimingRows = async (of: RunRowsOf) => {
	if (of.issues) {
		const schemas: ScenarioSchemaModule = await import(to_lib_module_url(of.lib, 'schemas'));
		return SCENARIOS.filter(
			(scenario) => !of.rows || of.rows.includes(to_issues_row_name(scenario.name))
		).map((scenario): TimingRow => {
			const name = to_issues_row_name(scenario.name);
			const reads = to_scenario_issues(schemas, scenario);
			if (reads(scenario.valid) || !reads(scenario.invalid)) {
				throw new Error(`${name}: ${of.lib} gave the wrong verdict`);
			}
			return { name, run: to_row_run(reads, scenario.invalid) };
		});
	}
	if (of.guard) {
		const schemas: ScenarioSchemaModule = await import(to_lib_module_url(of.lib, 'schemas'));
		return SCENARIOS.filter(
			(scenario) => !of.rows || of.rows.includes(to_guard_row_name(scenario.name))
		).map((scenario): TimingRow => {
			const name = to_guard_row_name(scenario.name);
			const guard = to_scenario_guard(schemas, scenario);
			if (!guard(scenario.valid) || guard(scenario.invalid)) {
				throw new Error(`${name}: ${of.lib} gave the wrong verdict`);
			}
			return { name, run: to_row_run(guard, scenario.valid) };
		});
	}
	const module: ScenarioModule = await import(to_lib_module_url(of.lib, 'scenarios'));
	const rows: Array<TimingRow> = [];
	for (const scenario of SCENARIOS) {
		const validities = RUN_VALIDITIES.filter(
			(validity) => !of.rows || of.rows.includes(to_run_row_name(scenario.name, validity))
		);
		if (!validities.length) continue;
		const matches = module[`scenario_${scenario.name}`]();
		for (const validity of validities) {
			const name = to_run_row_name(scenario.name, validity);
			const input = scenario[validity];
			const expected = validity === 'valid';
			if (matches(input) !== expected) {
				throw new Error(`${name}: ${of.lib} returned ${!expected}`);
			}
			rows.push({ name, run: to_row_run(matches, input) });
		}
	}
	return rows;
};

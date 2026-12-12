import { describe, test, assert } from 'vitest';
import { fs } from '@fuzdev/gro/fs.ts';

import * as s from '#lib/schema.ts';
import { DIFFERENCES, SIDES, type ConformanceSidesRow } from './conformance_tables.ts';
import {
	CONFORMANCE_FLAVORS,
	CONFORMANCE_LIBS,
	type ConformanceFlavor,
	type ConformanceParsed
} from './conformance_adapters.ts';
import { render_parsed, render_value } from './conformance_test_helpers.ts';
import {
	classify_differential_case,
	format_differential_report,
	minimize_differential_case,
	run_differential,
	run_format_differential,
	type DifferentialReport,
	type DifferentialVerdict
} from './differential_classify.ts';
import {
	DIFFERENTIAL_KINDS,
	DIFFERENTIAL_SYMBOL,
	build_spec,
	create_differential_run,
	differential_error_line,
	gen_input,
	gen_root_spec,
	gen_spec,
	materialize_input,
	run_differential_case,
	show_input,
	show_spec,
	map_spec_children,
	spec_has_kind,
	value_in,
	type DifferentialInput,
	type DifferentialResults,
	type DifferentialSpec
} from './differential_generate.ts';
import {
	FORMAT_SPLIT_RECOGNIZERS,
	SPLIT_RECOGNIZERS,
	format_split_side,
	split_side
} from './differential_recognizers.ts';
import {
	DIFFERENTIAL_COUNT,
	DIFFERENTIAL_SEEDS,
	find_moved_differential_sides,
	format_differential_sides,
	measure_differential_sides,
	read_differential_sides,
	type DifferentialSides
} from './differential_sides.ts';
import {
	DIFFERENTIAL_RULES,
	DIFFERENTIAL_UNRULED,
	type DifferentialRuleName
} from './differential_rules.ts';
import { create_seeded_rng, type SeededRng } from './seeded_rng.ts';

// The differential at a fixed depth: the same seeds and counts on every run
// and in CI, so what passes here passes there. A deeper run, of any seed, is
// `npm run differential`.
const SEEDS = DIFFERENTIAL_SEEDS;
const COUNT = DIFFERENTIAL_COUNT;

// each seed is run once, for its findings and for the sides of its cases
const reports: Map<number, DifferentialReport> = new Map();
const report_of = (seed: number): DifferentialReport => {
	let report = reports.get(seed);
	if (!report)
		reports.set(seed, (report = run_differential({ seed, count: COUNT, minimize_limit: 5 })));
	return report;
};

describe('the differential', () => {
	for (const seed of SEEDS) {
		test(`seed ${seed}: no undeclared difference, no throw, no invariant broken`, () => {
			const report = report_of(seed);
			const { tally } = report;
			if (
				tally.undeclared ||
				tally.throws ||
				report.invariants.length ||
				report.formats.findings.length
			) {
				assert.fail(
					'\n' +
						format_differential_report(report) +
						'\n\nPaste each finding into CONFORMANCE_CASES, then conform, or declare the difference in DIFFERENCES and docs/design.md with a rule in DIFFERENTIAL_RULES.'
				);
			}
			assert.ok(tally.agree > COUNT / 2, 'most cases agree');
		}, 30_000);
	}

	// where zod and valibot disagree the tables hold the matrix's cases to a
	// side, and these, which have no rows, to the side each was last seen on
	test('differential_sides.json is the side of every case zod and valibot disagree on', async () => {
		const text = await read_differential_sides(await fs.open_dir(import.meta.dirname));
		const now = measure_differential_sides(new Map(SEEDS.map((seed) => [seed, report_of(seed)])));
		if (text === format_differential_sides(now)) return;
		const held: DifferentialSides | null = text === null ? null : JSON.parse(text);
		const moved = SEEDS.flatMap((seed) =>
			find_moved_differential_sides(report_of(seed), held?.seeds[seed]).map(
				(line) => `seed ${seed}, ${line}`
			)
		);
		const what = !held
			? 'there is no file'
			: held.count !== COUNT
				? `it is of ${held.count} cases a seed, and the test runs ${COUNT}`
				: moved.length
					? 'a case moved to another side, or gives another result with neither'
					: 'its text is not what is generated, though no case moved';
		assert.fail(
			`src/test/differential_sides.json is stale: ${what}. If the change is meant, run \`gro task --allow-write=src/test src/test/update_differential_sides.task.ts\` and read its diff\n` +
				moved.slice(0, 20).join('\n') +
				(moved.length > 20 ? `\nand ${moved.length - 20} more` : '')
		);
	}, 30_000);

	test('every rule is of a declared difference', () => {
		for (const rule of DIFFERENTIAL_RULES) {
			const difference = DIFFERENCES.find((d) => Object.hasOwn(d.rows, rule.row));
			assert.ok(difference, `${rule.name}: "${rule.row}" is no row of DIFFERENCES`);
			assert.strictEqual(difference.status, 'declared', rule.name);
		}
	});

	test('every declared difference has a rule, or a reason it has none', () => {
		const ruled = new Set([
			...DIFFERENTIAL_RULES.map((rule) => rule.row),
			...Object.keys(DIFFERENTIAL_UNRULED)
		]);
		for (const difference of DIFFERENCES) {
			if (difference.status !== 'declared') continue;
			assert.ok(
				Object.keys(difference.rows).some((row) => ruled.has(row)),
				`no rule for: ${difference.reason}`
			);
		}
		for (const row of Object.keys(DIFFERENTIAL_UNRULED)) {
			assert.ok(
				DIFFERENCES.some((d) => d.status === 'declared' && Object.hasOwn(d.rows, row)),
				`"${row}" in DIFFERENTIAL_UNRULED is no row of a declared difference`
			);
		}
	});

	test('every recognizer of a split is of a SIDES row and of a declared combination', () => {
		for (const entry of SPLIT_RECOGNIZERS) {
			const side = SIDES[entry.row];
			assert.ok(side, `"${entry.row}" is no row of SIDES`);
			assert.strictEqual(
				side.side === 'neither',
				!!entry.neither,
				`${entry.row}: a neither row, and only one, says what ours is held to`
			);
			assert.ok(
				DIFFERENCES.some(
					(d) => d.status === 'declared' && Object.hasOwn(d.rows, entry.combination)
				),
				`${entry.row}: "${entry.combination}" is no row of a declared difference`
			);
		}
	});

	test('every recognizer of a format is of a SIDES row of its format, and recognizes a string', () => {
		const report = run_format_differential(create_seeded_rng(1), 4000);
		assert.deepEqual(report.findings, []);
		for (const entry of FORMAT_SPLIT_RECOGNIZERS) {
			assert.ok(SIDES[entry.row], `"${entry.row}" is no row of SIDES`);
			assert.ok(entry.row.startsWith(entry.format + ', '), `"${entry.row}" is of ${entry.format}`);
			assert.ok(report.rows[entry.row], `"${entry.row}" recognizes no string drawn`);
		}
	});

	test('a recognizer of a format allows only the disagreement its SIDES row declares', () => {
		const run = create_differential_run();
		for (const entry of FORMAT_SPLIT_RECOGNIZERS) {
			const { zod, valibot } = SIDES[entry.row];
			const text = JSON.parse((zod.startsWith('ok ') ? zod : valibot).slice(3)) as string;
			const results = run_differential_case({ t: entry.format }, value_in(text), run);
			const split = format_split_side(entry.format, text, results.zod, results.valibot, run);
			assert.ok(
				split.kind === 'one' && split.rows.includes(entry.row),
				`"${entry.row}" recognizes ${text}`
			);
			assert.strictEqual(
				format_split_side(entry.format, text, results.valibot, results.zod, run).kind,
				'none',
				`"${entry.row}" allows ${text} only as it declares`
			);
		}
	});

	test('every kind is generated', () => {
		const rng = create_seeded_rng(1);
		const specs = Array.from({ length: 2000 }, () => gen_root_spec(rng));
		assert.deepEqual(
			DIFFERENTIAL_KINDS.filter(
				(kind) => kind !== 'object' && !specs.some((s) => spec_has_kind(s, kind))
			),
			[]
		);
	});
});

// a plain object input of own keys, with a prototype of `proto` keys or of
// `ConformancePoint`, and the symbol key where `symbol` is given
const obj = (
	own: Array<[string, DifferentialInput]> = [],
	{
		proto = [],
		base = 'plain',
		symbol = null
	}: {
		proto?: Array<[string, DifferentialInput]>;
		base?: 'plain' | 'class';
		symbol?: DifferentialInput | null;
	} = {}
): DifferentialInput => ({ t: 'obj', own, base, proto, hidden: [], symbol, frozen: false });
const v = (value: unknown): DifferentialInput => ({ t: 'v', v: value });
const arr = (items: Array<DifferentialInput>): DifferentialInput => ({
	t: 'arr',
	items,
	extra: [],
	sub: false
});
const check_true: DifferentialSpec = { t: 'check', fn: 'true' };
const to_t: DifferentialSpec = { t: 'transform', fn: 'to_T' };
const to_t_of_string: DifferentialSpec = { t: 'map', of: { t: 'string' }, fn: 'to_T' };
const loose = (entries: Array<[string, DifferentialSpec]>): DifferentialSpec => ({
	t: 'object',
	flavor: 'loose',
	entries
});
const strip = (entries: Array<[string, DifferentialSpec]>): DifferentialSpec => ({
	t: 'object',
	flavor: 'strip',
	entries
});

interface DifferentialPin {
	/** The entries of `SPLIT_RECOGNIZERS`, by row, without any of which the case is not declared. */
	recognizers: Array<ConformanceSidesRow>;
	/** The rules the case is credited to. */
	rules: Array<DifferentialRuleName>;
	spec: DifferentialSpec;
	input: DifferentialInput;
}

// a case declared through each entry of `SPLIT_RECOGNIZERS`, and through each
// rule of the splits, of the prototype, and of a symbol key, which the seeds
// above may never reach
const PINS: Array<DifferentialPin> = [
	{
		recognizers: ['unknown key named constructor / loose'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: loose([['a', check_true]]),
		input: obj([['constructor', v(1)]])
	},
	{
		recognizers: ['record, own key named prototype, wrong'],
		rules: ['prototype_ignored', 'split_on_a_side'],
		spec: { t: 'refine', of: { t: 'record', of: { t: 'string' } }, fn: 'false' },
		input: obj([['prototype', v(undefined)]], { base: 'class' })
	},
	{
		recognizers: ['unknown inherited key / loose'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: loose([['a', check_true]]),
		input: obj([], { proto: [['z', v('x')]] })
	},
	{
		recognizers: ['optional(default) entry, key undefined / *'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: strip([
			['a', { t: 'optional', of: { t: 'default', of: { t: 'string' }, v: 'x' } }],
			['b', check_true]
		]),
		input: obj()
	},
	{
		recognizers: ['default of undefined entry, key missing / *'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: strip([
			['a', check_true],
			['b', { t: 'default', of: { t: 'optional', of: { t: 'string' } }, v: undefined }]
		]),
		input: obj()
	},
	{
		recognizers: ['a default of a transform to undefined then a check, a value given'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: {
			t: 'rest',
			entries: [['a', check_true]],
			rest: { t: 'default', of: { t: 'transform', fn: 'to_undefined' }, v: 'x' }
		},
		input: obj([['z', v(1)]])
	},
	{
		recognizers: ['default of a wrong value entry, key missing / *'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: strip([
			['a', check_true],
			['z', { t: 'default', of: { t: 'map', of: { t: 'string' }, fn: 'to_T' }, v: 'x' }]
		]),
		input: obj()
	},
	{
		recognizers: ['default of undefined then a transform to "T" entry, key missing / *'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: strip([
			['a', check_true],
			[
				'b',
				{
					t: 'map',
					of: { t: 'default', of: { t: 'optional', of: { t: 'string' } }, v: undefined },
					fn: 'to_T'
				}
			]
		]),
		input: obj()
	},
	{
		recognizers: ['bare transform to "T" entry, key missing / *'],
		rules: ['prototype_ignored', 'split_on_a_side'],
		spec: {
			t: 'union',
			of: [
				{ t: 'rest', entries: [['a', { t: 'transform', fn: 'or_d' }]], rest: { t: 'string' } },
				{ t: 'string' }
			]
		},
		input: obj([], { proto: [['q', v(undefined)]] })
	},
	...(['union', 'nullable', 'lazy'] as const).map((kind): DifferentialPin => ({
		recognizers: [
			kind === 'union'
				? 'union[string, bare transform to "T"] entry, key missing / *'
				: `${kind}(bare transform to "T") entry, key missing / *`
		],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: {
			t: 'union',
			of: [
				{ t: 'string' },
				strip([
					['a', check_true],
					[
						'b',
						kind === 'union' ? { t: 'union', of: [{ t: 'string' }, to_t] } : { t: kind, of: to_t }
					]
				])
			]
		},
		input: obj()
	})),
	{
		recognizers: ['a check after an object of unknown then a check that fails, key missing'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: {
			t: 'refine',
			of: strip([
				['a', check_true],
				['b', { t: 'refine', of: { t: 'unknown' }, fn: 'false' }]
			]),
			fn: 'false'
		},
		input: obj()
	},
	{
		recognizers: ['a check after an object with an unknown key'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: {
			t: 'refine',
			of: { t: 'object', flavor: 'strict', entries: [['a', check_true]] },
			fn: 'false'
		},
		input: obj([['z', v(1)]])
	},
	{
		recognizers: ['loose, a default of a transform, an unknown key named constructor'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: loose([
			['a', check_true],
			['d', { t: 'default', of: { t: 'transform', fn: 'to_T' }, v: 'x' }]
		]),
		input: obj([['constructor', v(1)]])
	},
	{
		recognizers: ['loose, a default of undefined, an unknown key named constructor'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: loose([
			['a', check_true],
			['d', { t: 'default', of: { t: 'optional', of: { t: 'string' } }, v: undefined }]
		]),
		input: obj([['constructor', v(1)]])
	},
	{
		recognizers: ['a max_length after an array too long, an item wrong'],
		rules: ['too_long_zod_items'],
		spec: {
			t: 'max_length',
			of: {
				t: 'array',
				of: {
					t: 'record',
					of: { t: 'max_length', of: { t: 'array', of: { t: 'string' } }, n: 0 }
				}
			},
			n: 0
		},
		input: arr([obj([['prototype', arr([v(1)])]])])
	},
	{
		recognizers: ['max_length, a string of a surrogate pair', 'record, array'],
		rules: ['union_options_split'],
		spec: strip([
			['a', { t: 'string' }],
			[
				'b',
				{
					t: 'union',
					of: [
						{ t: 'array', of: { t: 'max_length', of: { t: 'string' }, n: 1 } },
						{ t: 'record', of: { t: 'string' } }
					]
				}
			]
		]),
		input: obj([['b', arr([v('\u{1F600}')])]])
	},
	{
		recognizers: ['default of a wrong value entry, key missing / *'],
		rules: ['symbol_ignored', 'split_on_a_side'],
		spec: {
			t: 'union',
			of: [{ t: 'string' }, { t: 'record', of: { t: 'default', of: { t: 'string' }, v: 1 } }]
		},
		input: obj([['k0', v(undefined)]], { symbol: v('x') })
	},
	// nested defaults of `undefined` beside a bare check, which valibot reads as
	// an optional of the schema past them
	{
		recognizers: ['default of undefined entry, key missing / *'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: strip([
			['a', { t: 'default', of: { t: 'default', of: { t: 'string' }, v: 'x' }, v: undefined }],
			['b', check_true]
		]),
		input: obj()
	},
	{
		recognizers: ['optional(string) then a transform to "T" entry, key missing / *'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: strip([
			['a', check_true],
			['b', { t: 'map', of: { t: 'optional', of: { t: 'string' } }, fn: 'to_T' }]
		]),
		input: obj()
	},
	{
		recognizers: [
			'a default of a wrong value entry and a default of undefined entry, keys missing / *'
		],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: {
			t: 'union',
			of: [
				{ t: 'string' },
				strip([
					['a', { t: 'default', of: { t: 'string' }, v: 1 }],
					['b', check_true],
					['d', { t: 'default', of: { t: 'string' }, v: undefined }]
				])
			]
		},
		input: obj()
	},
	{
		recognizers: ['number, Infinity'],
		rules: ['record_own_proto', 'split_on_a_side'],
		spec: {
			t: 'union',
			of: [
				{ t: 'record', of: { t: 'number' } },
				{ t: 'transform', fn: 'to_undefined' }
			]
		},
		input: obj([['__proto__', v(Infinity)]])
	},
	// a key outside the set of a keyed_record, which a bare check's key given
	// brings out beside it
	{
		recognizers: ['keyed_record of literals keys, a key outside'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: {
			t: 'union',
			of: [
				{ t: 'keyed_record', key: { t: 'literals', vs: ['k0', 'k1', 'z'] }, of: { t: 'string' } },
				strip([
					['a', { t: 'check', fn: 'is_string' }],
					['d', { t: 'min_length', of: { t: 'string' }, n: 0 }]
				])
			]
		},
		input: obj([['__proto__', v('x')]])
	},
	// an own `__proto__` key the first option's key refuses, so the union goes
	// on to an option whose copy drops it, where theirs take the renamed key
	// into that option's copy
	{
		recognizers: [],
		rules: ['record_own_proto'],
		spec: {
			t: 'union',
			of: [
				{
					t: 'keyed_record',
					key: { t: 'literals', vs: ['k0', 'k1', 'z'] },
					of: { t: 'transform', fn: 'to_null' }
				},
				{
					t: 'keyed_record',
					key: { t: 'literals', vs: ['k0', '__proto__', 'renamed__proto__'] },
					of: { t: 'record', of: { t: 'unknown' } }
				}
			]
		},
		input: obj([
			['k0', obj()],
			['__proto__', obj()]
		])
	},
	// a refused own `__proto__` key in a strict object with an unknown key, under a
	// check: the unknown key is ours too, and no step the key's failure stopped
	{
		recognizers: [],
		rules: ['record_own_proto'],
		spec: {
			t: 'refine',
			fn: 'true',
			of: {
				t: 'object',
				flavor: 'strict',
				entries: [
					['a', { t: 'bigint' }],
					[
						'b',
						{
							t: 'keyed_record',
							key: { t: 'literals', vs: ['k0', 'k1', 'z'] },
							of: { t: 'regex', of: { t: 'string' }, re: 'lower' }
						}
					]
				]
			}
		},
		input: obj([
			['b', obj([['__proto__', v('x')]])],
			['hasOwnProperty', v('x')]
		])
	},
	// and an infinity of a class instance given to a record, with a check after
	{
		recognizers: ['number, Infinity'],
		rules: ['prototype_ignored', 'split_on_a_side'],
		spec: { t: 'refine', of: { t: 'record', of: { t: 'number' } }, fn: 'false' },
		input: obj([['k', v(Infinity)]], { base: 'class' })
	},
	// and the same of an infinity that is an item of an array under the key
	{
		recognizers: ['number, Infinity'],
		rules: ['prototype_ignored', 'split_on_a_side'],
		spec: {
			t: 'refine',
			of: { t: 'record', of: { t: 'array', of: { t: 'number' } } },
			fn: 'false'
		},
		input: obj([['k0', arr([v(Infinity)])]], { base: 'class' })
	},
	// a pipe that starts with a transform, then a check that fails, beside a
	// bare check, after which zod runs a check, and valibot refuses the key
	{
		recognizers: ['transform to "T" then a transform entry, key missing / *'],
		rules: ['check_missing_key', 'split_on_a_side', 'pipe_stops'],
		spec: {
			t: 'refine',
			of: strip([
				['a', check_true],
				['b', { t: 'refine', of: { t: 'transform', fn: 'neg' }, fn: 'false' }]
			]),
			fn: 'false'
		},
		input: obj()
	},
	// a default an optional holds under a nullable, beside a bare check
	{
		recognizers: ['optional(default) entry, key undefined / *'],
		rules: ['check_missing_key', 'split_on_a_side'],
		spec: strip([
			['a', check_true],
			[
				'z',
				{
					t: 'optional',
					of: { t: 'nullable', of: { t: 'default', of: { t: 'string' }, v: 'x' } }
				}
			]
		]),
		input: obj()
	},
	// a key given only where its check takes it: the union beside the check
	// needs the key, as its `unknown` does
	{
		recognizers: [],
		rules: ['check_missing_key'],
		spec: strip([
			['a', check_true],
			['b', { t: 'union', of: [{ t: 'check', fn: 'is_string' }, { t: 'unknown' }] }]
		]),
		input: obj()
	},
	// a strict option that doesn't name the key and refuses the object without it
	{
		recognizers: [],
		rules: ['check_missing_key'],
		spec: {
			t: 'union',
			of: [
				{ t: 'object', flavor: 'strict', entries: [['x', { t: 'string' }]] },
				strip([['a', check_true]])
			]
		},
		input: obj()
	},
	// the options dropped of the union at the key given, and not of the one
	// beside it, whose check would take its value
	{
		recognizers: [],
		rules: ['check_missing_key', 'check_after_keyed_option'],
		spec: strip([
			['a', { t: 'union', of: [{ t: 'map', of: { t: 'unknown' }, fn: 'to_T' }, check_true] }],
			['b', { t: 'union', of: [{ t: 'unknown' }, { t: 'check', fn: 'is_string' }] }]
		]),
		input: obj([['b', v(undefined)]])
	},
	// the options dropped before the last that reaches a check, and not the first
	{
		recognizers: [],
		rules: ['check_missing_key', 'check_after_keyed_option'],
		spec: strip([
			[
				'a',
				{
					t: 'union',
					of: [
						{ t: 'check', fn: 'defined' },
						{ t: 'map', of: { t: 'unknown' }, fn: 'to_null' },
						check_true
					]
				}
			]
		]),
		input: obj()
	},
	// an own `__proto__` key renamed, which zod and valibot keep in their input
	// returned as it is
	{
		recognizers: [],
		rules: ['record_own_proto'],
		spec: {
			t: 'union',
			of: [
				{ t: 'record', of: { t: 'literals', vs: [0, true, undefined] } },
				{
					t: 'union',
					of: [{ t: 'unknown' }, { t: 'literals', vs: ['y', 1] }]
				}
			]
		},
		input: obj([['__proto__', v('x')]])
	},
	{
		recognizers: [],
		rules: ['record_own_proto'],
		spec: { t: 'union', of: [{ t: 'record', of: { t: 'string' } }, { t: 'unknown' }] },
		input: obj([['__proto__', v(undefined)]])
	},
	{
		recognizers: [],
		rules: ['too_long_zod_items'],
		spec: { t: 'max_length', of: { t: 'array', of: { t: 'number' } }, n: 1 },
		input: arr([v(Infinity), v(1)])
	},
	{
		recognizers: [],
		rules: ['constructor_valibot_verdict'],
		spec: {
			t: 'record',
			of: { t: 'record', of: { t: 'max_length', of: { t: 'string' }, n: 1 } }
		},
		input: obj([
			['a', v('x')],
			['z', obj([['prototype', v('\u{1F600}')]])]
		])
	}
];

// the verdict on a case with an entry of `SPLIT_RECOGNIZERS` recognizing
// nothing, put back after
const classify_without = (
	row: ConformanceSidesRow,
	spec: DifferentialSpec,
	input: DifferentialInput
): DifferentialVerdict => {
	const entry = SPLIT_RECOGNIZERS.find((e) => e.row === row);
	assert.ok(entry, `"${row}" is no entry of SPLIT_RECOGNIZERS`);
	const { at } = entry;
	entry.at = () => false;
	try {
		return classify_differential_case(spec, input);
	} finally {
		entry.at = at;
	}
};

describe('the differential pins', () => {
	for (const pin of PINS) {
		test(`${show_spec(pin.spec)} on ${show_input(pin.input)}`, () => {
			const verdict = classify_differential_case(pin.spec, pin.input);
			assert(verdict.kind === 'declared', `${verdict.kind}, not declared`);
			assert.deepEqual([...verdict.rules].sort(), [...pin.rules].sort());
			for (const row of pin.recognizers) {
				assert.notDeepEqual(
					classify_without(row, pin.spec, pin.input),
					verdict,
					`declared without "${row}"`
				);
			}
		});
	}

	// ours as though it wrote the symbol key into a copy, which `symbol_ignored`
	// takes away and is not what it is for
	test('a symbol key in a copy of ours is not taken away', () => {
		const spec: DifferentialSpec = {
			t: 'union',
			of: [{ t: 'record', of: { t: 'number' } }, strip([['a', to_t]])]
		};
		const input = obj([['a', v('x')]], { symbol: v('y') });
		const results = run_differential_case(spec, input);
		const ours = results.fuz_schema;
		assert(ours.ok && ours.value !== ours.input, 'ours copies');
		const value = { ...(ours.value as object), [DIFFERENTIAL_SYMBOL]: 'MUT' };
		const parsed: ConformanceParsed = { ok: true, value };
		const written = { ...ours, value, parsed, text: render_parsed(parsed) };
		assert.deepEqual(classify_differential_case(spec, input, results), { kind: 'agree' });
		assert.deepEqual(classify_differential_case(spec, input, { ...results, fuz_schema: written }), {
			kind: 'undeclared',
			split: null
		});
	});

	// ours as though it did what a relaxation's row doesn't say: each allows
	// only what ours does with the part of the input its row is of
	test('a relaxation of a missing key or of a hole reads what ours was given', () => {
		const with_value = (results: DifferentialResults, value: unknown): DifferentialResults => {
			const parsed: ConformanceParsed = { ok: true, value };
			return {
				...results,
				fuz_schema: { ...results.fuz_schema, ok: true, value, parsed, text: render_parsed(parsed) }
			};
		};
		// a hole kept after the first item that changed, where a copy writes it
		const holes: DifferentialSpec = { t: 'array', of: { t: 'optional', of: to_t_of_string } };
		const holed = arr([v('x'), null as unknown as DifferentialInput]);
		const hole_results = run_differential_case(holes, holed);
		// ours writes it as `undefined`, as the others do
		assert.strictEqual(classify_differential_case(holes, holed, hole_results).kind, 'agree');
		const kept = new Array(2);
		kept[0] = 'T';
		assert.deepEqual(classify_differential_case(holes, holed, with_value(hole_results, kept)), {
			kind: 'undeclared',
			split: null
		});
		// a key the input has left out, where the rows are of a missing key:
		// zod and valibot agree on each, so nothing but the rule explains ours
		for (const entry of [
			{ t: 'map', of: { t: 'default', of: { t: 'string' }, v: 'D' }, fn: 'to_undefined' },
			{ t: 'default_fn', of: { t: 'transform', fn: 'to_undefined' }, v: undefined }
		] as Array<DifferentialSpec>) {
			const spec = strip([['a', entry]]);
			const input = obj([['a', v('x')]]);
			const results = run_differential_case(spec, input);
			assert.strictEqual(results.zod.text, results.valibot.text, show_spec(spec));
			assert.deepEqual(
				classify_differential_case(spec, input, with_value(results, {})),
				{ kind: 'undeclared', split: null },
				show_spec(spec)
			);
		}
	});

	// each of these is a row of `SIDES` of its own, with a case of the matrix
	test('a recognizer claims no disagreement that is of another row', () => {
		const keys: DifferentialSpec = { t: 'literals', vs: ['k0', 'k1'] };
		const claimed = (spec: DifferentialSpec, input: DifferentialInput): string => {
			const results = run_differential_case(spec, input);
			assert.notStrictEqual(results.zod.text, results.valibot.text, show_spec(spec));
			const split = split_side(
				spec,
				input,
				results.zod,
				results.valibot,
				create_differential_run()
			);
			return split.kind === 'one' ? split.row : split.kind;
		};
		// a key outside a set of keys, at the key alone
		const of_numbers: DifferentialSpec = { t: 'keyed_record', key: keys, of: { t: 'number' } };
		assert.strictEqual(
			claimed(of_numbers, obj([['c', v(1)]])),
			'keyed_record of literals keys, a key outside'
		);
		// and not where the value under it is wrong too, which valibot reports
		// and ours, with neither, doesn't read
		const of_objects: DifferentialSpec = {
			t: 'keyed_record',
			key: keys,
			of: strip([['x', { t: 'string' }]])
		};
		assert.strictEqual(claimed(of_objects, obj([['c', obj([['x', v(1)]])]])), 'none');
		// an own key named `constructor` of a record, whose value is wrong
		const record: DifferentialSpec = { t: 'record', of: { t: 'number' } };
		assert.strictEqual(
			claimed(record, obj([['constructor', v('x')]])),
			'record, own key named prototype, wrong'
		);
		// and not of a `keyed_record` of a set of keys, where it is a key outside
		assert.strictEqual(claimed(of_numbers, obj([['constructor', v('x')]])), 'none');
		// but of one whose set has the key
		const named: DifferentialSpec = {
			t: 'keyed_record',
			key: { t: 'literals', vs: ['constructor', 'k1'] },
			of: { t: 'number' }
		};
		assert.strictEqual(
			claimed(named, obj([['constructor', v('x')]])),
			'record, own key named prototype, wrong'
		);
	});

	test('a walk of a schema reaches the key schema of a keyed_record', () => {
		const keyed: DifferentialSpec = {
			t: 'keyed_record',
			key: { t: 'regex', of: { t: 'string' }, re: 'lower' },
			of: { t: 'number' }
		};
		assert(spec_has_kind(keyed, 'regex'));
		assert(spec_has_kind(strip([['a', keyed]]), 'regex'));
		assert(!spec_has_kind(keyed, 'boolean'));
		// and a rewrite of its children gives one back with the key rewritten
		assert.deepEqual(
			map_spec_children(keyed, (child) => (child.t === 'regex' ? { t: 'string' } : child)),
			{ t: 'keyed_record', key: { t: 'string' }, of: { t: 'number' } }
		);
	});

	test('the minimizer ends on a finding that holds a format, at the smaller case', () => {
		for (const format of ['uuid', 'iso_datetime'] as const) {
			const spec = strip([
				['a', { t: format }],
				['b', { t: 'string' }]
			]);
			const input = obj([
				['a', v('x')],
				['b', v('y')]
			]);
			let checks = 0;
			const [minimized] = minimize_differential_case(
				spec,
				input,
				(candidate) => (checks++, spec_has_kind(candidate, format)),
				4000
			);
			assert.strictEqual(show_spec(minimized), format);
			// a candidate is taken once: with no weight for the kind each was
			// taken again and again, to the end of the budget
			assert.isBelow(checks, 100, format);
		}
	});

	test('every entry of SPLIT_RECOGNIZERS and every rule of a split, the prototype, or a symbol key has a pin', () => {
		const pinned = new Set(PINS.flatMap((pin) => pin.recognizers));
		assert.deepEqual(
			SPLIT_RECOGNIZERS.map((entry) => entry.row).filter((row) => !pinned.has(row)),
			[]
		);
		const credited = new Set(PINS.flatMap((pin) => pin.rules));
		const rules: Array<DifferentialRuleName> = [
			'split_on_a_side',
			'union_options_split',
			'too_long_zod_items',
			'constructor_valibot_verdict',
			'prototype_ignored',
			'symbol_ignored'
		];
		assert.deepEqual(
			rules.filter((rule) => !credited.has(rule)),
			[]
		);
	});
});

// `memo_union` against `union` on a family of its own, apart from the
// generator, whose schemas never hold one union twice and whose inputs never
// hold one object twice, so the memo never answers there:
// `N = lazy(() => U(options))`, each option an object whose recursive entry
// `x` comes before the `literal` tag `t` that tells the options apart, so a
// probed option walks the children before it fails, over inputs that are
// trees reusing nodes. `union` is exponential in the depth, which is capped.
const MEMO_SEEDS = [1, 2, 3];
const MEMO_COUNT = 1000;
const MEMO_DEPTH = 5;
const MEMO_TAGS = ['a', 'b', 'c', 1];

type MemoSlot = 'array' | 'self' | 'optional' | 'nullable' | 'record';
const MEMO_SLOTS: Array<MemoSlot> = ['array', 'array', 'self', 'optional', 'nullable', 'record'];

// an option: a schema of the generator, a leaf, or an object with the slot
// `x`, an entry `d` of the generator now and then, and the tag
type MemoOption =
	| { t: 'leaf'; spec: DifferentialSpec }
	| {
			t: 'node';
			flavor: ConformanceFlavor;
			slot: MemoSlot;
			d: DifferentialSpec | null;
			tag: string | number;
	  };

const gen_memo_options = (rng: SeededRng): Array<MemoOption> =>
	Array.from({ length: 2 + rng.int(2) }, (): MemoOption =>
		rng.chance(0.2)
			? { t: 'leaf', spec: gen_spec(rng, 1) }
			: {
					t: 'node',
					flavor: rng.pick(CONFORMANCE_FLAVORS),
					slot: rng.pick(MEMO_SLOTS),
					d: rng.chance(0.4) ? gen_spec(rng, 1) : null,
					tag: rng.pick(MEMO_TAGS)
				}
	);

// the schema, with each option's runs counted into `runs`
const build_memo_family = (
	options: Array<MemoOption>,
	union: (options: Array<s.AnySchema>) => s.AnySchema,
	runs: { count: number }
): s.AnySchema => {
	const l = CONFORMANCE_LIBS.fuz_schema;
	const N: s.AnySchema = s.lazy(() => inner);
	const slots: Record<MemoSlot, s.AnySchema> = {
		array: s.array(N),
		self: N,
		optional: s.optional(N),
		nullable: s.nullable(N),
		record: s.record(N)
	};
	// with the `length` of the option's `run`, so the union chooses the closure it would
	const counted = (o: s.AnySchema): s.AnySchema => ({
		kind: o.kind,
		def: o.def,
		run:
			o.run.length > 2
				? (value: unknown, ctx: s.SchemaContext, parent: any, key: any) => (
						runs.count++,
						o.run(value, ctx, parent, key)
					)
				: (value: unknown, ctx: s.SchemaContext) => (runs.count++, o.run(value, ctx))
	});
	const inner = union(
		options.map((o) =>
			counted(
				o.t === 'leaf'
					? build_spec(o.spec, l)
					: l[o.flavor]({
							x: slots[o.slot],
							...(o.d ? { d: build_spec(o.d, l) } : {}),
							t: s.literal(o.tag)
						})
			)
		)
	);
	return N;
};

// a tree of nodes, each now and then one made before, so the input is a DAG,
// and a tag now and then another option's, so an option fails after its walk
const gen_memo_input = (
	rng: SeededRng,
	options: Array<MemoOption>,
	depth: number,
	made: Array<unknown>
): unknown => {
	if (made.length && rng.chance(0.3)) return rng.pick(made);
	const o = rng.pick(options);
	if (o.t === 'leaf' || depth <= 0) {
		const leaves = options.flatMap((p) => (p.t === 'leaf' ? [p.spec] : []));
		const spec = o.t === 'leaf' ? o.spec : rng.pick([...leaves, { t: 'number' } as const]);
		return materialize_input(gen_input(rng, spec));
	}
	const child = (): unknown => gen_memo_input(rng, options, depth - 1, made);
	const x =
		o.slot === 'array'
			? Array.from({ length: rng.int(3) }, child)
			: o.slot === 'record'
				? Object.fromEntries(Array.from({ length: rng.int(3) }, (_, i) => ['k' + i, child()]))
				: rng.chance(0.15)
					? rng.pick([undefined, null])
					: child();
	const node: Record<string, unknown> = { x };
	if (o.d && rng.chance(0.8)) node.d = materialize_input(gen_input(rng, o.d));
	node.t = rng.chance(0.8) ? o.tag : rng.pick(MEMO_TAGS);
	made.push(node);
	return node;
};

const memo_result_text = (result: s.SchemaResult<unknown>): string =>
	result.ok
		? 'ok ' + render_value(result.value)
		: 'fail ' +
			JSON.stringify(result.issues, (_, x) =>
				typeof x === 'symbol' || typeof x === 'bigint' ? String(x) : x
			);

// the result of `parse`, and `is`, alone and under a `union` of one option,
// which probes it, of `parse` on the input twice, which probes neither, and
// of `parse` on the input twice where only the first is probed
const memo_family_texts = (schema: s.AnySchema, input: unknown): Array<string> =>
	[
		() => memo_result_text(s.parse(schema, input)),
		() => String(s.is(schema, input)),
		() => memo_result_text(s.parse(s.union([schema]), input)),
		() => String(s.is(s.union([schema]), input)),
		() => memo_result_text(s.parse(s.array(schema), [input, input])),
		() =>
			memo_result_text(
				s.parse(s.object({ a: s.union([schema]), b: schema }), { a: input, b: input })
			)
	].map((run) => {
		try {
			return run();
		} catch (error) {
			return 'threw ' + differential_error_line(error);
		}
	});

describe('memo_union on recursive unions over inputs that reuse nodes', () => {
	for (const seed of MEMO_SEEDS) {
		test(`seed ${seed}: gives what union gives, and answers from the memo`, () => {
			const rng = create_seeded_rng(seed);
			const union_runs = { count: 0 };
			const memo_runs = { count: 0 };
			for (let n = 0; n < MEMO_COUNT; n++) {
				const options = gen_memo_options(rng);
				const input = gen_memo_input(rng, options, MEMO_DEPTH, []);
				assert.deepEqual(
					memo_family_texts(build_memo_family(options, s.memo_union, memo_runs), input),
					memo_family_texts(build_memo_family(options, s.union, union_runs), input),
					`case ${n}`
				);
			}
			// the memo answered, where a union runs its options each time
			assert.isBelow(memo_runs.count, union_runs.count);
		});
	}
});

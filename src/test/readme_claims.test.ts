import { assert, describe, test } from 'vitest';

import {
	README_CLAIMS,
	README_CLAIMS_CLOSE,
	README_CLAIMS_ABOUT_EQUAL,
	README_CLAIMS_AOT_ABOUT_AS_FAST_OR_FASTER,
	README_CLAIMS_AOT_GROWS_LESS_THAN,
	README_CLAIMS_AOT_SUBJECT,
	README_CLAIMS_COMPILED_ABOUT_AS_FAST_OR_FASTER,
	README_CLAIMS_COMPILED_LIGHTER_THAN,
	README_CLAIMS_COMPILED_SUBJECT,
	README_CLAIMS_EVERY_OTHER,
	README_CLAIMS_COLDSTART_FORMS,
	README_CLAIMS_FASTER_ON_INVALID,
	README_CLAIMS_FASTER_WITH_ISSUES_READ,
	README_CLAIMS_GENERATORS,
	README_CLAIMS_IMPORTED_ABOUT_AS_FAST_AS,
	README_CLAIMS_IMPORTED_FASTER_THAN,
	README_CLAIMS_INTERPRETERS,
	README_CLAIMS_OPEN,
	README_CLAIMS_STARTS_QUICKER_THAN_COMPILED,
	README_CLAIMS_SUBJECT,
	check_readme_claim,
	check_readme_claims,
	find_readme_claims,
	to_claim_others,
	to_subject_modes
} from './readme_claims.ts';
import { HEAP_TOTAL_TOLERANCE_BYTES } from '#routes/docs/benchmarks/benchmark_sections.ts';
import type { BenchmarkResults } from '../benchmarks/results_schema.ts';
import { load_fixture, to_coldstart_figures, to_measured } from './results_test_helpers.ts';

/** A README that makes these claims, wrapped as a person would. */
const to_readme = (sentences: ReadonlyArray<string>): string =>
	[
		'# a library',
		'',
		'## Usage',
		'',
		'- a bullet that is no claim',
		'',
		'## Measurements',
		'',
		'Some words before the claims.',
		'',
		README_CLAIMS_OPEN,
		'',
		// a long bullet wraps onto indented lines
		...sentences.map((sentence) => `- ${sentence.replace(/(.{60,}?) /g, '$1\n  ')}`),
		'',
		README_CLAIMS_CLOSE,
		'',
		'- a caveat, which is outside the claims',
		'',
		'## Develop',
		''
	].join('\n');

const SENTENCES = README_CLAIMS.map((claim) => claim.sentence);

describe('find_readme_claims', () => {
	test('the bullets of the claims block, each on one line, and nothing outside it', () => {
		assert.deepStrictEqual(find_readme_claims(to_readme(SENTENCES)), SENTENCES);
	});

	test('the bullets of every block, in order, under any heading, and nothing between two', () => {
		const readme = [
			'# a library',
			'',
			README_CLAIMS_OPEN,
			'- one',
			README_CLAIMS_CLOSE,
			'',
			'### A heading of the section',
			'',
			'Words between two blocks.',
			'',
			'- a bullet between them, which is no claim',
			'',
			README_CLAIMS_OPEN,
			'',
			'- two,',
			'  wrapped',
			'- three',
			'',
			README_CLAIMS_CLOSE,
			'',
			// a block that never closes is none
			README_CLAIMS_OPEN,
			'- four',
			'',
			'## Develop',
			''
		].join('\n');
		assert.deepStrictEqual(find_readme_claims(`\n${readme}`), ['one', 'two, wrapped', 'three']);
	});

	test('a README with no block has none to find', () => {
		assert.strictEqual(find_readme_claims('# a library\n\n## Usage\n\n- a bullet\n'), null);
		assert.strictEqual(find_readme_claims(`\n${README_CLAIMS_OPEN}\n- never closed\n`), null);
	});
});

type RunRows = ReturnType<typeof to_measured<'run'>>['rows'];

// every timed row of an input, with one library's time made a multiple of this library's,
// or of the mode `subject` names
const scale_times = (
	results: BenchmarkResults,
	input: RunRows[number]['input'],
	lib: string,
	factor: number,
	subject: string = README_CLAIMS_SUBJECT
): void => {
	for (const row of to_measured(results, 'run').rows) {
		const ours = row.libs[subject]!;
		if (row.input !== input || 'none' in ours || 'none' in row.libs[lib]!) continue;
		row.libs[lib] = {
			...ours,
			ns: ours.ns * factor,
			batch_ns: ours.batch_ns * factor,
			min_ns: ours.min_ns * factor,
			max_ns: ours.max_ns * factor
		};
	}
};

const COMPILED = README_CLAIMS_COMPILED_SUBJECT;
const AOT = README_CLAIMS_AOT_SUBJECT;

/**
 * For each claim, a change to the results that it no longer survives, made
 * to one library it names: the claim must fail for every one of them.
 */
const FLIPS: Array<[starts: string, change: (results: BenchmarkResults, lib: string) => void]> = [
	// a bundle made a byte on one row, smaller than this library's
	[
		'**As it is imported:**',
		(results, lib) => (to_measured(results, 'bundle').rows[2]!.libs[lib]!.gzip = 1)
	],
	// a library said to be slower than the compiled mode, or about as fast, made twice as fast
	['**Compiled:**', (results, lib) => scale_times(results, 'guard', lib, 0.5, COMPILED)],
	// a guard alone made a byte on one row, for a library with no guard of its own too
	[
		'**Written ahead of time:**',
		(results, lib) =>
			(to_measured(results, 'bundle').guards!.rows[2]!.libs[lib] = {
				minified: 1,
				gzip: 1,
				brotli: 1
			})
	],
	// a library said to be faster than this one as it is imported made slower
	['**Behind, as it is imported:**', (results, lib) => scale_times(results, 'guard', lib, 3)],
	// one said to refuse invalid input faster made slower, and one said to be smaller made larger
	[
		'**Behind, compiled:**',
		(results, lib) => {
			if (README_CLAIMS_FASTER_ON_INVALID.includes(lib)) {
				scale_times(results, 'invalid', lib, 3, COMPILED);
			} else {
				const { all } = to_measured(results, 'bundle');
				all[lib]!.gzip = all[COMPILED]!.gzip + 1;
			}
		}
	]
];

// a cold start's first parse of a library, on the bundled row, made to take `work_ms`
const set_first_parse = (results: BenchmarkResults, lib: string, work_ms: number): void => {
	const row = to_measured(results, 'coldstart').rows.find((r) => r.form === 'bundled')!;
	to_coldstart_figures(row.libs[lib]).stages.first_parse.work_ms = work_ms;
};

// the memory a library holds on one row made `total_bytes`
const set_held = (results: BenchmarkResults, lib: string, total_bytes: number): void => {
	to_measured(results, 'heap').rows[1]!.libs[lib]!.total_bytes = total_bytes;
};

const held_of = (results: BenchmarkResults, lib: string): number =>
	to_measured(results, 'heap').rows[1]!.libs[lib]!.total_bytes;

type Part = [
	starts: string,
	part: string,
	libs: ReadonlyArray<string> | 'every library it names',
	change: (results: BenchmarkResults, lib: string) => void
];

/**
 * Each part of each claim, the libraries it is of, and a change to the
 * results that fails that part alone: a claim that stopped reading a part
 * fails here.
 */
const PARTS: Array<Part> = [
	[
		'**As it is imported:**',
		'cold start',
		'every library it names',
		(results, lib) => set_first_parse(results, lib, 0.01)
	],
	[
		'**As it is imported:**',
		'memory',
		'every library it names',
		(results, lib) => set_held(results, lib, 1)
	],
	...(['valid', 'guard', 'invalid'] as const).flatMap((input): Array<Part> => [
		[
			'**As it is imported:**',
			`faster on ${input}`,
			README_CLAIMS_IMPORTED_FASTER_THAN,
			(results, lib) => scale_times(results, input, lib, 0.5)
		],
		[
			'**As it is imported:**',
			`about as fast on ${input}`,
			README_CLAIMS_IMPORTED_ABOUT_AS_FAST_AS,
			(results, lib) => scale_times(results, input, lib, 3)
		]
	]),
	[
		'**Compiled:**',
		'bundle',
		README_CLAIMS_COMPILED_LIGHTER_THAN,
		(results, lib) => (to_measured(results, 'bundle').rows[2]!.libs[lib]!.gzip = 1)
	],
	[
		'**Compiled:**',
		'cold start',
		README_CLAIMS_COMPILED_LIGHTER_THAN,
		(results, lib) => set_first_parse(results, lib, 0.01)
	],
	[
		'**Compiled:**',
		'memory',
		README_CLAIMS_COMPILED_LIGHTER_THAN,
		(results, lib) => set_held(results, lib, 1)
	],
	[
		'**Compiled:**',
		'valid input',
		README_CLAIMS_GENERATORS,
		(results, lib) => scale_times(results, 'valid', lib, 0.5, COMPILED)
	],
	[
		'**Written ahead of time:**',
		'guard',
		'every library it names',
		(results, lib) => scale_times(results, 'guard', lib, 0.5, AOT)
	],
	[
		'**Behind, as it is imported:**',
		'valid input',
		README_CLAIMS_GENERATORS,
		(results, lib) => scale_times(results, 'valid', lib, 3)
	],
	[
		'**Behind, as it is imported:**',
		'invalid input',
		README_CLAIMS_FASTER_ON_INVALID,
		(results, lib) => scale_times(results, 'invalid', lib, 3)
	],
	[
		'**Behind, as it is imported:**',
		'issues read',
		README_CLAIMS_FASTER_WITH_ISSUES_READ,
		(results, lib) => scale_times(results, 'issues', lib, 3)
	],
	[
		'**Behind, compiled:**',
		'invalid input',
		README_CLAIMS_FASTER_ON_INVALID,
		(results, lib) => scale_times(results, 'invalid', lib, 3, COMPILED)
	],
	[
		'**Behind, compiled:**',
		'cold start',
		README_CLAIMS_STARTS_QUICKER_THAN_COMPILED,
		(results, lib) => set_first_parse(results, lib, 1000)
	],
	[
		'**Behind, compiled:**',
		'memory, of the library quicker to start',
		README_CLAIMS_STARTS_QUICKER_THAN_COMPILED,
		(results, lib) => set_held(results, lib, held_of(results, COMPILED) * 2)
	],
	[
		'**Behind, compiled:**',
		'bundle, of an interpreter',
		['valibot', 'valita'],
		(results, lib) => {
			const { all } = to_measured(results, 'bundle');
			all[lib]!.gzip = all[COMPILED]!.gzip + 1;
		}
	],
	[
		'**Behind, compiled:**',
		'memory, of an interpreter',
		['valibot', 'valita'],
		(results, lib) => set_held(results, lib, held_of(results, COMPILED) * 2)
	]
];

/**
 * What a sentence calls each library, most specific first: a name is taken
 * out of the sentence as it is found, so `Zod` alone is the package as it is
 * imported.
 */
const LIB_NAMES_IN_PROSE: Array<[RegExp, Array<string> | typeof README_CLAIMS_EVERY_OTHER]> = [
	[/the libraries compared|every library measured/, README_CLAIMS_EVERY_OTHER],
	[/Zod with its roots compiled|compiled Zod/, ['zod_compiled']],
	[/Zod Mini/, ['zod_mini']],
	[/Zod/, ['zod']],
	[/Valibot/, ['valibot']],
	[/Valita/, ['valita']],
	[/TypeBox/, ['typebox']],
	[/Sury/, ['sury']],
	[/[Pp]recompiled ArkType/, ['arktype_aot']],
	[/ArkType/, ['arktype']]
];

// the libraries a sentence names, read from its words alone
const find_named_libs = (sentence: string): Array<string> | typeof README_CLAIMS_EVERY_OTHER => {
	let rest = sentence;
	const named: Array<string> = [];
	for (const [matcher, libs] of LIB_NAMES_IN_PROSE) {
		if (!matcher.test(rest)) continue;
		if (libs === README_CLAIMS_EVERY_OTHER) return libs;
		named.push(...libs);
		rest = rest.replace(new RegExp(matcher, 'g'), '');
	}
	return named;
};

describe('the claims', () => {
	test('every one holds on the fixture, which is built to bear them out', () => {
		const results = load_fixture();
		for (const claim of README_CLAIMS) {
			assert.strictEqual(
				check_readme_claim(claim, results, to_claim_others(claim, results)),
				null,
				claim.sentence
			);
		}
		assert.deepStrictEqual(check_readme_claims(to_readme(SENTENCES), results), []);
	});

	test('no sentence states a figure, and no two are alike', () => {
		for (const sentence of SENTENCES) assert.notMatch(sentence, /\d/, sentence);
		assert.strictEqual(new Set(SENTENCES).size, SENTENCES.length);
	});

	test('each is checked against exactly the libraries its sentence names', () => {
		for (const claim of README_CLAIMS) {
			const named = find_named_libs(claim.sentence);
			assert.deepStrictEqual(
				typeof claim.others === 'string' ? claim.others : [...claim.others].sort(),
				typeof named === 'string' ? named : named.sort(),
				claim.sentence
			);
		}
		// the reading itself: plain Zod is not its modes, and a mode is not plain Zod
		assert.deepStrictEqual(find_named_libs('than Zod Mini or compiled Zod'), [
			'zod_compiled',
			'zod_mini'
		]);
		assert.deepStrictEqual(find_named_libs("than plain Zod's"), ['zod']);
		assert.deepStrictEqual(find_named_libs('Precompiled ArkType, and ArkType'), [
			'arktype_aot',
			'arktype'
		]);
	});

	// every claim against every library it names, each on a fixture of its own: more than a
	// test's default time when the whole suite runs beside it
	test('each has a change to the results that fails it, for every library it names', () => {
		assert.strictEqual(FLIPS.length, README_CLAIMS.length);
		for (const [starts, change] of FLIPS) {
			const claim = README_CLAIMS.find((c) => c.sentence.startsWith(starts));
			assert.ok(claim, starts);
			const others = to_claim_others(claim, load_fixture());
			assert.isAbove(others.length, 0, starts);
			for (const lib of others) {
				const results = load_fixture();
				change(results, lib);
				const failure = check_readme_claim(claim, results, others);
				assert.isString(failure, `${starts} ${lib}`);
				assert.include(failure, lib, starts);
				const problems = check_readme_claims(to_readme(SENTENCES), results);
				assert.ok(
					problems.some(
						(problem) =>
							problem.includes('the results no longer bear out') && problem.includes(claim.sentence)
					),
					`${starts} ${lib}: ${problems.join('\n')}`
				);
			}
		}
	}, 30_000);

	test('each part of each claim fails alone, for every library it is of', () => {
		const starts_of = new Set(PARTS.map(([starts]) => starts));
		// every claim has its parts here
		assert.deepStrictEqual([...starts_of].sort(), FLIPS.map(([starts]) => starts).sort());
		for (const [starts, part, libs, change] of PARTS) {
			const claim = README_CLAIMS.find((c) => c.sentence.startsWith(starts))!;
			const others = to_claim_others(claim, load_fixture());
			const of = libs === 'every library it names' ? others : libs;
			assert.isAbove(of.length, 0, `${starts} ${part}`);
			for (const lib of of) {
				assert.include(others, lib, `${starts} ${part}`);
				const results = load_fixture();
				change(results, lib);
				const failure = check_readme_claim(claim, results, others);
				assert.isString(failure, `${starts} ${part} ${lib}`);
				assert.include(failure, lib, `${starts} ${part}`);
			}
		}
	}, 30_000);

	test('a claim of one mode is never against another', () => {
		const results = load_fixture();
		const modes = [README_CLAIMS_SUBJECT, COMPILED, AOT];
		for (const claim of README_CLAIMS) {
			const others = to_claim_others(claim, results);
			for (const mode of modes) assert.notInclude(others, mode, claim.sentence);
			// a sentence that opens on the mode is of it
			if (/^\*\*(Compiled|Behind, compiled):\*\*/.test(claim.sentence)) {
				assert.strictEqual(claim.subject, COMPILED, claim.sentence);
			} else if (claim.sentence.startsWith('**Written ahead of time')) {
				assert.strictEqual(claim.subject, AOT, claim.sentence);
			} else {
				assert.strictEqual(claim.subject, undefined, claim.sentence);
			}
		}
		const claim = README_CLAIMS.find((c) => c.sentence.startsWith('**Compiled:**'))!;
		const others = to_claim_others(claim, results);
		// this library as it is imported made faster than the compiled mode changes nothing
		scale_times(results, 'guard', README_CLAIMS_SUBJECT, 0.1, COMPILED);
		assert.strictEqual(check_readme_claim(claim, results, others), null);
	});

	test('a claim of the compiled mode reads the mode, and not the library as it is imported', () => {
		const scale_mode = (results: BenchmarkResults, input: string, factor: number): void => {
			for (const row of to_measured(results, 'run').rows) {
				const ours = row.libs[COMPILED]!;
				if (row.input !== input || 'none' in ours) continue;
				row.libs[COMPILED] = {
					...ours,
					ns: ours.ns * factor,
					batch_ns: ours.batch_ns * factor,
					min_ns: ours.min_ns * factor,
					max_ns: ours.max_ns * factor
				};
			}
		};
		const find = (starts: string) => README_CLAIMS.find((c) => c.sentence.startsWith(starts))!;
		// the mode alone made slower than every library as a guard
		const slower = load_fixture();
		scale_mode(slower, 'guard', 20);
		const compiled = find('**Compiled:**');
		assert.include(check_readme_claim(compiled, slower), 'on guard rows');
		// and the claims of the library as it is imported still hold
		for (const starts of ['**As it is imported:**', '**Behind, as it is imported:**']) {
			assert.strictEqual(check_readme_claim(find(starts), slower), null, starts);
		}
		// the mode alone made faster than TypeBox's check fails what is said of TypeBox against it
		const faster = load_fixture();
		scale_mode(faster, 'invalid', 0.01);
		assert.include(
			check_readme_claim(find('**Behind, compiled:**'), faster),
			'as a geometric mean'
		);
		assert.strictEqual(check_readme_claim(find('**Behind, as it is imported:**'), faster), null);
		// a predicate is handed the mode its claim names, and reads no other
		for (const claim of README_CLAIMS) {
			const results = load_fixture();
			const others = to_claim_others(claim, results);
			assert.strictEqual(
				claim.check(results, others, claim.subject ?? README_CLAIMS_SUBJECT),
				null,
				claim.sentence
			);
		}
	});

	test("the written guards' growth is read, and a library with no guard by its parse", () => {
		const claim = README_CLAIMS.find((c) => c.sentence.startsWith('**Written ahead of time:**'))!;
		const others = to_claim_others(claim, load_fixture());
		// a library with no guard of its own is read by its parse's bundle
		const parse = load_fixture();
		assert.ok('none' in to_measured(parse, 'bundle').guards!.all.valita!);
		to_measured(parse, 'bundle').rows[1]!.libs.valita!.gzip = 1;
		assert.include(check_readme_claim(claim, parse, others), 'valita');
		// the schemas of the last scenario made to add more to a library's guards than to the
		// written guards, and a library with no guard by its parse's growth
		assert.deepStrictEqual(README_CLAIMS_AOT_GROWS_LESS_THAN, ['arktype_aot']);
		for (const lib of others) {
			const results = load_fixture();
			const bundle = to_measured(results, 'bundle');
			const guards = bundle.guards!.growth!.rows;
			const added_to = (lib: string) => {
				const last = guards.at(-1)!.libs[lib]!;
				return 'gzip' in last ? guards : bundle.growth!.rows;
			};
			const ours = added_to(AOT);
			const added =
				(ours.at(-1)!.libs[AOT] as { gzip: number }).gzip -
				(ours.at(-2)!.libs[AOT] as { gzip: number }).gzip;
			const rows = added_to(lib);
			const last = rows.at(-1)!.libs[lib] as { gzip: number };
			const before = (rows.at(-2)!.libs[lib] as { gzip: number }).gzip;
			// one that grows by more made to grow by less, and the rest by more
			last.gzip = README_CLAIMS_AOT_GROWS_LESS_THAN.includes(lib)
				? before + added - 1
				: before + added + 1;
			assert.include(check_readme_claim(claim, results, others), `to ${lib}'s`, lib);
		}
		// a file with no growth of guards
		const none = load_fixture();
		delete to_measured(none, 'bundle').guards!.growth;
		assert.include(check_readme_claim(claim, none, others), 'no growth of a bundle of guards');
	});

	test('about as fast or faster holds inside the margin and on the faster side, and fails past it', () => {
		for (const [starts, subject, inputs, libs] of [
			['**Written ahead of time:**', AOT, ['guard'], README_CLAIMS_AOT_ABOUT_AS_FAST_OR_FASTER],
			[
				'**Compiled:**',
				COMPILED,
				['valid', 'guard'],
				README_CLAIMS_COMPILED_ABOUT_AS_FAST_OR_FASTER
			]
		] as const) {
			const claim = README_CLAIMS.find((c) => c.sentence.startsWith(starts))!;
			const others = to_claim_others(claim, load_fixture());
			for (const input of inputs) {
				for (const lib of others) {
					const about_or_faster = libs.includes(lib);
					// a little faster than the mode, inside about equal: enough to fail a claim of
					// faster, and not one of about as fast or faster
					const near = load_fixture();
					scale_times(near, input, lib, 1 / 1.15, subject);
					const near_failure = check_readme_claim(claim, near, others);
					if (about_or_faster) assert.strictEqual(near_failure, null, `${starts} ${lib} ${input}`);
					else assert.include(near_failure, lib, `${starts} ${input}`);
					// faster past about equal, which fails about as fast or faster too
					const past = load_fixture();
					scale_times(past, input, lib, 1 / (README_CLAIMS_ABOUT_EQUAL * 1.1), subject);
					assert.include(check_readme_claim(claim, past, others), lib, `${starts} ${lib} ${input}`);
					// and far slower bears out either
					const behind = load_fixture();
					scale_times(behind, input, lib, 3, subject);
					assert.strictEqual(check_readme_claim(claim, behind, others), null, `${starts} ${lib}`);
				}
			}
		}
	}, 30_000);

	test('each tier holds the libraries of its kind, and every library of the roster is in one', () => {
		const results = load_fixture();
		// this library's modes are no other library, and in no tier
		const modes = to_subject_modes(results);
		assert.deepStrictEqual(modes, ['fuz_schema', 'fuz_schema_compiled', 'fuz_schema_aot']);
		const roster = results.meta.libs.map((lib) => lib.id).filter((id) => !modes.includes(id));
		assert.deepStrictEqual(
			[...README_CLAIMS_INTERPRETERS, ...README_CLAIMS_GENERATORS].sort(),
			[...roster].sort()
		);
		// a library in neither fails a README, whatever it claims
		results.meta.libs.push({ ...results.meta.libs.at(-1)!, id: 'another', package: 'another' });
		// ahead of what the claims of every library then say of it, having no figure of it
		const problems = check_readme_claims(to_readme(SENTENCES), results);
		assert.include(problems[0], 'another, which is in neither tier');
	});

	test('two libraries called about equal are within the margin either way, and fail the claim past it', () => {
		const claim = README_CLAIMS.find((c) => c.sentence.startsWith('**As it is imported:**'))!;
		const inside = README_CLAIMS_ABOUT_EQUAL * 0.98;
		const outside = README_CLAIMS_ABOUT_EQUAL * 1.05;
		for (const lib of README_CLAIMS_IMPORTED_ABOUT_AS_FAST_AS) {
			for (const input of ['valid', 'invalid', 'guard'] as const) {
				// just inside the margin, behind and ahead, bears it out, whichever is the faster
				for (const factor of [inside, 1 / inside]) {
					const results = load_fixture();
					scale_times(results, input, lib, factor);
					assert.strictEqual(check_readme_claim(claim, results), null, `${lib} ${input} ${factor}`);
				}
				// and just past it, either way, does not
				for (const factor of [outside, 1 / outside]) {
					const results = load_fixture();
					scale_times(results, input, lib, factor);
					assert.include(
						check_readme_claim(claim, results),
						'the two are not about equal',
						`${lib} ${input} ${factor}`
					);
				}
			}
		}
	});

	test('a library the predicate is not given is one the results are not asked about', () => {
		// what dropping a library from a claim does, which the test of names above refuses
		const claim = README_CLAIMS.find((c) =>
			c.sentence.startsWith('**Behind, as it is imported:**')
		)!;
		const results = load_fixture();
		FLIPS.find(([starts]) => starts === '**Behind, as it is imported:**')![1](results, 'sury');
		assert.isString(check_readme_claim(claim, results, to_claim_others(claim, results)));
		assert.strictEqual(
			check_readme_claim(
				claim,
				results,
				to_claim_others(claim, results).filter((lib) => lib !== 'sury')
			),
			null
		);
	});

	test("two means inside each other's bands bear out neither direction", () => {
		const claim = README_CLAIMS.find((c) =>
			c.sentence.startsWith('**Behind, as it is imported:**')
		)!;
		const results = load_fixture();
		// TypeBox a little faster as a mean, with passes that range past this library's
		for (const row of to_measured(results, 'run').rows) {
			const ours = row.libs[README_CLAIMS_SUBJECT]!;
			if (row.input !== 'guard' || 'none' in ours) continue;
			row.libs.typebox = {
				...ours,
				ns: ours.ns * 0.9,
				min_ns: ours.ns * 0.7,
				max_ns: ours.ns * 1.2,
				spread: 0.25
			};
		}
		const failure = check_readme_claim(claim, results, ['typebox']);
		assert.isString(failure);
		assert.include(failure, "inside each other's bands");
	});

	test('a cold start inside the two bands is not less time', () => {
		const claim = README_CLAIMS.find((c) => c.sentence.startsWith('**As it is imported:**'))!;
		const results = load_fixture();
		const row = to_measured(results, 'coldstart').rows.find((r) => r.form === 'bundled')!;
		const ours = to_coldstart_figures(row.libs[README_CLAIMS_SUBJECT]).stages.first_parse;
		// slower by less than half of each band
		to_coldstart_figures(row.libs.typebox).stages.first_parse = {
			work_ms: ours.work_ms + 0.2,
			band_ms: 0.5
		};
		const failure = check_readme_claim(claim, results, ['typebox']);
		assert.isString(failure);
		assert.include(failure, 'inside what the two range over');
		// and with a band that narrow again, it is
		to_coldstart_figures(row.libs.typebox).stages.first_parse.band_ms = 0.05;
		assert.strictEqual(check_readme_claim(claim, results, ['typebox']), null);
	});

	test('the claims that TypeBox refuses invalid input faster are means, the other way round', () => {
		for (const [starts, subject] of [
			['**Behind, as it is imported:**', README_CLAIMS_SUBJECT],
			['**Behind, compiled:**', COMPILED]
		] as const) {
			const claim = README_CLAIMS.find((c) => c.sentence.startsWith(starts))!;
			const results = load_fixture();
			// the fixture's TypeBox is the faster on every row, which the row rule would refuse
			assert.strictEqual(check_readme_claim(claim, results, ['typebox']), null, starts);
			scale_times(results, 'invalid', 'typebox', 3, subject);
			const failure = check_readme_claim(claim, results, ['typebox']);
			assert.isString(failure, starts);
			assert.include(failure, 'as a geometric mean', starts);
		}
	});

	test('a mean that is about equal bears out no direction, however narrow its bands', () => {
		const inside = README_CLAIMS_ABOUT_EQUAL * 0.98;
		const outside = README_CLAIMS_ABOUT_EQUAL * 1.05;
		for (const [starts, lib, input, subject, slower] of [
			['**As it is imported:**', 'valibot', 'valid', README_CLAIMS_SUBJECT, true],
			['**Compiled:**', 'typebox', 'guard', COMPILED, true],
			['**Behind, as it is imported:**', 'typebox', 'invalid', README_CLAIMS_SUBJECT, false]
		] as const) {
			const claim = README_CLAIMS.find((c) => c.sentence.startsWith(starts))!;
			// the library the way the sentence says, and just inside the margin
			const close = load_fixture();
			scale_times(close, input, lib, slower ? inside : 1 / inside, subject);
			assert.include(check_readme_claim(claim, close, [lib]), 'the two are about equal', starts);
			// and just past it
			const apart = load_fixture();
			scale_times(apart, input, lib, slower ? outside : 1 / outside, subject);
			assert.strictEqual(check_readme_claim(claim, apart, [lib]), null, starts);
		}
	});

	test('the cold start claims read the hundredth parse', () => {
		const claim = README_CLAIMS.find((c) => c.sentence.startsWith('**As it is imported:**'))!;
		const results = load_fixture();
		const row = to_measured(results, 'coldstart').rows.find((r) => r.form === 'bundled')!;
		to_coldstart_figures(row.libs.valibot).stages.parse_100.work_ms = 0.01;
		assert.include(check_readme_claim(claim, results, ['valibot']), 'valibot');
	});

	test('retained memory is the least only by more than what a total repeats to', () => {
		const claim = README_CLAIMS.find((c) => c.sentence.startsWith('**As it is imported:**'))!;
		const results = load_fixture();
		const row = to_measured(results, 'heap').rows[0]!;
		const ours = row.libs[README_CLAIMS_SUBJECT]!.total_bytes;
		// more held than this library, by less than the two tolerances together
		row.libs.valibot!.total_bytes = ours + 2 * HEAP_TOTAL_TOLERANCE_BYTES - 100;
		const failure = check_readme_claim(claim, results, ['valibot']);
		assert.isString(failure);
		assert.include(failure, 'inside what the two range over');
		// and by more than them, it is the least
		row.libs.valibot!.total_bytes = ours + 2 * HEAP_TOTAL_TOLERANCE_BYTES + 100;
		assert.strictEqual(check_readme_claim(claim, results, ['valibot']), null);
	});

	test('the cold start claim is of both forms of entry, and fails on a file with one', () => {
		const claim = README_CLAIMS.find((c) => c.sentence.startsWith('**As it is imported:**'))!;
		for (const form of README_CLAIMS_COLDSTART_FORMS) {
			// a library ahead in one form alone fails it
			const results = load_fixture();
			const row = to_measured(results, 'coldstart').rows.find((r) => r.form === form)!;
			to_coldstart_figures(row.libs.valibot).stages.first_parse.work_ms = 0.01;
			assert.include(check_readme_claim(claim, results, ['valibot']), 'valibot', form);
			// and so does a file that measured only the other
			const one = load_fixture();
			const data = to_measured(one, 'coldstart');
			data.rows = data.rows.filter((r) => r.form !== form);
			assert.include(check_readme_claim(claim, one, ['valibot']), `an entry that is ${form}`);
		}
	});

	test('a row a library has no figure of is not compared, and one with none at all fails', () => {
		const claim = README_CLAIMS.find((c) => c.sentence.startsWith('**Compiled:**'))!;
		const results = load_fixture();
		const rows = to_measured(results, 'run').rows.filter((row) => row.input === 'valid');
		// the fixture has one such row already, and the claim holds over it
		assert.ok(rows.some((row) => 'none' in row.libs.zod_compiled!));
		assert.strictEqual(check_readme_claim(claim, results, ['zod_compiled']), null);
		for (const row of rows) row.libs.zod_compiled = { none: 'uncompiled', why: null };
		assert.include(check_readme_claim(claim, results, ['zod_compiled']), 'zod_compiled');
	});

	test('a section the file did not measure fails the claims that read it', () => {
		const results = load_fixture();
		results.run = { status: 'skipped', reason: 'left out' };
		const problems = check_readme_claims(to_readme(SENTENCES), results);
		// every claim reads a time
		assert.lengthOf(problems, README_CLAIMS.length);
		for (const problem of problems) assert.match(problem, /the file has no \w+ parse times/);
	});
});

describe('check_readme_claims', () => {
	const results = load_fixture();

	test('a README with no claims block fails, and says what it looks for', () => {
		const problems = check_readme_claims('# a library\n', results);
		assert.lengthOf(problems, 1);
		assert.include(problems[0], README_CLAIMS_OPEN);
	});

	test('a claim in the README with no row fails', () => {
		const problems = check_readme_claims(
			to_readme([...SENTENCES, '**Speed:** the fastest of them all.']),
			results
		);
		assert.lengthOf(problems, 1);
		assert.include(problems[0], 'no row of README_CLAIMS holds it');
	});

	test('a row whose sentence is gone from the README fails, and so does one reworded', () => {
		const gone = check_readme_claims(to_readme(SENTENCES.slice(1)), results);
		assert.lengthOf(gone, 1);
		assert.include(gone[0], 'the README no longer says it');
		const reworded = check_readme_claims(
			to_readme([SENTENCES[0]!.replace('smallest', 'tiniest'), ...SENTENCES.slice(1)]),
			results
		);
		// the new wording has no row, and the row's own is gone
		assert.lengthOf(reworded, 2);
	});

	test('a claim that states a figure fails, row or no row', () => {
		const claims = [
			{ sentence: '**Size:** about 0.84x of the next.', others: [], check: () => null }
		];
		const problems = check_readme_claims(to_readme([claims[0]!.sentence]), results, claims);
		assert.lengthOf(problems, 1);
		assert.include(problems[0], 'states a figure');
	});
});

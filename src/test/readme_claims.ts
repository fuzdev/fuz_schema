/**
 * The comparative claims the README makes, in its opening, each the
 * exact sentence the README says and a predicate over a results file that
 * must hold for it to stay. `readme_claims.test.ts` holds the checker to the
 * fixture, and `readme_measurements.test.ts` holds the README itself to the
 * published run, so a sentence can't outlive the numbers it summarizes, and
 * the README carries no hand-copied timed figure. Only those tests read this
 * module: the site renders the file, and makes no claim of its own.
 *
 * In the README the claims are the bullets between a `README_CLAIMS_OPEN` and
 * the `README_CLAIMS_CLOSE` after it, of every such block. A bullet there
 * with no row here fails, and so does a row whose sentence is gone. Each says
 * much in one sentence: the benchmarks page has the figures, and a claim only
 * the direction they run.
 *
 * The claims are like for like. A library either interprets a schema or
 * compiles one to code, and this one does either: as it is imported it is
 * set against the libraries that interpret, `README_CLAIMS_INTERPRETERS`, and
 * with each schema compiled against those that compile one,
 * `README_CLAIMS_COMPILERS`. A claim whose `subject` is
 * `README_CLAIMS_COMPILED_SUBJECT` is of the compiled mode, one whose subject
 * is `README_CLAIMS_AOT_SUBJECT` of the guards `to_guard_source` writes ahead
 * of time, which have no parse, and any other of the library as it is
 * imported. No mode is set against another. The library as it is imported
 * holds its bundle, its cold start, and the memory it holds against every
 * library, whatever it does, and the written guards are set against every
 * library too. A claim each: what each mode is ahead on in its tier, what the
 * written guards are, and then where each mode is behind.
 *
 * A direction holds only outside what the numbers range over, by the rules
 * the benchmarks page marks a difference by, through the functions it draws
 * its tables with. Two times of a row differ when the gap is more than their
 * two spreads together and neither is at the call floor. Two geometric means
 * differ when their bands don't overlap, a mean's band running from the mean
 * of its rows' fastest passes to the mean of their slowest. Bytes retained
 * are compared with the tolerance the page gives them. Bundle bytes and
 * instantiations are exact, and compared as they are.
 *
 * A close call is not given a direction. Two libraries whose geometric means
 * are within `README_CLAIMS_ABOUT_EQUAL` of each other are called about
 * equal, whichever is ahead and whether or not their bands overlap: a gap
 * that small is one the next run can close or turn round, and a sentence that
 * named the faster would be rewritten at each.
 *
 * The rule is the page's and the rows are not always. A mean here is of two
 * libraries, over the rows both have a figure of, where a mean on the page is
 * of every library shown, over the rows they all have: a claim about Valibot
 * covers a scenario the page's mean leaves out for a library that has no
 * figure of it. So a claim and the page's mean can be of different rows, and
 * the sentence says which: "over the scenarios", or "over the scenarios each
 * has a figure of".
 *
 * @module
 */

import {
	matrix_row_entry,
	matrix_values_are_level,
	to_geomean_row,
	to_matrix_ratios,
	type MatrixGroup,
	type MatrixRow
} from '#routes/docs/benchmarks/benchmark_matrix.ts';
import {
	COLDSTART_SUMMARY_STAGE,
	to_coldstart_groups,
	to_heap_groups,
	to_section_data,
	to_time_groups,
	type TimeInput
} from '#routes/docs/benchmarks/benchmark_sections.ts';
import type { BenchmarkResults } from '../benchmarks/results_schema.ts';

/**
 * Whether the README carries its claims, and so
 * whether `readme_measurements.test.ts` holds it to the published run. While
 * it is `false` that test holds the README to having no claims block, so the
 * blocks and this can only change together: a README that gains one fails
 * until this is `true`, and from then a missing published run, a README with
 * no block, and a claim the results don't bear out each fail.
 */
export const README_CLAIMS_HELD = true;

/** The line that opens the README's claims: every bullet from it to `README_CLAIMS_CLOSE` is one. */
export const README_CLAIMS_OPEN =
	'<!-- claims: each bullet is held to results/latest.json by src/test/readme_measurements.test.ts -->';

/** The line that closes the README's claims. */
export const README_CLAIMS_CLOSE = '<!-- /claims -->';

/** The library every claim is about, as it is imported, but a claim of its compiled mode. */
export const README_CLAIMS_SUBJECT = 'fuz_schema';

/** The library's compiled mode, the subject of the claims that are not of the library as it is imported. */
export const README_CLAIMS_COMPILED_SUBJECT = 'fuz_schema_compiled';

/**
 * The library's AOT guards, written by `to_guard_source` as a build would, a guard
 * and no parse, the subject of the claims of those guards.
 */
export const README_CLAIMS_AOT_SUBJECT = 'fuz_schema_aot';

/**
 * The libraries that interpret a schema, which this library as it is imported
 * is set against. Zod as it is imported is among them, though it generates
 * code for an object schema where it may: it is what an import of it gives.
 */
export const README_CLAIMS_INTERPRETERS: ReadonlyArray<string> = [
	'valibot',
	'valita',
	'zod',
	'zod_mini'
];

/**
 * The libraries that compile a schema to code, as the program runs or ahead of
 * time, which this library's compiled mode is set against.
 */
export const README_CLAIMS_COMPILERS: ReadonlyArray<string> = [
	'zod_compiled',
	'typebox',
	'sury',
	'arktype',
	'arktype_aot'
];

const SUBJECT = README_CLAIMS_SUBJECT;

/**
 * What a claim that names "the libraries compared" is checked against: the
 * other libraries of the roster, this library's own modes left out. A mode of
 * this library, as `fuz_schema_compiled` is, is the entry the roster records
 * with this library's package, which a mode shares with its library: it is
 * this library and not one compared with it, so these claims never set the
 * two modes against each other.
 */
export const README_CLAIMS_EVERY_OTHER = 'every other';

/** A claim the README makes. */
export interface ReadmeClaim {
	/** The sentence, exactly as the README's bullet says it, without the bullet. */
	sentence: string;
	/**
	 * The mode of this library the sentence is of, by id:
	 * `README_CLAIMS_SUBJECT` when absent, the library as it is imported,
	 * `README_CLAIMS_COMPILED_SUBJECT`, or `README_CLAIMS_AOT_SUBJECT`. A
	 * sentence is of one mode, so a file that lacks a mode fails only the
	 * claims of it.
	 */
	subject?: string;
	/**
	 * The libraries the sentence compares this one with, by id, or
	 * `README_CLAIMS_EVERY_OTHER`. The predicate is given exactly these, so a
	 * library the sentence names is one the results are asked about.
	 */
	others: ReadonlyArray<string> | typeof README_CLAIMS_EVERY_OTHER;
	/**
	 * Whether the results bear the sentence out. Called through
	 * `check_readme_claim`, which hands it the claim's own subject, so a
	 * predicate reads the mode from what it is given and can't be of another.
	 *
	 * @param others - the libraries of `others`, by id
	 * @param subject - the mode of this library the sentence is of, by id
	 * @returns null when they do, and otherwise what they show instead
	 */
	check: (
		results: BenchmarkResults,
		others: ReadonlyArray<string>,
		subject: string
	) => string | null;
}

/**
 * The entries of a results file's roster that are this library, in any mode:
 * those of the package the roster records for it. Empty where the roster
 * lacks it.
 */
export const to_subject_modes = (results: BenchmarkResults): Array<string> => {
	const subject = results.meta.libs.find((lib) => lib.id === SUBJECT);
	if (!subject) return [];
	return results.meta.libs.filter((lib) => lib.package === subject.package).map((lib) => lib.id);
};

/**
 * The libraries a claim compares this one with, in a results file: those it
 * names, or for `README_CLAIMS_EVERY_OTHER` every entry of the roster that is
 * not this library in any of its modes.
 */
export const to_claim_others = (claim: ReadmeClaim, results: BenchmarkResults): Array<string> => {
	if (claim.others !== README_CLAIMS_EVERY_OTHER) return [...claim.others];
	const modes = to_subject_modes(results);
	return results.meta.libs
		.map((lib) => lib.id)
		.filter((id) => id !== SUBJECT && !modes.includes(id));
};

/**
 * Checks a claim against a results file, as of the mode the claim is of.
 *
 * @param others - the libraries to ask the results about, the claim's own by default
 * @returns null when the results bear the sentence out, and otherwise what they show instead
 */
export const check_readme_claim = (
	claim: ReadmeClaim,
	results: BenchmarkResults,
	others: ReadonlyArray<string> = to_claim_others(claim, results)
): string | null => claim.check(results, others, claim.subject ?? README_CLAIMS_SUBJECT);

// the rows of an input's parse times, as the page draws them, without its mean
const to_time_rows = (results: BenchmarkResults, input: TimeInput): Array<MatrixRow> | string => {
	const group = to_time_groups(results).find((g) => g.key === `time:${input}`);
	const rows = group?.rows.filter((row) => row.kind === 'cell') ?? [];
	return rows.length ? rows : `the file has no ${input} parse times`;
};

/**
 * Checks that this library is the faster of two on a row, by the rule a table
 * marks a difference by: the gap is more than the two spreads together, and
 * neither time is at the row's call floor.
 */
const check_row_is_faster = (row: MatrixRow, other: string, subject: string): string | null => {
	const ratio = to_matrix_ratios(row, [subject, other], other)[subject];
	if (ratio === undefined) return `${row.key}: ${subject} and ${other} have no figures to compare`;
	if (ratio.level === 'floor') {
		return `${row.key}: a time of ${subject} or ${other} is at the call floor, so the two are not told apart`;
	}
	if (ratio.level === 'spread') {
		return `${row.key}: ${subject} and ${other} are inside what the two range over`;
	}
	return ratio.ratio < 1 ? null : `${row.key}: ${subject} is not faster than ${other}`;
};

/**
 * Checks that `subject` is faster than each of `others` on every row both
 * have a figure of. A row either has no figure of is not compared, which a
 * sentence held by this must say, and a library with no row to compare fails.
 */
const check_faster_on_every_row = (
	rows: ReadonlyArray<MatrixRow> | string,
	others: ReadonlyArray<string>,
	subject: string
): string | null => {
	if (typeof rows === 'string') return rows;
	for (const other of others) {
		let compared = 0;
		for (const row of rows) {
			if (
				matrix_row_entry(row, subject).kind !== 'value' ||
				matrix_row_entry(row, other).kind !== 'value'
			) {
				continue;
			}
			compared++;
			const failure = check_row_is_faster(row, other, subject);
			if (failure !== null) return failure;
		}
		if (!compared) return `no row has a figure of both ${subject} and ${other}`;
	}
	return null;
};

// the geometric means of two libraries' times over the rows of an input both have a
// figure of and neither has at the call floor, or what the file lacks
const to_geomeans = (
	results: BenchmarkResults,
	input: TimeInput,
	other: string,
	subject: string
): { level: boolean; ours: number; theirs: number; ratio: string } | string => {
	const rows = to_time_rows(results, input);
	if (typeof rows === 'string') return rows;
	const columns = [subject, other];
	const mean = to_geomean_row(rows, columns, `claim:${input}:${other}`, 'every scenario');
	const ours = mean && matrix_row_entry(mean, subject);
	const theirs = mean && matrix_row_entry(mean, other);
	if (!mean || mean.empty !== null || ours?.kind !== 'value' || theirs?.kind !== 'value') {
		return `no ${input} row has a figure of both ${subject} and ${other} past the call floor`;
	}
	return {
		level: matrix_values_are_level(ours, theirs),
		ours: ours.value,
		theirs: theirs.value,
		ratio: (ours.value / theirs.value).toFixed(2)
	};
};

// whether two geometric means are a close call, the greater within the margin of the lesser
const means_are_about_equal = (a: number, b: number): boolean =>
	Math.max(a / b, b / a) <= README_CLAIMS_ABOUT_EQUAL;

/**
 * Checks which way the geometric means of this library's time and another's
 * run, over the rows of an input both have a figure of and neither has at the
 * call floor. The two must differ: means whose bands overlap bear out neither
 * direction, and neither do means within `README_CLAIMS_ABOUT_EQUAL` of each
 * other, which a sentence calls about equal.
 *
 * @param faster - whether `subject` is claimed to be the faster of the two
 * @param subject - the mode of this library the claim is of
 */
const check_geomean = (
	results: BenchmarkResults,
	input: TimeInput,
	other: string,
	faster: boolean,
	subject: string
): string | null => {
	const means = to_geomeans(results, input, other, subject);
	if (typeof means === 'string') return means;
	if (means.level) {
		return `on ${input} rows the geometric means of ${subject} and ${other} are inside each other's bands, at ${means.ratio} times: neither is the faster`;
	}
	// a close call has no direction, whichever way it runs and however narrow its bands
	if (means_are_about_equal(means.ours, means.theirs)) {
		return `on ${input} rows ${subject} takes ${means.ratio} times what ${other} does, as a geometric mean: the two are about equal, and neither is the faster`;
	}
	return means.ours < means.theirs === faster
		? null
		: `on ${input} rows ${subject} takes ${means.ratio} times what ${other} does, as a geometric mean`;
};

/**
 * How far apart two geometric means may be and still be called about equal:
 * the greater at most this many times the lesser.
 */
export const README_CLAIMS_ABOUT_EQUAL = 1.25;

/**
 * Checks that the geometric means of two libraries' times are about equal,
 * the greater within `README_CLAIMS_ABOUT_EQUAL` of the lesser, whichever it
 * is: what a sentence says of a close call, in place of a direction.
 */
const check_geomean_is_about_equal = (
	results: BenchmarkResults,
	input: TimeInput,
	other: string,
	subject: string
): string | null => {
	const means = to_geomeans(results, input, other, subject);
	if (typeof means === 'string') return means;
	return means_are_about_equal(means.ours, means.theirs)
		? null
		: `on ${input} rows ${subject} takes ${means.ratio} times what ${other} does, as a geometric mean: the two are not about equal`;
};

/**
 * Checks that `subject` is about as fast as another or faster, as geometric
 * means: the faster, or the slower by no more than `README_CLAIMS_ABOUT_EQUAL`.
 * What a sentence says where the two are near the line, which a next run can
 * put either side of it.
 */
const check_geomean_is_about_equal_or_faster = (
	results: BenchmarkResults,
	input: TimeInput,
	other: string,
	subject: string
): string | null => {
	const means = to_geomeans(results, input, other, subject);
	if (typeof means === 'string') return means;
	return means.ours <= means.theirs || means_are_about_equal(means.ours, means.theirs)
		? null
		: `on ${input} rows ${subject} takes ${means.ratio} times what ${other} does, as a geometric mean: it is slower, past about equal`;
};

/**
 * Checks that `subject`'s bytes are under each of `others`' on every row
 * of a group, by more than what the two figures range over, the tolerance the
 * page gives the group's figures. A zero is a figure here: a parse that
 * allocates nothing allocates less than one that allocates.
 */
const check_fewer_bytes_on_every_row = (
	group: MatrixGroup | undefined,
	what: string,
	others: ReadonlyArray<string>,
	subject: string
): string | null => {
	if (!group?.rows.length) return `the file has no rows of ${what}`;
	if (!others.length) return `no library to compare ${what} with`;
	for (const row of group.rows) {
		const ours = matrix_row_entry(row, subject);
		if (ours.kind !== 'value') return `${row.key}: ${subject} has no ${what}`;
		for (const other of others) {
			const theirs = matrix_row_entry(row, other);
			if (theirs.kind !== 'value') return `${row.key}: ${other} has no ${what}`;
			if (matrix_values_are_level(ours, theirs)) {
				return `${row.key}: ${subject}'s ${what} and ${other}'s are inside what the two range over`;
			}
			if (!(ours.value < theirs.value)) {
				return `${row.key}: ${subject}'s ${what} is not under ${other}'s`;
			}
		}
	}
	return null;
};

const first_failure = (checks: ReadonlyArray<string | null>): string | null =>
	checks.find((check) => check !== null) ?? null;

/**
 * Checks that `subject`'s figure is the least of every row's, against
 * each of `others`. The figures are exact: bytes, or instantiations.
 */
const check_least = <T>(
	rows: ReadonlyArray<{ name: string; libs: Readonly<Record<string, T>> }>,
	to_value: (figures: T) => number,
	what: string,
	others: ReadonlyArray<string>,
	subject: string
): string | null => {
	if (!rows.length) return `the file has no rows of ${what}`;
	if (!others.length) return `no library to compare ${what} with`;
	for (const row of rows) {
		const ours = row.libs[subject];
		if (!ours) return `${row.name}: ${subject} has no ${what}`;
		for (const other of others) {
			const theirs = row.libs[other];
			if (!theirs) return `${row.name}: ${other} has no ${what}`;
			if (!(to_value(ours) < to_value(theirs))) {
				return `${row.name}: ${subject}'s ${what} is not under ${other}'s`;
			}
		}
	}
	return null;
};

/**
 * The libraries the claim of this library as it is imported says it is faster
 * than, on valid input, as a guard, and on invalid input, as geometric means.
 */
export const README_CLAIMS_IMPORTED_FASTER_THAN: ReadonlyArray<string> = [
	'valibot',
	'zod',
	'zod_mini'
];

/**
 * The libraries the claim of this library as it is imported says it is about
 * as fast as, on each of the same inputs.
 */
export const README_CLAIMS_IMPORTED_ABOUT_AS_FAST_AS: ReadonlyArray<string> = ['valita'];

/**
 * The libraries the claim of the compiled mode says it has a smaller bundle,
 * a quicker cold start, and less memory held than: every library that
 * compiles a schema but ArkType AOT.
 */
export const README_CLAIMS_COMPILED_LIGHTER_THAN: ReadonlyArray<string> = [
	'zod_compiled',
	'typebox',
	'sury',
	'arktype'
];

/**
 * The libraries the claim of the compiled mode says it is about as fast as or
 * faster than, on valid input and as a guard, where it says it is faster than
 * the rest of the libraries that compile a schema.
 */
export const README_CLAIMS_COMPILED_ABOUT_AS_FAST_OR_FASTER: ReadonlyArray<string> = [
	'sury',
	'arktype',
	'arktype_aot'
];

/**
 * The libraries the claims of where each mode is behind say refuse invalid
 * input faster, as geometric means.
 */
export const README_CLAIMS_FASTER_ON_INVALID: ReadonlyArray<string> = [
	'typebox',
	'arktype',
	'arktype_aot'
];

/**
 * The libraries the claim of where the compiled mode is behind says start
 * quicker, bundled, and hold less, on every row each has a figure of.
 */
export const README_CLAIMS_STARTS_QUICKER_THAN_COMPILED: ReadonlyArray<string> = ['arktype_aot'];

/**
 * The libraries the claim of where this library as it is imported is behind
 * says refuse invalid input faster with the issues read too, where it is of
 * the rest on the verdict alone.
 */
export const README_CLAIMS_FASTER_WITH_ISSUES_READ: ReadonlyArray<string> = ['arktype_aot'];

/**
 * The libraries the claim of the written guards says they are about as fast
 * as or faster than, where it says they are faster than the rest it names.
 */
export const README_CLAIMS_AOT_ABOUT_AS_FAST_OR_FASTER: ReadonlyArray<string> = [
	'sury',
	'arktype_aot'
];

/**
 * The scenario the claim of the written guards' growth is of: added last to a
 * bundle of every scenario's guards before it, and its schemas, of kinds the
 * bundle already holds, add more to the written guards than to any other
 * library's guards but those of `README_CLAIMS_AOT_GROWS_LESS_THAN`.
 */
export const README_CLAIMS_GROWTH_SCENARIO = 'app';

/** The libraries whose guards the claim of the written guards' growth says grow by more. */
export const README_CLAIMS_AOT_GROWS_LESS_THAN: ReadonlyArray<string> = ['arktype_aot'];

/** The forms of entry the cold start claims are of, as a row of the file names them. */
export const README_CLAIMS_COLDSTART_FORMS: ReadonlyArray<string> = ['bundled', 'unbundled'];

// the gzipped bundles of every scenario and of all of them together, as rows
const to_bundle_rows = (
	results: BenchmarkResults
): Array<{ name: string; libs: Readonly<Record<string, { gzip: number }>> }> | string => {
	const data = to_section_data(results, 'bundle');
	if (!data) return 'the file has no bundle sizes';
	return [
		...data.rows.map((row) => ({ name: row.scenario, libs: row.libs })),
		{ name: 'every scenario together', libs: data.all }
	];
};

/**
 * The gzipped bundles of a guard alone, of every scenario and of all of them
 * together, as rows. A library with no guard of its own, whose guard is its
 * parse, has its parse's bundle in its place.
 */
const to_guard_bundle_rows = (
	results: BenchmarkResults
): Array<{ name: string; libs: Readonly<Record<string, { gzip: number }>> }> | string => {
	const data = to_section_data(results, 'bundle');
	if (!data?.guards) return 'the file has no bundle sizes of a guard alone';
	const merge = (
		parses: Readonly<Record<string, { gzip: number }>> | undefined,
		guards: Readonly<Record<string, { gzip: number } | { none: string }>>
	): Record<string, { gzip: number }> => {
		const libs: Record<string, { gzip: number }> = { ...parses };
		for (const [lib, sizes] of Object.entries(guards)) {
			if ('gzip' in sizes) libs[lib] = sizes;
		}
		return libs;
	};
	return [
		...data.guards.rows.map((row) => ({
			name: row.scenario,
			libs: merge(data.rows.find((r) => r.scenario === row.scenario)?.libs, row.libs)
		})),
		{ name: 'every scenario together', libs: merge(data.all, data.guards.all) }
	];
};

/**
 * Checks what the schemas of `README_CLAIMS_GROWTH_SCENARIO` add to a bundle of
 * every scenario's guards before them: more to `subject`'s than to each of
 * `others`', but to each of `more` less. A library with no guard of its own,
 * whose guard is its parse, is read by its parse's bundle. Bundle bytes are exact.
 */
const check_guards_grow_most = (
	results: BenchmarkResults,
	others: ReadonlyArray<string>,
	more: ReadonlyArray<string>,
	subject: string
): string | null => {
	const data = to_section_data(results, 'bundle');
	const guards = data?.guards?.growth?.rows ?? [];
	const parses = data?.growth?.rows ?? [];
	const index = guards.findIndex((row) => row.added === README_CLAIMS_GROWTH_SCENARIO);
	if (index < 1 || parses[index]?.added !== README_CLAIMS_GROWTH_SCENARIO) {
		return `the file has no growth of a bundle of guards with ${README_CLAIMS_GROWTH_SCENARIO} added to scenarios before it`;
	}
	const gzip_of = (row: number, lib: string): number | null => {
		const guard = guards[row]!.libs[lib];
		if (guard && 'gzip' in guard) return guard.gzip;
		return guard ? (parses[row]!.libs[lib]?.gzip ?? null) : null;
	};
	const added = (lib: string): number | null => {
		const after = gzip_of(index, lib);
		const before = gzip_of(index - 1, lib);
		return after === null || before === null ? null : after - before;
	};
	const ours = added(subject);
	if (ours === null) return `${subject} has no growth of a bundle of guards`;
	for (const other of others) {
		const theirs = added(other);
		if (theirs === null) return `${other} has no growth of a bundle of guards`;
		const grows_more = more.includes(other);
		if (grows_more ? !(theirs > ours) : !(ours > theirs)) {
			return `${README_CLAIMS_GROWTH_SCENARIO} adds ${ours} gzipped bytes to ${subject}'s guards and ${theirs} to ${other}'s`;
		}
	}
	return null;
};

// the rows of a cold start a claim reads, of both forms of entry: a first parse and a hundredth
const to_coldstart_rows = (results: BenchmarkResults): Array<MatrixRow> | string => {
	const groups = to_coldstart_groups(results);
	// both forms, which a sentence names: a file with one of them bears out half
	for (const form of README_CLAIMS_COLDSTART_FORMS) {
		if (!groups.some((group) => group.key.endsWith(`:${form}`))) {
			return `the file has no cold start of an entry that is ${form}`;
		}
	}
	return groups.flatMap((group) =>
		group.rows.filter(
			(row) => row.key.endsWith(`:${COLDSTART_SUMMARY_STAGE}`) || row.key.endsWith(':parse_100')
		)
	);
};

const to_held_group = (results: BenchmarkResults): MatrixGroup | undefined =>
	to_heap_groups(results).find((group) => group.key === 'heap:total');

/**
 * Checks what a claim says a mode costs: each of `cheaper` has a smaller
 * gzipped bundle than `subject`, of every scenario and of all of them
 * together, and holds less memory on every row, past what the two figures
 * range over.
 */
const check_costs = (
	results: BenchmarkResults,
	cheaper: ReadonlyArray<string>,
	subject: string
): string | null => {
	const bundles = to_bundle_rows(results);
	if (typeof bundles === 'string') return bundles;
	const held = to_held_group(results);
	if (!held?.rows.length) return 'the file has no rows of retained heap';
	for (const other of cheaper) {
		for (const row of bundles) {
			const ours = row.libs[subject];
			const theirs = row.libs[other];
			if (!ours || !theirs) return `${row.name}: ${subject} or ${other} has no gzipped bundle`;
			if (!(theirs.gzip < ours.gzip)) {
				return `${row.name}: ${other}'s gzipped bundle is not under ${subject}'s`;
			}
		}
		for (const row of held.rows) {
			const ours = matrix_row_entry(row, subject);
			const theirs = matrix_row_entry(row, other);
			if (ours.kind !== 'value' || theirs.kind !== 'value') {
				return `${row.key}: ${subject} or ${other} has no retained heap`;
			}
			if (matrix_values_are_level(ours, theirs) || !(theirs.value < ours.value)) {
				return `${row.key}: ${other}'s retained heap is not under ${subject}'s`;
			}
		}
	}
	return null;
};

const COMPILED = README_CLAIMS_COMPILED_SUBJECT;
const AOT = README_CLAIMS_AOT_SUBJECT;

type Check = ReadmeClaim['check'];

// a claim of one input's times: `subject` the faster of each pair as a geometric mean
const faster_as_a_mean =
	(input: TimeInput): Check =>
	(results, others, subject) =>
		first_failure(others.map((other) => check_geomean(results, input, other, true, subject)));

// a claim of close calls: `subject` and each other about equal on each of the inputs
const about_equal =
	(inputs: ReadonlyArray<TimeInput>): Check =>
	(results, others, subject) =>
		first_failure(
			others.flatMap((other) =>
				inputs.map((input) => check_geomean_is_about_equal(results, input, other, subject))
			)
		);

/**
 * The label each claim's bullet opens with, in the README and in its row of
 * `README_CLAIMS`, by which a test finds the claim.
 */
export const README_CLAIM_LABELS = {
	interpreted: '**Interpreted:**',
	compiled: '**Compiled:**',
	aot: '**AOT:**',
	behind_interpreted: '**Behind, interpreted:**',
	behind_compiled: '**Behind, compiled:**'
} as const;

/**
 * The claims, in the order the README makes them: what the library is ahead
 * on as it is imported, what its compiled mode is ahead on, what its guards
 * written ahead of time are, and where any is behind. Each sentence states a direction, or that two are about equal,
 * and no figure: the numbers are on the benchmarks page, rendered from the
 * same file.
 */
export const README_CLAIMS: ReadonlyArray<ReadmeClaim> = [
	{
		sentence:
			README_CLAIM_LABELS.interpreted +
			' the smallest bundle, the quickest cold start, and the least memory held of every library measured. Faster than Valibot, Zod, and Zod Mini on valid input, as a guard, and on invalid input, and about as fast as Valita.',
		others: README_CLAIMS_EVERY_OTHER,
		check: (
			results: BenchmarkResults,
			others: ReadonlyArray<string>,
			subject: string
		): string | null => {
			const bundles = to_bundle_rows(results);
			const faster = others.filter((other) => README_CLAIMS_IMPORTED_FASTER_THAN.includes(other));
			const about = others.filter((other) =>
				README_CLAIMS_IMPORTED_ABOUT_AS_FAST_AS.includes(other)
			);
			return first_failure([
				typeof bundles === 'string'
					? bundles
					: check_least(bundles, (sizes) => sizes.gzip, 'gzipped bundle', others, subject),
				check_faster_on_every_row(to_coldstart_rows(results), others, subject),
				check_fewer_bytes_on_every_row(to_held_group(results), 'retained heap', others, subject),
				...(['valid', 'guard', 'invalid'] as const).map((input) =>
					faster_as_a_mean(input)(results, faster, subject)
				),
				about_equal(['valid', 'guard', 'invalid'])(results, about, subject)
			]);
		}
	},
	{
		sentence:
			README_CLAIM_LABELS.compiled +
			' a smaller bundle, a quicker cold start, and less memory held than compiled Zod, TypeBox, Sury, and ArkType. Faster than compiled Zod and TypeBox on valid input and as a guard, and about as fast as, or faster than, Sury, ArkType, and ArkType AOT.',
		subject: COMPILED,
		others: README_CLAIMS_COMPILERS,
		check: (
			results: BenchmarkResults,
			others: ReadonlyArray<string>,
			subject: string
		): string | null => {
			const bundles = to_bundle_rows(results);
			const lighter = others.filter((other) => README_CLAIMS_COMPILED_LIGHTER_THAN.includes(other));
			return first_failure([
				typeof bundles === 'string'
					? bundles
					: check_least(bundles, (sizes) => sizes.gzip, 'gzipped bundle', lighter, subject),
				check_faster_on_every_row(to_coldstart_rows(results), lighter, subject),
				check_fewer_bytes_on_every_row(to_held_group(results), 'retained heap', lighter, subject),
				...others.flatMap((other) =>
					README_CLAIMS_COMPILED_ABOUT_AS_FAST_OR_FASTER.includes(other)
						? [
								check_geomean_is_about_equal_or_faster(results, 'valid', other, subject),
								check_geomean_is_about_equal_or_faster(results, 'guard', other, subject)
							]
						: [
								check_geomean(results, 'valid', other, true, subject),
								check_geomean(results, 'guard', other, true, subject)
							]
				)
			]);
		}
	},
	{
		sentence:
			README_CLAIM_LABELS.aot +
			" a guard `to_guard_source` writes has the smallest guard bundle of every library measured, though the schemas of a larger app add more to it than to any library's guards but ArkType AOT's. It answers faster than every library but Sury and ArkType AOT, and about as fast as, or faster than, those two.",
		subject: AOT,
		others: README_CLAIMS_EVERY_OTHER,
		check: (
			results: BenchmarkResults,
			others: ReadonlyArray<string>,
			subject: string
		): string | null => {
			const rows = to_guard_bundle_rows(results);
			return first_failure([
				typeof rows === 'string'
					? rows
					: check_least(rows, (sizes) => sizes.gzip, 'gzipped guard bundle', others, subject),
				check_guards_grow_most(results, others, README_CLAIMS_AOT_GROWS_LESS_THAN, subject),
				faster_as_a_mean('guard')(
					results,
					others.filter((other) => !README_CLAIMS_AOT_ABOUT_AS_FAST_OR_FASTER.includes(other)),
					subject
				),
				...others
					.filter((other) => README_CLAIMS_AOT_ABOUT_AS_FAST_OR_FASTER.includes(other))
					.map((other) => check_geomean_is_about_equal_or_faster(results, 'guard', other, subject))
			]);
		}
	},
	{
		sentence:
			README_CLAIM_LABELS.behind_interpreted +
			' compiled Zod, TypeBox, Sury, ArkType, and ArkType AOT check valid input and answer a guard faster. TypeBox, whose check builds no issues, and ArkType and ArkType AOT, which build them when they are read, refuse invalid input faster, and ArkType AOT does with the issues read too.',
		others: README_CLAIMS_COMPILERS,
		check: (results, others, subject) =>
			first_failure(
				others.flatMap((other) => [
					// the other way round: each library named is the faster
					check_geomean(results, 'valid', other, false, subject),
					check_geomean(results, 'guard', other, false, subject),
					README_CLAIMS_FASTER_ON_INVALID.includes(other)
						? check_geomean(results, 'invalid', other, false, subject)
						: null,
					README_CLAIMS_FASTER_WITH_ISSUES_READ.includes(other)
						? check_geomean(results, 'issues', other, false, subject)
						: null
				])
			)
	},
	{
		sentence:
			README_CLAIM_LABELS.behind_compiled +
			" TypeBox, ArkType, and ArkType AOT still refuse invalid input faster, and ArkType AOT starts quicker and holds less. Compiling makes the bundle larger and the memory held more than Valibot's and Valita's.",
		subject: COMPILED,
		others: ['typebox', 'arktype', 'arktype_aot', 'valibot', 'valita'],
		check: (results, others, subject) =>
			first_failure([
				...others
					.filter((other) => README_CLAIMS_FASTER_ON_INVALID.includes(other))
					.map((other) => check_geomean(results, 'invalid', other, false, subject)),
				// the other way round: the library named is the quicker to start and holds less
				...others
					.filter((other) => README_CLAIMS_STARTS_QUICKER_THAN_COMPILED.includes(other))
					.flatMap((other) => [
						check_faster_on_every_row(to_coldstart_rows(results), [subject], other),
						check_fewer_bytes_on_every_row(
							to_held_group(results),
							'retained heap',
							[subject],
							other
						)
					]),
				check_costs(
					results,
					others.filter((other) => README_CLAIMS_INTERPRETERS.includes(other)),
					subject
				)
			])
	}
];

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim();

/**
 * The claims a README makes: the bullets of its claims blocks, wherever they
 * are, in order, each on one line with its whitespace collapsed and without
 * its bullet. What is between two blocks is no claim.
 *
 * @returns the sentences, or null when the README has no claims block
 */
export const find_readme_claims = (readme: string): Array<string> | null => {
	const sentences: Array<string> = [];
	let from = 0;
	for (;;) {
		const open = readme.indexOf(README_CLAIMS_OPEN, from);
		const close = open === -1 ? -1 : readme.indexOf(README_CLAIMS_CLOSE, open);
		if (close === -1) break;
		const block = readme.slice(open + README_CLAIMS_OPEN.length, close);
		sentences.push(
			...block
				.split(/\n(?=- )/)
				.map((bullet) => normalize(bullet))
				.filter((bullet) => bullet !== '')
				.map((bullet) => bullet.replace(/^- /, ''))
		);
		from = close + README_CLAIMS_CLOSE.length;
	}
	return from ? sentences : null;
};

/**
 * Holds a README's claims to a results file.
 *
 * @param readme - the README's text
 * @param results - the published results
 * @param claims - the table of claims, `README_CLAIMS` by default
 * @returns what is wrong, a line each: no claims block, a bullet with no row,
 * a row whose sentence is gone, a sentence that states a figure, a claim the
 * results no longer bear out, or a library of the roster that is in neither
 * tier or in both, which no claim is then like for like with. None when the
 * README says what the results show.
 */
export const check_readme_claims = (
	readme: string,
	results: BenchmarkResults,
	claims: ReadonlyArray<ReadmeClaim> = README_CLAIMS
): Array<string> => {
	const sentences = find_readme_claims(readme);
	if (sentences === null) {
		return [
			`the README has no claims between \`${README_CLAIMS_OPEN}\` and \`${README_CLAIMS_CLOSE}\``
		];
	}
	const problems: Array<string> = [];
	const modes = to_subject_modes(results);
	for (const lib of results.meta.libs.map((entry) => entry.id)) {
		if (modes.includes(lib)) continue;
		const tiers =
			Number(README_CLAIMS_INTERPRETERS.includes(lib)) +
			Number(README_CLAIMS_COMPILERS.includes(lib));
		if (tiers !== 1) {
			problems.push(
				`the results compare ${lib}, which is in ${tiers ? 'both tiers' : 'neither tier'} of the claims: a library interprets a schema or compiles one to code`
			);
		}
	}
	const known = new Map(claims.map((claim) => [normalize(claim.sentence), claim]));
	for (const sentence of sentences) {
		if (!known.has(sentence)) {
			problems.push(`the README claims "${sentence}", and no row of README_CLAIMS holds it`);
		}
		// a claim is a direction: its figures are on the page, rendered from the file
		if (/\d/.test(sentence)) {
			problems.push(`the README's claim "${sentence}" states a figure, which no test holds`);
		}
	}
	for (const [sentence, claim] of known) {
		if (!sentences.includes(sentence)) {
			problems.push(`README_CLAIMS has "${sentence}", and the README no longer says it`);
			continue;
		}
		const failure = check_readme_claim(claim, results);
		if (failure !== null) {
			problems.push(`the results no longer bear out "${sentence}": ${failure}`);
		}
	}
	return problems;
};

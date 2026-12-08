import { test, assert, describe } from 'vitest';

import * as s from '#lib/schema.ts';
import {
	CASE_GROUPS,
	create_cases,
	to_create_case,
	type Case,
	type CaseGroup,
	type SchemaLib
} from '../benchmarks/cases.ts';
import { build_cases } from '../benchmarks/grade_arm.ts';
import { CASE_PATHS } from '../benchmarks/grade_job.ts';
import { INPUT_COPIES_MAX } from '../benchmarks/inputs.ts';

describe('the case matrix', () => {
	// strict, so a group or a case built on its own that throws fails here
	const cases = create_cases(s, true);

	test('every group builds', () => {
		// called directly, since `create_cases` drops a group that throws unless it is strict
		for (const group of CASE_GROUPS) assert(group(s).length > 0);
	});

	test('a case built on its own that throws drops only itself', () => {
		const to_fake = (name: string): Case => ({
			name,
			group: 'fake',
			realistic: false,
			path: 'identity',
			valid: true,
			inputs: [1],
			run: () => 1,
			given: () => 1,
			ok: () => true
		});
		const fake: CaseGroup = () => [
			to_fake('fake/kept/valid'),
			{
				name: 'fake/lacking/valid',
				build: () => {
					throw new Error('an export this version lacks');
				}
			},
			{ name: 'fake/built/valid', build: () => to_fake('fake/built/valid') }
		];
		assert.deepEqual(
			create_cases(s, false, [fake]).map((c) => c.name),
			['fake/kept/valid', 'fake/built/valid']
		);
		let thrown: unknown;
		try {
			create_cases(s, true, [fake]);
		} catch (error) {
			thrown = error;
		}
		assert(thrown instanceof Error);
		assert.include(thrown.message, '`fake/lacking/valid`');
	});

	test('a creation built on its own drops only itself in a version without its factory', () => {
		const group: CaseGroup = (v) => [
			to_create_case(v, 'create/kept/valid', () => v.optional(v.string)),
			{
				name: 'create/added/valid',
				build: () => to_create_case(v, 'create/added/valid', () => v.nullable(v.string))
			}
		];
		// a version from before `nullable`, as a baseline is before a new export
		const older = { ...s, nullable: undefined } as unknown as SchemaLib;
		assert.deepEqual(
			create_cases(s, true, [group]).map((c) => c.name),
			['create/kept/valid', 'create/added/valid']
		);
		assert.deepEqual(
			create_cases(older, false, [group]).map((c) => c.name),
			['create/kept/valid']
		);
	});

	test('a case of an export a baseline may lack drops only itself from a version without it', () => {
		// a `lazy`, a step of a `pipe`, an item of an `array`, and a function given
		// later throw only when called, so each such case throws as it is built:
		// otherwise a baseline without the export would fail in the middle of a
		// grade, or the group it is in would drop with it
		const lacking_of: Record<string, Array<string>> = {
			memo_union: ['nested/memo_union_shared_depth_10/valid', 'create/memo_union/valid'],
			format_issue_with_value: ['object/6_keys_all_bad_format_issue_with_value/invalid'],
			check_at: ['each/pipe_check_at/valid', 'each/pipe_check_at_bad/invalid'],
			void: ['each/void/valid']
		};
		for (const [name, lacking] of Object.entries(lacking_of)) {
			const older: SchemaLib = { ...s, [name]: undefined };
			const built = new Set(create_cases(older).map((c) => c.name));
			assert.deepEqual(
				cases.map((c) => c.name).filter((n) => !built.has(n)),
				lacking,
				name
			);
		}
		// every export at once, as a baseline from before them all
		const oldest: SchemaLib = {
			...s,
			...Object.fromEntries(Object.keys(lacking_of).map((name) => [name, undefined]))
		};
		const built = new Set(create_cases(oldest).map((c) => c.name));
		assert.deepEqual(
			cases.map((c) => c.name).filter((n) => !built.has(n)),
			cases.map((c) => c.name).filter((n) => Object.values(lacking_of).flat().includes(n))
		);
		// the creations without `loose_object`, which the harvested sets need too:
		// its own and theirs, and no other
		const without_loose = { ...s, loose_object: undefined } as unknown as SchemaLib;
		const created = new Set(create_cases(without_loose).map((c) => c.name));
		assert.deepEqual(
			cases.filter((c) => c.group === 'create' && !created.has(c.name)).map((c) => c.name),
			['create/loose_object/valid', 'create/fuz_app_specs/valid']
		);
	});

	test('the creation of a `memo_union` makes the union, and not a `lazy` of it', () => {
		const created = cases.find((c) => c.name === 'create/memo_union/valid');
		assert(created);
		const output = created.run();
		assert(s.is_schema(output));
		assert.strictEqual(output.kind, 'union');
	});

	test('the copies of a tree that shares its nodes are apart, and each shares its own', () => {
		const shared = cases.find((c) => c.name === 'nested/memo_union_shared_depth_10/valid');
		assert(shared);
		assert.strictEqual(shared.inputs.length, INPUT_COPIES_MAX);
		const nodes = new Set<unknown>();
		for (const input of shared.inputs) {
			let node = input as { args: Array<unknown> };
			for (let depth = 0; node.args.length; depth++) {
				// the one below, the same object both times, and in no other copy
				assert.strictEqual(node.args[0], node.args[1]);
				assert(!nodes.has(node), String(depth));
				nodes.add(node);
				node = node.args[0] as { args: Array<unknown> };
			}
		}
	});

	test('a case cycles through copies of its input, distinct objects made alike', () => {
		for (const c of cases) {
			if (c.path === 'create') {
				assert.strictEqual(c.inputs.length, 0, c.name);
				continue;
			}
			const count = c.inputs.length;
			assert(count >= 2 && count <= INPUT_COPIES_MAX && (count & (count - 1)) === 0, c.name);
			const given = new Set();
			for (let i = 0; i < count; i++) {
				c.run();
				given.add(c.given());
			}
			// a lap gives every copy once
			assert.strictEqual(given.size, typeof c.inputs[0] === 'object' ? count : 1, c.name);
			for (const input of c.inputs) assert.deepEqual(input, c.inputs[0], c.name);
		}
	});

	test('names are unique and are group/shape/outcome', () => {
		assert.strictEqual(new Set(cases.map((c) => c.name)).size, cases.length);
		for (const c of cases) {
			assert.match(c.name, /^[a-z]+\/[a-z0-9_]+\/(valid|invalid)$/);
			assert.strictEqual(c.name.slice(0, c.name.indexOf('/')), c.group, c.name);
			assert.strictEqual(c.name.endsWith('/valid'), c.valid, c.name);
		}
	});

	test('every case matches or not as it says, and takes the path it names', () => {
		for (const c of cases) {
			assert(CASE_PATHS.includes(c.path), c.name);
			assert.strictEqual(c.ok(), c.valid, c.name);
			const output = c.run();
			if (c.path === 'create') {
				assert(s.is_schema(output), c.name);
				// a schema of its own each call
				assert.notStrictEqual(c.run(), output, c.name);
			} else if (c.path === 'probe') {
				assert.strictEqual(output, c.valid ? c.given() : undefined, c.name);
			} else if (c.valid) {
				// `identity` is the input itself, `copy` anything else
				assert.strictEqual(output === c.given(), c.path === 'identity', c.name);
			} else {
				assert.strictEqual(c.path, 'issues', c.name);
				// a case that formats its issues gives the length of their text, and
				// one that reads them their count
				if (c.name.includes('_format_issue') || c.name.includes('_read/')) {
					assert(typeof output === 'number' && output > 0, c.name);
				} else {
					assert.strictEqual(output, undefined, c.name);
				}
			}
		}
	});

	test('the creation cases are the `create` group, and take the `create` path', () => {
		for (const c of cases) assert.strictEqual(c.path === 'create', c.group === 'create', c.name);
	});

	test('the realistic cases are the `real` group, and take every path', () => {
		for (const c of cases) assert.strictEqual(c.realistic, c.group === 'real', c.name);
		// a creation parses nothing, so its own group holds it
		for (const path of CASE_PATHS.filter((p) => p !== 'create')) {
			assert(
				cases.some((c) => c.realistic && c.path === path),
				path
			);
		}
	});
});

describe("the grader's arm", () => {
	/** The library with every function counted when called. */
	const to_counting_lib = (): { lib: SchemaLib; calls: { count: number } } => {
		const calls = { count: 0 };
		const lib: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(s)) {
			lib[key] =
				typeof value === 'function'
					? (...args: Array<unknown>) => {
							calls.count++;
							return (value as (...a: Array<unknown>) => unknown)(...args);
						}
					: value;
		}
		return { lib: lib as SchemaLib, calls };
	};

	test("the `create` cases call only their own library, and the rest only the arm's", () => {
		const parse = to_counting_lib();
		const create = to_counting_lib();
		const cases = build_cases(parse.lib, create.lib, true);
		assert(cases.some((c) => c.name.startsWith('create/')));
		assert(cases.some((c) => !c.name.startsWith('create/')));
		for (const c of cases) {
			parse.calls.count = 0;
			create.calls.count = 0;
			c.run();
			const [own, other] = c.name.startsWith('create/') ? [create, parse] : [parse, create];
			assert(own.calls.count > 0, c.name);
			assert.strictEqual(other.calls.count, 0, c.name);
		}
	});
});

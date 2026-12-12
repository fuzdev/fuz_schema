/**
 * The tables the conformance rule is judged by: the differences from zod and
 * valibot that are declared, which of the two this library goes with where
 * they disagree, and what arktype and typebox do, pinned.
 * `schema.conformance.test.ts` holds the matrix's rows to them, and the
 * differential (`differential_classify.ts`) classifies what it generates by
 * them.
 *
 * A row is a case's name, with ` / strip`, ` / strict` or ` / loose` after it
 * when the case is run through the object flavors. A key of a table that ends
 * in ` / *` stands for the three, which then gave the same results. A result
 * is the text `render_parsed` writes.
 *
 * @module
 */

import { CONFORMANCE_FLAVORS, type InformationalLibName } from './conformance_adapters.ts';

export interface ConformanceDifference {
	/** What this library does, in a line. */
	reason: string;
	/**
	 * `declared` is deliberate, and in `docs/design.md`. `undecided` is a
	 * difference the test found that nobody has ruled on: it passes, and is
	 * printed on every run until it is conformed to or declared. The table is
	 * kept free of them.
	 */
	status: 'declared' | 'undecided';
	/** Words of `docs/design.md` that declare it, whatever the line breaks. */
	docs?: string;
	/** The rows it covers, each with what zod and valibot both did and what this library did. */
	rows: Record<string, { both: string; ours: string }>;
}

// how `render_parsed` writes a refusal at the first `count` items of an array
const items_wrong = (count: number): string =>
	'fail at ' +
	Array.from({ length: count }, (_, i) => `[${i}]`)
		.sort()
		.join(', ');

// the table, its row names kept as the type `ConformanceDifferencesRow`
const differences = [
	{
		reason:
			'a `check` that is the entry itself, or that another schema holds as one, takes a missing key as `undefined`',
		status: 'declared',
		docs: 'a `check` that is the entry itself, or that another schema holds in one of those places',
		rows: {
			'bare check entry, key missing / *': { both: 'fail at a', ours: 'ok {}' },
			'nullable(check) entry, key missing / *': { both: 'fail at a', ours: 'ok {}' },
			'lazy(check) entry, key missing / *': { both: 'fail at a', ours: 'ok {}' },
			'union[string, check] entry, key missing / *': { both: 'fail at a', ours: 'ok {}' },
			'union[unknown then a transform to null, check] entry, key missing / *': {
				both: 'fail at a',
				ours: 'ok {}'
			},
			'union[unknown then a transform to null, check] entry, key missing, null prototype / *': {
				both: 'fail at a',
				ours: 'ok {} proto=null'
			},
			'union[unknown then a transform to null, check] entry, key missing, class instance / *': {
				both: 'fail at a',
				ours: 'ok {} proto=other'
			},
			// and beside a disagreement of the two, which their refusals of the key hide
			'loose, a bare check entry, key missing, an unknown key named constructor': {
				both: 'fail at a',
				ours: 'ok {constructor: "x"}'
			},
			'loose, a bare check entry, key missing, an unknown key named prototype': {
				both: 'fail at a',
				ours: 'ok {prototype: "x"}'
			},
			'loose, a bare check entry, key missing, an unknown inherited key': {
				both: 'fail at a',
				ours: 'ok {} proto=other'
			},
			'rest, a bare check entry, key missing, an own key named constructor': {
				both: 'fail at a',
				ours: 'ok {constructor: "x"}'
			},
			'rest, a bare check entry, key missing, an own key named prototype': {
				both: 'fail at a',
				ours: 'ok {prototype: "x"}'
			},
			'rest, a bare check entry, key missing, an inherited key': {
				both: 'fail at a',
				ours: 'ok {} proto=other'
			},
			'a bare check entry and an optional(default) entry, keys missing': {
				both: 'fail at a',
				ours: 'ok {}'
			},
			'a bare check entry and a default of undefined entry, keys missing': {
				both: 'fail at a',
				ours: 'ok {}'
			},
			'a bare check entry and a default of a transform to undefined entry, keys missing': {
				both: 'fail at a',
				ours: 'ok {b: "D"}'
			},
			'a bare check entry, key missing, and a default of a transform to undefined entry, a value given':
				{ both: 'fail at a', ours: 'ok {b: undefined}' },
			'a bare check entry and an optional(string) then a transform to "T" entry, keys missing': {
				both: 'fail at a',
				ours: 'ok {}'
			},
			'union[string, object of a default of a wrong value, a bare check, and a default of undefined], keys missing':
				{ both: 'fail at <root>', ours: 'ok {a: 1}' },
			'a bare check entry and a default of undefined then a transform to "T" entry, keys missing': {
				both: 'fail at a',
				ours: 'ok {b: "T"}'
			},
			'loose, a bare check entry, key missing, an unknown key named constructor beside another, an entry that changes':
				{ both: 'fail at a', ours: 'ok {b: "T", constructor: "c", z: 1}' },
			'loose, a bare check entry, key missing, a default of a transform, an unknown key named constructor':
				{ both: 'fail at a', ours: 'ok {d: "x", constructor: 1}' },
			'loose, a bare check entry, key missing, a default of undefined, an unknown key named constructor':
				{ both: 'fail at a', ours: 'ok {constructor: 1}' },
			'a check after a strict object of a bare check entry, key missing, an unknown key': {
				both: 'fail at a +unknown keys in <root>',
				ours: 'fail +unknown keys in <root>'
			},
			'loose, a bare check entry, key missing, an unknown inherited key, an entry that changes': {
				both: 'fail at a',
				ours: 'ok {b: "T"}'
			},
			'a bare check entry, key missing, a record with an own key named constructor': {
				both: 'fail at a',
				ours: 'ok {r: {constructor: 1}}'
			},
			'loose, union[unknown then a transform to "T", check] entry, key missing, an unknown key named constructor':
				{ both: 'fail at a', ours: 'ok {constructor: "x"}' },
			'union[string, object of a bare check and a bare transform], keys missing': {
				both: 'fail at <root>',
				ours: 'ok {}'
			},
			// and in an object that is an option of a union
			'union[object of unknown then a transform to null, object of a bare check], key missing': {
				both: 'fail at <root>',
				ours: 'ok {}'
			},
			'union[strict object of a bare check, object of a check of defined], keys missing': {
				both: 'fail at <root>',
				ours: 'ok {}'
			},
			// and beside a transform under a union, a nullable, or a lazy, whose
			// missing key zod runs it on, as here, and valibot refuses
			'union[string, object of a bare check and a union[string, bare transform to "T"]], keys missing':
				{ both: 'fail at <root>', ours: 'ok {b: "T"}' },
			'union[string, object of a bare check and a nullable(bare transform to "T")], keys missing': {
				both: 'fail at <root>',
				ours: 'ok {b: "T"}'
			},
			'union[string, object of a bare check and a lazy(bare transform to "T")], keys missing': {
				both: 'fail at <root>',
				ours: 'ok {b: "T"}'
			},
			// and beside an unknown then a check that fails, after which zod runs a
			// check, and valibot, as here, refuses the missing key and stops
			'a check after an object of a bare check and unknown then a check that fails, keys missing': {
				both: 'fail at a, b',
				ours: 'fail at b'
			},
			// and beside a pipe that starts with a transform, then a check that
			// fails, which zod runs on the missing key, and valibot refuses
			'a check after an object of a bare check and a transform then a check that fails, keys missing':
				{ both: 'fail at a, b', ours: 'fail at b' },
			'a check after an array of an object of a bare check and a transform then a check that fails, keys missing':
				{ both: 'fail at [0].a, [0].b', ours: 'fail at [0].b' }
		}
	},
	{
		reason:
			'a `pipe` that starts with a `with_default` or a `with_default_fn` leaves a missing key out when its steps give `undefined`, where both write the key as `undefined`, and so do arktype and typebox. Cost declined: each form that writes it costs every object bundle bytes in its loop, or slows the object parses of a program that builds such a pipe',
		status: 'declared',
		docs: 'a `pipe` that starts with a `with_default` or a `with_default_fn` and whose steps give `undefined` leaves a missing key out',
		rows: {
			'default then a transform to undefined entry, key missing / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {}'
			},
			'message(default then a transform to undefined) entry, key missing / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {}'
			},
			'default then a transform to undefined, then a transform entry, key missing / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {}'
			},
			'default_fn then a transform to undefined entry, key missing / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {}'
			},
			'message(default_fn of undefined) then a transform entry, key missing / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {}'
			}
		}
	},
	{
		reason:
			'a `with_default_fn` whose `make` returns `undefined` leaves a missing key out, as a `with_default` of `undefined` does, where both write the key as `undefined`. Cost declined: the object loops leave out a missing key whose entry gives `undefined`, as for the `pipe` above',
		status: 'declared',
		docs: 'a `with_default_fn` whose `make` returns `undefined` leaves a missing key out',
		rows: {
			'default_fn of undefined entry, key missing / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {}'
			}
		}
	},
	{
		reason:
			'a `with_default` fills in the value it was given, the same on every parse, where zod fills in a copy of it and valibot what its schema makes of it. By design: filling it in allocates nothing, and `with_default_fn(s, () => [])` makes a new one each time',
		status: 'declared',
		docs: 'a `with_default` fills in the value it was given, the same on every parse',
		rows: {
			'default of an array, the one given': { both: 'ok false', ours: 'ok true' },
			'default of an array entry, the one given': { both: 'ok false', ours: 'ok true' }
		}
	},
	{
		reason:
			'a key read through the prototype stays inherited in an input that comes back, where a copy has it as an own key',
		status: 'declared',
		docs: 'a key read through the prototype, which stays inherited',
		rows: {
			'required inherited / *': { both: 'ok {a: "x"}', ours: 'ok {} proto=other' },
			'optional inherited undefined / *': {
				both: 'ok {a: "x", b: undefined}',
				ours: 'ok {a: "x"} proto=other'
			},
			'unknown entry, key inherited / *': { both: 'ok {a: undefined}', ours: 'ok {} proto=other' },
			'literal(undefined) entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'literals with undefined entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'nullable(literal(undefined)) entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'lazy(literal(undefined)) entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'message(literal(undefined)) entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'literal(undefined) then a check entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'optional(string) then a check entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'union[number, undefined] entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'nullable(literals with undefined) entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'lazy(literals with undefined) entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'union[number, literals with undefined] entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'literals with undefined then a check entry, key inherited / *': {
				both: 'ok {a: undefined}',
				ours: 'ok {} proto=other'
			},
			'tagged_union, a literal(undefined) discriminator, key inherited': {
				both: 'ok {t: undefined, x: "x"}',
				ours: 'ok {x: "x"} proto=other'
			},
			'optional inherited undefined + unknown key / loose': {
				both: 'ok {a: "x", b: undefined, z: 1}',
				ours: 'ok {a: "x", z: 1} proto=other'
			},
			'entry named constructor, unknown, missing / *': {
				both: 'ok {constructor: fn}',
				ours: 'ok {}'
			}
		}
	},
	{
		reason:
			'a `loose_object` input that comes back keeps an own `__proto__` key, which a copy leaves out',
		status: 'declared',
		docs: 'an own `__proto__` key, of a `loose_object` input',
		rows: {
			'unknown own __proto__ key / loose': {
				both: 'ok {a: "x"}',
				ours: 'ok {a: "x", __proto__: {q: 1}}'
			}
		}
	},
	{
		reason:
			'a `loose_object` or `object_with_rest` input that comes back still inherits an enumerable `__proto__` key, which both copies drop',
		status: 'declared',
		docs: 'an input that comes back still inherits an enumerable `__proto__` key, which both copies drop',
		rows: {
			'unknown inherited __proto__ key / loose': {
				both: 'ok {a: "x"}',
				ours: 'ok {a: "x"} proto=other'
			},
			'rest, inherited __proto__ key': { both: 'ok {a: "x"}', ours: 'ok {a: "x"} proto=other' }
		}
	},
	{
		reason:
			'a `max_length` after an array too long that holds an item zod refuses and valibot takes reports the item, where both report the length: zod checks the length first, and valibot takes the item. It follows from going with zod on the item, an infinity, an array where an object or a record is, or an own key named `constructor` or `prototype` whose value is wrong, and with valibot on a length check after an array whose item fails, which the value of an own key named `prototype` of a `record` item can be',
		status: 'declared',
		docs: 'a `max_length` after an array too long that holds an item Zod refuses and Valibot takes reports the item',
		rows: {
			'a max_length after an array too long, an Infinity item': {
				both: 'fail at <root>',
				ours: 'fail at [0]'
			},
			'a max_length after an array too long, an array item of an object': {
				both: 'fail at <root>',
				ours: 'fail at [0]'
			},
			'a max_length after an array too long, an array item of a record': {
				both: 'fail at <root>',
				ours: 'fail at [0]'
			},
			'a max_length after an array too long, an array item of an object with a rest': {
				both: 'fail at <root>',
				ours: 'fail at [0]'
			},
			'a max_length after an array too long, an item with an own key named constructor, wrong': {
				both: 'fail at <root>',
				ours: 'fail at [0].constructor'
			},
			'a max_length after an array too long, an item with an own key named prototype, wrong': {
				both: 'fail at <root>',
				ours: 'fail at [0].prototype'
			},
			'a max_length after an array too long, an item with an own key named prototype, a max_length after an array too long, an item wrong':
				{ both: 'fail at <root>', ours: 'fail at [0].prototype.[0]' }
		}
	},
	{
		reason:
			'a `union` that both take, by different options, each of which this library refuses with the one of the two that refuses it, fails, where both fail only for another key: an array whose string is too long counted in UTF-16 code units, which zod takes, and the array as a `record`, which valibot takes. It follows from going with valibot on the length of a string and with zod on an array given to a record',
		status: 'declared',
		docs: 'a `union` that both take, by different options, fails where this library refuses each option',
		rows: {
			'union[array(max_length(string, 1)), record(string)] entry, an array of a surrogate pair, beside a key missing':
				{ both: 'fail at a', ours: 'fail at a, b' }
		}
	},
	{
		reason:
			'an own key named `constructor` or `prototype` of an `object_with_rest` or `record` input fails where valibot refuses its value and zod takes it, where both pass it, as valibot leaves the key out unread: a `max_length` its string passes counting a surrogate pair as one, or a default whose schema gives `undefined` for a value given, then a check. It follows from going with zod on those keys, and with valibot on the value',
		status: 'declared',
		docs: 'fails where Valibot refuses its value and Zod takes it',
		rows: {
			'rest, own key named constructor, a surrogate pair too long': {
				both: 'fail at a',
				ours: 'fail at a, constructor'
			},
			'record, own key named prototype, a surrogate pair too long': {
				both: 'fail at a',
				ours: 'fail at a, prototype'
			},
			'rest, own key named constructor, a default of a transform to undefined then a check': {
				both: 'fail at a',
				ours: 'fail at a, constructor'
			}
		}
	},
	{
		reason:
			'a class instance given to a `record`, and an `object_with_rest` input that inherits a key, are read by their own keys, so a `union` with such an option of a default that does not match its schema takes it with an `undefined` value, as a copy with the default, where both refuse it, a check after the record reports a key named `prototype` or an infinity, and an input that comes back still inherits the key: zod refuses the class instance and reads the inherited key, and valibot refuses the default, leaves a key named `prototype` out unread, and takes an infinity. It follows from going with valibot on the class instance and the inherited key, and with zod on the default, the key named `prototype`, the infinities, and the missing key of a bare transform',
		status: 'declared',
		docs: 'a class instance given to a `record`, and an `object_with_rest` input that inherits a key, are read by their own keys',
		rows: {
			'union[string, record(default of a wrong value)], class instance, a value undefined': {
				both: 'fail at <root>',
				ours: 'ok {k0: 1}'
			},
			'union[string, rest(default of a wrong value)], an inherited key undefined': {
				both: 'fail at <root>',
				ours: 'ok {a: 1}'
			},
			'union[rest(default of a wrong value), unknown then a transform to "U"], a value undefined, an inherited key wrong':
				{ both: 'ok "U"', ours: 'ok {y: 1}' },
			'union[string, object of a record and a bare transform to undefined], class instance, key missing':
				{ both: 'fail at <root>', ours: 'ok {a: {a: "x", k0: "x"} proto=other}' },
			'union[rest, object], an inherited key wrong': {
				both: 'ok {}',
				ours: 'ok {} proto=other'
			},
			'a check after a record, class instance, own key named prototype, wrong': {
				both: 'fail at <root>',
				ours: 'fail at prototype'
			},
			// and an infinity, which zod's `number` refuses, as here, and valibot's takes
			'a check after a record of numbers, class instance, a value Infinity': {
				both: 'fail at <root>',
				ours: 'fail at k'
			}
		}
	},
	{
		reason:
			'a symbol key of a `record` input is left unread, so a `union` with a record option of a default that does not match its schema takes the input with an `undefined` value, as a copy with the default, where both refuse it: zod refuses the symbol key, and valibot the default. It follows from going with valibot on the symbol key, and with zod on the default',
		status: 'declared',
		docs: 'a symbol key of a `record` input is left unread',
		rows: {
			'union[string, record(default of a wrong value)], a value undefined, a symbol key': {
				both: 'fail at <root>',
				ours: 'ok {k0: 1}'
			}
		}
	},
	{
		reason: 'an entry named `__proto__` is not guarded, so an input that comes back keeps the key',
		status: 'declared',
		docs: 'of a `loose_object` input and of an entry named so',
		rows: {
			'entry named __proto__, own / *': { both: 'ok {a: "x"}', ours: 'ok {a: "x", __proto__: "p"}' }
		}
	},
	{
		reason:
			"`record` validates the value of every own key, so that of an own `__proto__` key too, and `keyed_record` the key as well, before leaving a key that is still `__proto__` out of a copy, where both drop it unread: the stricter answer, and the Rust crate's",
		status: 'declared',
		docs: '`record` validates the value of an own `__proto__` key',
		rows: {
			'keyed_record, own __proto__ key whose value is wrong': {
				both: 'ok {a: 1}',
				ours: 'fail at __proto__'
			},
			'keyed_record, own __proto__ key the key schema refuses': {
				both: 'ok {a: 1}',
				ours: 'fail at __proto__'
			},
			// and as an option of a union, which goes on to a later option whose
			// key schema takes it, and whose copy leaves it out
			"union[keyed_record, keyed_record], own __proto__ key the first option's key refuses": {
				both: 'ok {k0: null}',
				ours: 'ok {k0: {}}'
			},
			// and beside an option that fails, where both take the record
			"union[keyed_record, object of a bare check and a string], own __proto__ key the record's key refuses":
				{ both: 'ok {}', ours: 'fail at <root>' },
			'record, own __proto__ key whose value is wrong': {
				both: 'ok {a: 1}',
				ours: 'fail at __proto__'
			},
			// and a value after it that changes, where the copy leaves the key out
			'record, own __proto__ key whose value is wrong, then a value that changes': {
				both: 'ok {a: 2}',
				ours: 'fail at __proto__'
			},
			// and as an option of a union, which reports one issue at its own path
			'union[string, record], own __proto__ key whose value is wrong': {
				both: 'ok {a: 1}',
				ours: 'fail at <root>'
			},
			// and a check after it, which a pipe that stops at its first failing step doesn't run
			'a check after a record, own __proto__ key whose value is wrong': {
				both: 'fail at <root>',
				ours: 'fail at __proto__'
			},
			// and as an option of a union, which goes on to the next: the matrix case
			// of the rename path of the differential's `record_own_proto`, with no
			// row of the same behavior through other wrappers
			'union[record, check then a transform to null], own __proto__ key whose value is wrong': {
				both: 'ok {}',
				ours: 'ok null'
			},
			// and with a value of it this library refuses, as zod does, and valibot
			// takes, so where the key is renamed the two disagree
			'union[record(number), transform to undefined], own __proto__ key whose value is Infinity': {
				both: 'ok {}',
				ours: 'ok undefined'
			},
			// and to a later option that returns the input as it is, keeping the key
			'union[record, unknown], own __proto__ key whose value is wrong': {
				both: 'ok {}',
				ours: 'ok {__proto__: "x"}'
			}
		}
	},
	{
		reason:
			'an enumerable key the input inherits is still read through a `record` or `keyed_record` input that comes back, unvalidated, where a copy has only the own keys',
		status: 'declared',
		docs: 'an enumerable key a `record` or `keyed_record` input inherits, which is still read through it',
		rows: {
			'record, inherited key': { both: 'ok {a: 1}', ours: 'ok {a: 1} proto=other' },
			'keyed_record, inherited key': { both: 'ok {a: 1}', ours: 'ok {a: 1} proto=other' }
		}
	},
	{
		reason:
			'a hole of an array stays a hole in an array that comes back, where both write `undefined`',
		status: 'declared',
		docs: "an array's holes",
		rows: {
			'array of optionals, a hole': {
				both: 'ok ["x", undefined, "y"]',
				ours: 'ok ["x", <hole>, "y"]'
			}
		}
	},
	{
		reason:
			'a copy of an array is a `slice`, so a hole before the first item that changed stays a hole in it, where both write `undefined`',
		status: 'declared',
		docs: "an array copy's hole before the first item that changed",
		rows: {
			'array of optionals, a hole before an item that changes': {
				both: 'ok [undefined, "x!"]',
				ours: 'ok [<hole>, "x!"]'
			}
		}
	},
	{
		reason: 'an array that comes back keeps its own keys that are not items, where a copy has none',
		status: 'declared',
		docs: 'its own keys that are not items',
		rows: {
			'array with another key': { both: 'ok ["x"]', ours: 'ok ["x"] with {z: 1}' }
		}
	},
	{
		reason:
			"a copy of an array is a `slice`, so an instance of the input's `Array` subclass, where both give a plain array",
		status: 'declared',
		docs: 'before the first item that changed, and its subclass',
		rows: {
			'array of a subclass, an item changes': { both: 'ok ["x!"]', ours: 'ok ["x!"] proto=other' }
		}
	},
	{
		reason:
			"a failed `union` reports one issue, at its own path, where both report the issues of only one option that has the input's type at every depth and fails only a check inside, at their paths. By design: options are only probed, so one that fails builds no issue",
		status: 'declared',
		docs: 'A failed `union` reports one issue, at its own path',
		rows: {
			'union, an object option fails a check inside': { both: 'fail at a', ours: 'fail at <root>' },
			'union in an object, an object option fails a check inside': {
				both: 'fail at u.a',
				ours: 'fail at u'
			},
			'union, an array option fails a check inside': {
				both: 'fail at [0]',
				ours: 'fail at <root>'
			},
			'union, a record option fails a check inside': { both: 'fail at k', ours: 'fail at <root>' }
		}
	},
	{
		reason:
			'a failed `union` of one option reports one issue, at its own path, where both run the option as itself and report its issues at their paths. By design: a union reports its own issue whatever its count of options, and an option written alone reports its own',
		status: 'declared',
		docs: 'A failed `union` of one option reports one issue too',
		rows: {
			'union of one option, which fails': { both: 'fail at a', ours: 'fail at <root>' }
		}
	},
	{
		reason:
			'a `pipe` stops at its first failing step, so a check after a container whose item fails only a check is not run, where both run it and report it too. By design: a step runs only on a value every step before it accepted',
		status: 'declared',
		docs: 'A `pipe` stops at its first failing step',
		rows: {
			'a check after an object whose entry fails a check': {
				both: 'fail at <root>, a',
				ours: 'fail at a'
			},
			'a check after an array whose item fails a check': {
				both: 'fail at <root>, [0]',
				ours: 'fail at [0]'
			},
			'a check after a record whose value fails a check': {
				both: 'fail at <root>, k',
				ours: 'fail at k'
			}
		}
	},
	{
		reason:
			"`to_integer` reads Rust's integer grammar, where both read `Number`'s: it refuses `''`, white space without `trim` and U+FEFF with it, an exponent, hex, binary, and octal, a fraction even of `0`, and a trailing `.`, takes U+0085 with `trim`, and with `unsigned` refuses `-0`. By design: it reads what its consumers' Rust twins read, and `''` is no integer",
		status: 'declared',
		docs: "`to_integer` reads Rust's integer grammar, where both read `Number`'s",
		rows: {
			'to_integer, empty': { both: 'ok 0', ours: 'fail at <root>' },
			'to_integer, a space before': { both: 'ok 5', ours: 'fail at <root>' },
			'to_integer, a tab and a newline around': { both: 'ok 5', ours: 'fail at <root>' },
			'to_integer, U+FEFF before': { both: 'ok 5', ours: 'fail at <root>' },
			'to_integer, an exponent': { both: 'ok 1000', ours: 'fail at <root>' },
			'to_integer, hex': { both: 'ok 16', ours: 'fail at <root>' },
			'to_integer, binary': { both: 'ok 1', ours: 'fail at <root>' },
			'to_integer, octal': { both: 'ok 7', ours: 'fail at <root>' },
			'to_integer, a space alone': { both: 'ok 0', ours: 'fail at <root>' },
			'to_integer, a fraction of 0': { both: 'ok 1', ours: 'fail at <root>' },
			'to_integer, a trailing point': { both: 'ok 5', ours: 'fail at <root>' },
			'to_integer with trim, a space alone': { both: 'ok 0', ours: 'fail at <root>' },
			'to_integer with trim, empty': { both: 'ok 0', ours: 'fail at <root>' },
			'to_integer with trim, U+0085 before': { both: 'fail at <root>', ours: 'ok 5' },
			'to_integer with trim, U+FEFF before': { both: 'ok 5', ours: 'fail at <root>' },
			'to_integer unsigned, -0': { both: 'ok -0', ours: 'fail at <root>' },
			'to_integer entry, wrong / *': { both: 'ok {n: 1000}', ours: 'fail at n' }
		}
	},
	{
		reason:
			'`to_integer` gives `0` for a `-0`, where both give `-0`. By design: as Rust reads an integer, and as JSON writes one',
		status: 'declared',
		docs: '`to_integer` gives `0` for a `-0`',
		rows: {
			'to_integer, -0': { both: 'ok -0', ours: 'ok 0' },
			'to_integer, -000': { both: 'ok -0', ours: 'ok 0' }
		}
	},
	{
		reason:
			'a parse reports its first hundred failures as issues and counts the rest, where both report every one. By design: issues without a bound hold memory in the product of the input size and its depth',
		status: 'declared',
		docs: 'A parse reports its first hundred failures as issues',
		rows: {
			'array of strings, a hundred and one items wrong': {
				both: items_wrong(101),
				ours: items_wrong(100)
			}
		}
	},
	{
		reason:
			"a `tagged_union` finds its option by a map of each option's `literal` discriminator, so an option whose discriminator is another schema is never picked, where both take it. By design: the option is found in constant time, and a discriminator that is no `literal` is a `union`'s",
		status: 'declared',
		docs: 'An option of a `tagged_union` whose discriminator is no `literal` is never picked',
		rows: {
			'tagged_union, a literals discriminator': { both: 'ok {t: "a", x: "x"}', ours: 'fail at t' },
			'tagged_union, an optional(literal) discriminator': {
				both: 'ok {t: "a", x: "x"}',
				ours: 'fail at t'
			},
			'tagged_union, an optional(literal) discriminator, key missing': {
				both: 'ok {x: "x"}',
				ours: 'fail at t'
			}
		}
	}
] as const satisfies ReadonlyArray<ConformanceDifference>;

/** Where zod and valibot agree and this library differs. */
export const DIFFERENCES: ReadonlyArray<ConformanceDifference> = differences;

/** A declared row of `DIFFERENCES`, as the table writes it. */
export type ConformanceDifferencesRow = DifferenceRows<(typeof differences)[number]>;

// the keys of the rows of each difference, distributed over the union
type DifferenceRows<T> = T extends { status: 'declared'; rows: infer R } ? keyof R & string : never;

export interface ConformanceSide {
	/** Whose result this library's is, as `is_same_result` tells. */
	side: 'zod' | 'valibot' | 'neither' | 'both';
	zod: string;
	valibot: string;
	/** This library's result, where it isn't the text of its side's. Always given for `neither`. */
	ours?: string;
}

// the table, its row names kept as the type `ConformanceSidesRow`
const sides = {
	// arrays given to object and record schemas: valibot takes one as an object.
	// The first is a refusal by all three, which differ in the path
	'array / *': { side: 'zod', zod: 'fail at <root>', valibot: 'fail at a' },
	'array with the keys / *': { side: 'zod', zod: 'fail at <root>', valibot: 'ok {a: "x"}' },
	'array, all entries optional / *': { side: 'zod', zod: 'fail at <root>', valibot: 'ok {}' },
	'empty schema, array / *': { side: 'zod', zod: 'fail at <root>', valibot: 'ok {}' },
	'schema names length, array / *': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok {length: 0}'
	},
	'record, array': { side: 'zod', zod: 'fail at <root>', valibot: 'ok {}' },
	'keyed_record, array': { side: 'zod', zod: 'fail at <root>', valibot: 'ok {}' },
	'tagged_union, array': { side: 'zod', zod: 'fail at <root>', valibot: 'fail at t' },
	'tagged_union, array with the key': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok {t: "b", d: "D"}'
	},
	'rest, array': { side: 'zod', zod: 'fail at <root>', valibot: 'fail at a' },
	'rest, array with the key': { side: 'zod', zod: 'fail at <root>', valibot: 'ok {a: "x"}' },
	'rest, array, empty schema': { side: 'zod', zod: 'fail at <root>', valibot: 'ok {0: 1}' },

	// a discriminator that is missing, of an option that has other entries:
	// valibot stops at the discriminator
	'tagged_union, a literal(undefined) discriminator, key missing, an entry wrong': {
		side: 'zod',
		zod: 'fail at t, x',
		valibot: 'fail at t'
	},

	// the unknown keys of a loose object. An enumerable one the input inherits
	// zod copies and valibot drops: a copy here drops it, and an input that
	// comes back is neither's, as the key is still read through it, and not as
	// an own key
	'unknown inherited key / loose': {
		side: 'neither',
		zod: 'ok {a: "x", z: 1}',
		valibot: 'ok {a: "x"}',
		ours: 'ok {a: "x"} proto=other'
	},
	// in a copy beside an entry whose missing key zod lets through and valibot
	// refuses: zod's entry and valibot's copy
	'loose, a bare transform entry, key missing, an unknown inherited key, an entry that changes': {
		side: 'neither',
		zod: 'ok {a: null, b: "x"}',
		valibot: 'fail at z',
		ours: 'ok {a: null}'
	},
	'default + unknown inherited key / loose': {
		side: 'valibot',
		zod: 'ok {a: "x", d: "D", z: 1}',
		valibot: 'ok {a: "x", d: "D"}'
	},
	'unknown key named constructor / loose': {
		side: 'zod',
		zod: 'ok {a: "x", constructor: 1}',
		valibot: 'ok {a: "x"}'
	},
	'unknown key named prototype / loose': {
		side: 'zod',
		zod: 'ok {a: "x", prototype: 1}',
		valibot: 'ok {a: "x"}'
	},
	'default + unknown key named constructor / loose': {
		side: 'zod',
		zod: 'ok {a: "x", d: "D", constructor: 1}',
		valibot: 'ok {a: "x", d: "D"}'
	},
	// and beside a default zod fills in as it is, and valibot runs through its
	// schema
	'loose, a default of a transform, an unknown key named constructor': {
		side: 'zod',
		zod: 'ok {d: "x", constructor: 1}',
		valibot: 'ok {d: "T"}'
	},
	// and beside a default of `undefined`, whose missing key zod writes and
	// valibot leaves out: neither's, with zod on the key and valibot on the
	// default
	'loose, a default of undefined, an unknown key named constructor': {
		side: 'neither',
		zod: 'ok {d: undefined, constructor: 1}',
		valibot: 'ok {}',
		ours: 'ok {constructor: 1}'
	},
	'default + unknown key named prototype / loose': {
		side: 'zod',
		zod: 'ok {a: "x", d: "D", prototype: 1}',
		valibot: 'ok {a: "x", d: "D"}'
	},

	// the other keys of an object with a rest. An own key named `constructor` or
	// `prototype` valibot leaves out unread, and zod validates, as here
	'rest, own key named constructor': {
		side: 'zod',
		zod: 'ok {a: "x", constructor: 1}',
		valibot: 'ok {a: "x"}'
	},
	'rest, own key named prototype': {
		side: 'zod',
		zod: 'ok {a: "x", prototype: 1}',
		valibot: 'ok {a: "x"}'
	},
	'rest, own key named constructor, wrong': {
		side: 'zod',
		zod: 'fail at constructor',
		valibot: 'ok {a: "x"}'
	},
	'rest, own key named prototype, wrong': {
		side: 'zod',
		zod: 'fail at prototype',
		valibot: 'ok {a: "x"}'
	},
	'rest, a default, own key named constructor': {
		side: 'zod',
		zod: 'ok {a: "x", d: "D", constructor: 1}',
		valibot: 'ok {a: "x", d: "D"}'
	},
	// an enumerable key the input inherits zod validates and copies, and valibot
	// neither, as here: a copy leaves it out, and an input that comes back is
	// neither's, as the key is still read through it, as for a loose object
	'rest, a default, inherited key': {
		side: 'valibot',
		zod: 'ok {a: "x", d: "D", z: 1}',
		valibot: 'ok {a: "x", d: "D"}'
	},
	'rest, a default, inherited key, wrong': {
		side: 'valibot',
		zod: 'fail at z',
		valibot: 'ok {a: "x", d: "D"}'
	},
	'rest, inherited key': {
		side: 'neither',
		zod: 'ok {a: "x", z: 1}',
		valibot: 'ok {a: "x"}',
		ours: 'ok {a: "x"} proto=other'
	},
	'rest, inherited key, wrong': {
		side: 'neither',
		zod: 'fail at z',
		valibot: 'ok {a: "x"}',
		ours: 'ok {a: "x"} proto=other'
	},

	// an optional key under another schema: valibot needs the key
	'union[string, optional(number)] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'union[unknown, optional(string)] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'union[literal(undefined), optional(string)] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	// an option that fills a missing key in makes it optional, as in zod, so one
	// before it that needs the key is tried on the `undefined`, and the first
	// that matches is the union's, where valibot needs the key. An `undefined`
	// it gives leaves the key out, where zod writes it, as a missing key whose
	// entry gives `undefined` stays out of the output wherever it is
	'union[unknown, default] entry, key missing / *': {
		side: 'neither',
		zod: 'ok {a: undefined}',
		valibot: 'fail at a',
		ours: 'ok {}'
	},
	'union[unknown then a transform to "U", default] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "U"}',
		valibot: 'fail at a'
	},
	// and the same of a `memo_union`
	'memo_union[unknown, default] entry, key missing / *': {
		side: 'neither',
		zod: 'ok {a: undefined}',
		valibot: 'fail at a',
		ours: 'ok {}'
	},
	'memo_union[unknown then a transform to "U", default] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "U"}',
		valibot: 'fail at a'
	},
	// before an option that leaves the key `undefined` none is tried again, and
	// the key stays out, as in zod
	'union[unknown then a transform to "U", optional(string)] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	// the first option matches, a pipe that starts with an `optional`, whose
	// steps run under a `union` and whose transform's value is kept, as in
	// `union[number, optional(string) then a transform to "T"]`, where zod keeps
	// it too. Here zod leaves the key out, as another option lets it be missing
	'union[optional(string) then a transform to "T", optional(number)] entry, key missing / *': {
		side: 'neither',
		zod: 'ok {}',
		valibot: 'fail at a',
		ours: 'ok {a: "T"}'
	},
	// where the first option that matches a missing key gives `undefined`, none
	// is tried again and the key stays out, where zod tries the options before
	// it again when any option is a default, a default inside another union
	// among them, or when a transform follows the union, and keeps what they
	// give
	'union[unknown then a transform to "U", optional(string), default] entry, key missing / *': {
		side: 'neither',
		zod: 'ok {a: "U"}',
		valibot: 'fail at a',
		ours: 'ok {}'
	},
	'union[unknown then a transform to "U", optional(string)] then a transform entry, key missing / *':
		{
			side: 'neither',
			zod: 'ok {a: "U"}',
			valibot: 'fail at a',
			ours: 'ok {}'
		},
	'union[unknown then a transform to "U", default(optional(string), undefined)] entry, key missing / *':
		{
			side: 'neither',
			zod: 'ok {a: "U"}',
			valibot: 'fail at a',
			ours: 'ok {}'
		},
	// a union that fills the key in gives the one around it `undefined` when an
	// option before its default matches, and the outer tries none again, where
	// the same options in one union try the first again, as zod does for both
	'union[unknown then a transform to "U", union[string, unknown, default]] entry, key missing / *':
		{
			side: 'neither',
			zod: 'ok {a: "U"}',
			valibot: 'fail at a',
			ours: 'ok {}'
		},
	'union[unknown then a transform to "U", string, unknown, default] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "U"}',
		valibot: 'fail at a'
	},
	'nullable(optional(string)) entry, key missing / *': {
		side: 'zod',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'lazy(optional(string)) entry, key missing / *': {
		side: 'zod',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'nullable(default) entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "D"}',
		valibot: 'fail at a'
	},
	'lazy(default) entry, key missing / *': { side: 'zod', zod: 'ok {a: "D"}', valibot: 'fail at a' },
	// valibot's has a schema before it, which needs the key
	'bare transform entry, key missing / *': { side: 'zod', zod: 'ok {}', valibot: 'fail at a' },
	'bare transform to "T" entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'fail at a'
	},
	// and one under a union, a nullable, or a lazy, which zod runs on the
	// missing key, where valibot needs it
	'union[string, bare transform to "T"] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'fail at a'
	},
	'nullable(bare transform to "T") entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'fail at a'
	},
	'lazy(bare transform to "T") entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'fail at a'
	},
	// and a pipe that starts with one, whose steps zod runs on what it gives
	'transform to "T" then a transform entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T!"}',
		valibot: 'fail at a'
	},

	// a length check after an array whose item is wrong. zod checks the length
	// of an array too long before its items, and reports only that, and the
	// length of one too short after them, and reports both: valibot reports
	// the item, as here, where the pipe stops
	'a max_length after an array too long, an item wrong': {
		side: 'valibot',
		zod: 'fail at <root>',
		valibot: 'fail at [0]'
	},
	// with an infinity beside the item, which is an item wrong here as it is
	// zod's, and one valibot takes: the items valibot reports and that one
	'a max_length after an array too long, an Infinity item and an item wrong': {
		side: 'neither',
		zod: 'fail at <root>',
		valibot: 'fail at [1]',
		ours: 'fail at [0], [1]'
	},
	'a min_length after an array too short, an item wrong': {
		side: 'valibot',
		zod: 'fail at <root>, [0]',
		valibot: 'fail at [0]'
	},
	// the length of a string: zod's `max_length` counts a surrogate pair as
	// one, and valibot's counts UTF-16 code units, as `length` does here
	'max_length, a string of a surrogate pair': {
		side: 'valibot',
		zod: 'ok "\uD83D\uDE00"',
		valibot: 'fail at <root>'
	},

	// a check after an object with an unknown key: valibot stops at the unknown
	// key, as here, and zod runs the check and reports it beside the key
	'a check after an object with an unknown key': {
		side: 'valibot',
		zod: 'fail at <root> +unknown keys in <root>',
		valibot: 'fail +unknown keys in <root>'
	},
	// and after an object whose missing key is an `unknown`'s, then a check
	// that fails: valibot refuses the key and stops, as here, and zod runs the
	// entry's check on the `undefined`, and the check after the object
	'a check after an object of unknown then a check that fails, key missing': {
		side: 'valibot',
		zod: 'fail at <root>, a',
		valibot: 'fail at a'
	},

	// steps after an optional, with the key missing: valibot runs none and
	// leaves the key out, as here. zod runs them on the `undefined`, keeps what a
	// transform gave, and reports a step that fails beside one
	'optional(string) then a transform to "T" entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: "T"}',
		valibot: 'ok {}'
	},
	'message(optional(string)) then a transform to "T" entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: "T"}',
		valibot: 'ok {}'
	},
	'optional(string) then a check, then a transform to "T" entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: "T"}',
		valibot: 'ok {}'
	},
	'optional(default) then a transform to "T" entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: "T"}',
		valibot: 'ok {}'
	},
	'optional(string) then a transform, then a check that fails entry, key missing / *': {
		side: 'valibot',
		zod: 'fail at a',
		valibot: 'ok {}'
	},
	// as it does under a `message`, which hands it that it is the entry itself
	'message(optional(string) then a transform, then a check that fails) entry, key missing / *': {
		side: 'valibot',
		zod: 'fail at a',
		valibot: 'ok {}'
	},
	// under a schema that hands it the object and the key and not that, the
	// steps run on the `undefined`: a step that fails is reported, as valibot
	// refuses the key, and what a transform gives is kept, as in zod
	'nullable(optional(string) then a check that fails) entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'union[number, optional(string) then a check that fails] entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'nullable(message(optional(string) then a check that fails)) entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'message(nullable(optional(string) then a check that fails)) entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'lazy(optional(string) then a transform to "T") entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'fail at a'
	},
	'union[number, optional(string) then a transform to "T"] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'fail at a'
	},
	// after a nullable, a lazy, or a union that reaches an optional, and after
	// a default of `undefined`, the steps run on the `undefined`: a transform's
	// output is kept, as in zod, and a failure is reported, which zod drops
	'nullable(optional(string)) then a check that fails entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'nullable(optional(string)) then a transform to "T" entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'fail at a'
	},
	'lazy(optional(string)) then a check that fails entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'lazy(optional(string)) then a transform to "T" entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'fail at a'
	},
	'union[number, optional(string)] then a check that fails entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {}',
		valibot: 'fail at a'
	},
	'union[number, optional(string)] then a transform to "T" entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'fail at a'
	},
	'default of undefined then a check that fails entry, key missing / *': {
		side: 'zod',
		zod: 'fail at a',
		valibot: 'ok {}'
	},
	'default of undefined then a transform to "T" entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "T"}',
		valibot: 'ok {}'
	},

	// a default under an optional, and a default of `undefined`: zod fills them in
	'optional(default) entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: "D"}',
		valibot: 'ok {}'
	},
	'optional(default) entry, key undefined / *': {
		side: 'valibot',
		zod: 'ok {a: "D"}',
		valibot: 'ok {a: undefined}'
	},
	// and a default the optional holds under a nullable or a lazy
	'optional(nullable(default)) entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: "D"}',
		valibot: 'ok {}'
	},
	'optional(nullable(default)) entry, key undefined / *': {
		side: 'valibot',
		zod: 'ok {a: "D"}',
		valibot: 'ok {a: undefined}'
	},
	'optional(lazy(default)) entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: "D"}',
		valibot: 'ok {}'
	},
	'optional(lazy(default)) entry, key undefined / *': {
		side: 'valibot',
		zod: 'ok {a: "D"}',
		valibot: 'ok {a: undefined}'
	},
	'default of undefined entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: undefined}',
		valibot: 'ok {}'
	},
	// and of a schema that reaches another default, as itself or as an option
	// of a union, which zod doesn't run on its `undefined`
	'default of undefined of a default entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: undefined}',
		valibot: 'ok {}'
	},
	'default of undefined of union[number, default] entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: undefined}',
		valibot: 'ok {}'
	},
	// a pipe that starts with one leaves the key out when its steps give
	// `undefined`, as valibot does here, where zod writes it
	'default of undefined then a transform to undefined entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: undefined}',
		valibot: 'ok {}'
	},
	// a default whose steps give `undefined`, under a schema that lets the key
	// be missing in zod and not in valibot: the key stays out, as it does for
	// the pipe as the entry itself, where zod writes it and valibot refuses the
	// missing key
	'nullable(default then a transform to undefined) entry, key missing / *': {
		side: 'neither',
		zod: 'ok {a: undefined}',
		valibot: 'fail at a',
		ours: 'ok {}'
	},
	'lazy(default then a transform to undefined) entry, key missing / *': {
		side: 'neither',
		zod: 'ok {a: undefined}',
		valibot: 'fail at a',
		ours: 'ok {}'
	},
	'union[number, default then a transform to undefined] entry, key missing / *': {
		side: 'neither',
		zod: 'ok {a: undefined}',
		valibot: 'fail at a',
		ours: 'ok {}'
	},

	// a default that doesn't match its schema: zod fills it in as it is, as
	// here, and valibot runs it through the schema
	'default of a wrong value entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: 5}',
		valibot: 'fail at a'
	},
	'default of a wrong value entry, key undefined / *': {
		side: 'zod',
		zod: 'ok {a: 5}',
		valibot: 'fail at a'
	},
	'default_fn of a wrong value entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: 5}',
		valibot: 'fail at a'
	},
	'default_fn of a wrong value entry, key undefined / *': {
		side: 'zod',
		zod: 'ok {a: 5}',
		valibot: 'fail at a'
	},
	// and beside a default of `undefined`, whose missing key zod writes and
	// valibot leaves out: neither's, with zod on the one and valibot on the
	// other
	'a default of a wrong value entry and a default of undefined entry, keys missing / *': {
		side: 'neither',
		zod: 'ok {a: 1, d: undefined}',
		valibot: 'fail at a',
		ours: 'ok {a: 1}'
	},
	// a value given to a default whose schema gives `undefined`: zod fills the
	// default in, and valibot keeps the `undefined`, as here
	'a default of a transform to undefined then a check, a value given': {
		side: 'valibot',
		zod: 'ok "x"',
		valibot: 'fail at <root>'
	},
	'default_fn of a string then a transform entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "D"}',
		valibot: 'ok {a: "D!"}'
	},
	'default_fn of a string then a transform entry, key undefined / *': {
		side: 'zod',
		zod: 'ok {a: "D"}',
		valibot: 'ok {a: "D!"}'
	},
	// so what it makes is filled in as it is, the one made, where valibot's
	// array schema copies it
	'default_fn of an array entry, the one made': {
		side: 'zod',
		zod: 'ok true',
		valibot: 'ok false'
	},
	// a default made by a function, under another schema, as a `with_default` is
	'optional(default_fn) entry, key missing / *': {
		side: 'valibot',
		zod: 'ok {a: "D"}',
		valibot: 'ok {}'
	},
	'optional(default_fn) entry, key undefined / *': {
		side: 'valibot',
		zod: 'ok {a: "D"}',
		valibot: 'ok {a: undefined}'
	},
	'nullable(default_fn) entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "D"}',
		valibot: 'fail at a'
	},
	'lazy(default_fn) entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "D"}',
		valibot: 'fail at a'
	},
	'union[unknown, default_fn] entry, key missing / *': {
		side: 'neither',
		zod: 'ok {a: undefined}',
		valibot: 'fail at a',
		ours: 'ok {}'
	},
	'union[unknown then a transform to "U", default_fn] entry, key missing / *': {
		side: 'zod',
		zod: 'ok {a: "U"}',
		valibot: 'fail at a'
	},

	// an entry named `__proto__`: zod neither reads nor writes it. The others
	// read `Object.prototype` for it when the input lacks the key, and set the
	// output's prototype by writing it
	'entry named __proto__, missing / *': {
		side: 'valibot',
		zod: 'ok {a: "x"}',
		valibot: 'fail at __proto__'
	},
	'entry named __proto__, own object, beside a default / *': {
		side: 'valibot',
		zod: 'ok {d: "D"}',
		valibot: 'ok {d: "D"} proto=other'
	},

	// what a record is given: zod refuses a symbol key, whatever its value, and a
	// class instance
	'record, symbol key': {
		side: 'valibot',
		zod: 'fail at Symbol(sym)',
		valibot: 'ok {a: 1}',
		ours: 'ok {a: 1, Symbol(sym): "x"}'
	},
	'record, symbol key whose value is right': {
		side: 'valibot',
		zod: 'fail at Symbol(sym)',
		valibot: 'ok {a: 1}',
		ours: 'ok {a: 1, Symbol(sym): 2}'
	},
	// an own key of a record named `constructor` or `prototype`: valibot leaves it
	// out unread, and zod validates it, as here
	'record, own key named constructor': {
		side: 'zod',
		zod: 'ok {a: 1, constructor: 2}',
		valibot: 'ok {a: 1}'
	},
	'record, own key named constructor, wrong': {
		side: 'zod',
		zod: 'fail at constructor',
		valibot: 'ok {a: 1}'
	},
	'record, own key named prototype, wrong': {
		side: 'zod',
		zod: 'fail at prototype',
		valibot: 'ok {a: 1}'
	},
	'record, class instance': {
		side: 'valibot',
		zod: 'fail at <root>',
		valibot: 'ok {a: "x"}',
		ours: 'ok {a: "x"} proto=other'
	},
	// and a keyed_record, which reads them as a record does
	'keyed_record, symbol key': {
		side: 'valibot',
		zod: 'fail at Symbol(sym)',
		valibot: 'ok {a: 1}',
		ours: 'ok {a: 1, Symbol(sym): "x"}'
	},
	'keyed_record, class instance': {
		side: 'valibot',
		zod: 'fail at <root>',
		valibot: 'ok {a: "x"}',
		ours: 'ok {a: "x"} proto=other'
	},
	'keyed_record, own key named constructor': {
		side: 'zod',
		zod: 'ok {a: 1, constructor: 2}',
		valibot: 'ok {a: 1}'
	},
	'keyed_record, own key named constructor, wrong': {
		side: 'zod',
		zod: 'fail at constructor',
		valibot: 'ok {a: 1}'
	},

	// a key a keyed_record refuses: zod reads nothing more of it, so its value
	// is not validated, a check after it is not run, and a union with it as an
	// option reports the union, where valibot validates the value, runs the
	// check, and reports the key in a union whose one option of the input's type
	// it is
	'keyed_record of objects, a key wrong and its value wrong': {
		side: 'zod',
		zod: 'fail at B',
		valibot: 'fail at B, B.a'
	},
	'a check after a keyed_record, a key wrong': {
		side: 'zod',
		zod: 'fail at B',
		valibot: 'fail at <root>, B'
	},
	'union[string, keyed_record], a key wrong': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'fail at B'
	},
	// a key outside a finite set of keys: zod reports one unknown key of the
	// object, and valibot the key, as here
	'keyed_record of literals keys, a key outside': {
		side: 'valibot',
		zod: 'fail +unknown keys in <root>',
		valibot: 'fail at c'
	},
	'keyed_record of a literal key, another key': {
		side: 'valibot',
		zod: 'fail +unknown keys in <root>',
		valibot: 'fail at y'
	},
	// where the value under such a key is wrong too, valibot reports it beside
	// the key: here the value of a key that failed is not read, nor run
	'keyed_record of literals keys, a key outside, its value wrong': {
		side: 'neither',
		zod: 'fail +unknown keys in <root>',
		valibot: 'fail at c, c.x',
		ours: 'fail at c'
	},
	'keyed_record of a literal key, another key, its value wrong': {
		side: 'neither',
		zod: 'fail +unknown keys in <root>',
		valibot: 'fail at y, y.[0]',
		ours: 'fail at y'
	},
	// and one named `constructor`, which valibot leaves out unread, and which
	// here is a key refused, as any other outside the set
	'keyed_record of literals keys, a key named constructor outside': {
		side: 'neither',
		zod: 'fail +unknown keys in <root>',
		valibot: 'ok {a: 1}',
		ours: 'fail at constructor'
	},

	// the infinities, which valibot's `number` takes: zod's refuses them, as here
	'number, Infinity': { side: 'zod', zod: 'fail at <root>', valibot: 'ok Infinity' },
	'number, -Infinity': { side: 'zod', zod: 'fail at <root>', valibot: 'ok -Infinity' },
	'number, 1e999 parsed': { side: 'zod', zod: 'fail at <root>', valibot: 'ok Infinity' },
	'number entry, -1e999 parsed / *': {
		side: 'zod',
		zod: 'fail at a',
		valibot: 'ok {a: -Infinity}'
	},
	'array of numbers, an Infinity': {
		side: 'zod',
		zod: 'fail at [1]',
		valibot: 'ok [1, Infinity]'
	},

	// the format tests, whose grammars `docs/formats.md` gives with the order
	// of what decides a side. A UUID: zod refuses a version or variant outside
	// the RFC's, as here, and the max UUID in any case but lower, where valibot
	// takes it, as here
	'uuid, version 0': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "123e4567-e89b-02d3-a456-426614174000"'
	},
	'uuid, version 9': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "123e4567-e89b-92d3-a456-426614174000"'
	},
	'uuid, version f': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "123e4567-e89b-f2d3-a456-426614174000"'
	},
	'uuid, variant 7': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "123e4567-e89b-42d3-7456-426614174000"'
	},
	'uuid, variant c': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "123e4567-e89b-42d3-c456-426614174000"'
	},
	'uuid, max uppercase': {
		side: 'valibot',
		zod: 'fail at <root>',
		valibot: 'ok "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF"'
	},
	'uuid, max mixed case': {
		side: 'valibot',
		zod: 'fail at <root>',
		valibot: 'ok "ffffffff-FFFF-ffff-FFFF-ffffffffffff"'
	},
	// a date and time: valibot refuses a fraction past 9 digits, as here, and
	// takes an offset, a space for the `T`, and a day the month doesn't have,
	// where zod refuses them, as here
	'iso_datetime, a fraction of 10': {
		side: 'valibot',
		zod: 'ok "2024-01-01T00:00:00.1234567890Z"',
		valibot: 'fail at <root>'
	},
	'iso_datetime, a fraction of 30': {
		side: 'valibot',
		zod: 'ok "2024-01-01T00:00:00.123456789012345678901234567890Z"',
		valibot: 'fail at <root>'
	},
	'iso_datetime, an offset': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "2024-01-01T00:00:00+01:00"'
	},
	'iso_datetime, offset -00:00': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "2024-01-01T00:00:00-00:00"'
	},
	'iso_datetime, an offset with no colon': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "2024-01-01T00:00:00+0100"'
	},
	'iso_datetime, an offset of an hour': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "2024-01-01T00:00:00+01"'
	},
	'iso_datetime, a space before the offset': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "2024-01-01T00:00:00 +01:00"'
	},
	'iso_datetime, a space': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "2024-01-01 00:00:00Z"'
	},
	'iso_datetime, February 30': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "2024-02-30T00:00:00Z"'
	},
	'iso_datetime, February 29 of 2023': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "2023-02-29T00:00:00Z"'
	},
	'iso_datetime, February 29 of 1900': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "1900-02-29T00:00:00Z"'
	},
	'iso_datetime, April 31': {
		side: 'zod',
		zod: 'fail at <root>',
		valibot: 'ok "2024-04-31T00:00:00Z"'
	}
} satisfies Record<string, ConformanceSide>;

/** A row of `SIDES`, as the table writes it. */
export type ConformanceSidesRow = keyof typeof sides;

/** Where zod and valibot disagree: which of them this library goes with. */
export const SIDES: Record<ConformanceSidesRow, ConformanceSide> = sides;

/**
 * The bold leads of the list in `docs/design.md` of where zod and valibot
 * disagree, in its order: which of them this library goes with, on what. The
 * conformance test holds the list to these both ways, so a bullet is added to
 * or dropped from both.
 */
export const SIDES_LEADS: ReadonlyArray<string> = [
	"Zod on a default that doesn't match its schema.",
	'Zod on an optional key under another schema.',
	'Zod or neither on the options of a `union` before one that fills the key in.',
	'Valibot on the steps after an `optional`.',
	'Zod or Valibot on the steps after another schema that let the key through.',
	'Zod or Valibot on a `pipe` that starts with an `optional` under a `nullable`, a `lazy`, or a `union`.',
	'Zod on the entries of a `tagged_union` option whose discriminator is missing.',
	'Valibot on a default under an `optional`.',
	'Zod on an own key named `constructor` or `prototype`',
	'Valibot on a key the input inherits',
	'Valibot on an unknown key the input inherits',
	'Neither on that key in a `loose_object` input that comes back.',
	'Zod on an unknown key named `constructor` or `prototype`',
	'Valibot on an entry named `__proto__`.',
	'Zod on an array.',
	'Valibot on what a `record` or a `keyed_record` is given.',
	'Valibot on a length check after an array whose item fails.',
	'Valibot on a check after an object with an unknown key.',
	'Valibot on a check after an object whose `unknown` then a check that fails has its key missing.',
	'Valibot on the length of a string.',
	'Zod on an own key of a `record` or a `keyed_record` named `constructor` or `prototype`.',
	'Zod on a key a `keyed_record` refuses.',
	'Valibot on a key outside the finite keys of a `keyed_record`.',
	'Zod on the infinities.',
	"Zod on a UUID's version and variant.",
	'Valibot on the max UUID in uppercase.',
	'Valibot on a fraction of a second past 9 digits.',
	"Zod on an offset, a space for the `T`, and a day the month doesn't have."
];

/**
 * What arktype and typebox did with the cases that name them in `also`.
 * They are not part of the rule: nothing here is right or wrong, and the
 * results are pinned so that an upgrade which changes one shows. Of a refusal
 * only the verdict is kept. typebox has no object that drops unknown keys.
 */
export const INFORMATIONAL: Record<string, Partial<Record<InformationalLibName, string>>> = {
	'exact / strip': { arktype: 'ok {a: "x", b: "y"}' },
	'exact / strict': { arktype: 'ok {a: "x", b: "y"}', typebox: 'ok {a: "x", b: "y"}' },
	'exact / loose': { arktype: 'ok {a: "x", b: "y"}', typebox: 'ok {a: "x", b: "y"}' },
	'optional missing / strip': { arktype: 'ok {a: "x"}' },
	'optional missing / strict': { arktype: 'ok {a: "x"}', typebox: 'ok {a: "x"}' },
	'optional missing / loose': { arktype: 'ok {a: "x"}', typebox: 'ok {a: "x"}' },
	// arktype's optional key may be missing and may not be `undefined`
	'optional undefined / strip': { arktype: 'fail' },
	'optional undefined / strict': { arktype: 'fail', typebox: 'ok {a: "x", b: undefined}' },
	'optional undefined / loose': { arktype: 'fail', typebox: 'ok {a: "x", b: undefined}' },
	'required missing / strip': { arktype: 'fail' },
	'required missing / strict': { arktype: 'fail', typebox: 'fail' },
	'required missing / loose': { arktype: 'fail', typebox: 'fail' },
	'unknown key / strip': { arktype: 'ok {a: "x"}' },
	'unknown key / strict': { arktype: 'fail', typebox: 'fail' },
	'unknown key / loose': { arktype: 'ok {a: "x", z: 1}', typebox: 'ok {a: "x", z: 1}' },
	'array / strip': { arktype: 'fail' },
	'array / strict': { arktype: 'fail', typebox: 'fail' },
	'array / loose': { arktype: 'fail', typebox: 'fail' },
	'empty schema, empty object / strip': { arktype: 'ok {}' },
	'empty schema, empty object / strict': { arktype: 'ok {}', typebox: 'ok {}' },
	'empty schema, empty object / loose': { arktype: 'ok {}', typebox: 'ok {}' },
	'default missing / *': { arktype: 'ok {a: "x", d: "D"}' },
	'default + unknown key / strip': { arktype: 'ok {a: "x", d: "D"}' },
	'default + unknown key / strict': { arktype: 'fail' },
	// a copy of the input with the default after it, so in the input's order
	'default + unknown key / loose': { arktype: 'ok {z: 1, a: "x", d: "D"}' },
	rest: { typebox: 'ok {a: "x", z: 1}' },
	'rest, a key wrong': { typebox: 'fail' },
	'rest, array': { typebox: 'fail' },
	// arktype's `string.uuid` and `string.date.iso`, and typebox's `uuid` and
	// `date-time` formats
	'uuid, v1': {
		arktype: 'ok "123e4567-e89b-12d3-a456-426614174000"',
		typebox: 'ok "123e4567-e89b-12d3-a456-426614174000"'
	},
	'uuid, v4': {
		arktype: 'ok "123e4567-e89b-42d3-a456-426614174000"',
		typebox: 'ok "123e4567-e89b-42d3-a456-426614174000"'
	},
	'uuid, v7': {
		arktype: 'ok "017f22e2-79b0-7cc3-98c4-dc0c0c07398f"',
		typebox: 'ok "017f22e2-79b0-7cc3-98c4-dc0c0c07398f"'
	},
	'uuid, v8': {
		arktype: 'ok "123e4567-e89b-82d3-a456-426614174000"',
		typebox: 'ok "123e4567-e89b-82d3-a456-426614174000"'
	},
	'uuid, version 0': { arktype: 'fail', typebox: 'ok "123e4567-e89b-02d3-a456-426614174000"' },
	'uuid, version 9': { arktype: 'fail', typebox: 'ok "123e4567-e89b-92d3-a456-426614174000"' },
	'uuid, version f': { arktype: 'fail', typebox: 'ok "123e4567-e89b-f2d3-a456-426614174000"' },
	'uuid, variant 7': { arktype: 'fail', typebox: 'ok "123e4567-e89b-42d3-7456-426614174000"' },
	'uuid, variant c': { arktype: 'fail', typebox: 'ok "123e4567-e89b-42d3-c456-426614174000"' },
	'uuid, variant B': {
		arktype: 'ok "123e4567-e89b-42d3-B456-426614174000"',
		typebox: 'ok "123e4567-e89b-42d3-B456-426614174000"'
	},
	'uuid, uppercase v4': {
		arktype: 'ok "123E4567-E89B-42D3-A456-426614174000"',
		typebox: 'ok "123E4567-E89B-42D3-A456-426614174000"'
	},
	'uuid, nil': {
		arktype: 'ok "00000000-0000-0000-0000-000000000000"',
		typebox: 'ok "00000000-0000-0000-0000-000000000000"'
	},
	'uuid, max': {
		arktype: 'ok "ffffffff-ffff-ffff-ffff-ffffffffffff"',
		typebox: 'ok "ffffffff-ffff-ffff-ffff-ffffffffffff"'
	},
	'uuid, max uppercase': {
		arktype: 'ok "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF"',
		typebox: 'ok "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF"'
	},
	'uuid, max mixed case': {
		arktype: 'ok "ffffffff-FFFF-ffff-FFFF-ffffffffffff"',
		typebox: 'ok "ffffffff-FFFF-ffff-FFFF-ffffffffffff"'
	},
	'uuid, braced': { arktype: 'fail', typebox: 'fail' },
	'uuid, no dashes': { arktype: 'fail', typebox: 'fail' },
	'uuid, a urn': { arktype: 'fail', typebox: 'fail' },
	'uuid, a trailing newline': { arktype: 'fail', typebox: 'fail' },
	'uuid, a fullwidth digit': { arktype: 'fail', typebox: 'fail' },
	'uuid, too short': { arktype: 'fail', typebox: 'fail' },
	'uuid, too long': { arktype: 'fail', typebox: 'fail' },
	'uuid, a number': { arktype: 'fail', typebox: 'fail' },
	'uuid, an array of a uuid': { arktype: 'fail', typebox: 'fail' },
	'uuid, null': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, midnight': {
		arktype: 'ok "2024-01-01T00:00:00Z"',
		typebox: 'ok "2024-01-01T00:00:00Z"'
	},
	'iso_datetime, a fraction of 1': {
		arktype: 'ok "2024-01-01T00:00:00.1Z"',
		typebox: 'ok "2024-01-01T00:00:00.1Z"'
	},
	'iso_datetime, a fraction of 9': {
		arktype: 'ok "2024-01-01T00:00:00.123456789Z"',
		typebox: 'ok "2024-01-01T00:00:00.123456789Z"'
	},
	'iso_datetime, a fraction of 10': {
		arktype: 'ok "2024-01-01T00:00:00.1234567890Z"',
		typebox: 'ok "2024-01-01T00:00:00.1234567890Z"'
	},
	'iso_datetime, a fraction of 30': {
		arktype: 'ok "2024-01-01T00:00:00.123456789012345678901234567890Z"',
		typebox: 'ok "2024-01-01T00:00:00.123456789012345678901234567890Z"'
	},
	'iso_datetime, an empty fraction': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, a comma fraction': { arktype: 'ok "2024-01-01T00:00:00,5Z"', typebox: 'fail' },
	'iso_datetime, an offset': {
		arktype: 'ok "2024-01-01T00:00:00+01:00"',
		typebox: 'ok "2024-01-01T00:00:00+01:00"'
	},
	'iso_datetime, offset -00:00': {
		arktype: 'ok "2024-01-01T00:00:00-00:00"',
		typebox: 'ok "2024-01-01T00:00:00-00:00"'
	},
	'iso_datetime, an offset with no colon': {
		arktype: 'ok "2024-01-01T00:00:00+0100"',
		typebox: 'fail'
	},
	'iso_datetime, an offset of an hour': { arktype: 'ok "2024-01-01T00:00:00+01"', typebox: 'fail' },
	'iso_datetime, a space before the offset': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, no seconds': { arktype: 'ok "2024-01-01T00:00Z"', typebox: 'fail' },
	'iso_datetime, local': { arktype: 'ok "2024-01-01T00:00:00"', typebox: 'fail' },
	'iso_datetime, lowercase t': { arktype: 'fail', typebox: 'ok "2024-01-01t00:00:00Z"' },
	'iso_datetime, lowercase z': {
		arktype: 'ok "2024-01-01T00:00:00z"',
		typebox: 'ok "2024-01-01T00:00:00z"'
	},
	'iso_datetime, a space': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, February 30': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, February 29 of 2023': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, February 29 of 2024': {
		arktype: 'ok "2024-02-29T00:00:00Z"',
		typebox: 'ok "2024-02-29T00:00:00Z"'
	},
	'iso_datetime, February 29 of 2000': {
		arktype: 'ok "2000-02-29T00:00:00Z"',
		typebox: 'ok "2000-02-29T00:00:00Z"'
	},
	'iso_datetime, February 29 of 1900': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, February 29 of 0000': {
		arktype: 'ok "0000-02-29T00:00:00Z"',
		typebox: 'ok "0000-02-29T00:00:00Z"'
	},
	'iso_datetime, April 31': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, month 13': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, month 00': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, day 00': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, hour 24': { arktype: 'ok "2024-01-01T24:00:00Z"', typebox: 'fail' },
	'iso_datetime, minute 60': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, a leap second': { arktype: 'fail', typebox: 'ok "2024-01-01T23:59:60Z"' },
	'iso_datetime, year 0000': {
		arktype: 'ok "0000-01-01T00:00:00Z"',
		typebox: 'ok "0000-01-01T00:00:00Z"'
	},
	'iso_datetime, an expanded year': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, a trailing newline': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, fullwidth digits': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, a number': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, an array of a datetime': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, null': { arktype: 'fail', typebox: 'fail' },
	'iso_datetime, a Date': { arktype: 'fail', typebox: 'fail' }
};

/**
 * A table by row, its ` / *` keys written out.
 *
 * @throws Error - when a row is in the table twice
 */
export const expand_conformance_table = <TValue>(
	table: Record<string, TValue>
): Map<string, TValue> => {
	const by_row: Map<string, TValue> = new Map();
	for (const [key, value] of Object.entries(table)) {
		const names = key.endsWith(' / *')
			? CONFORMANCE_FLAVORS.map((flavor) => key.slice(0, -1) + flavor)
			: [key];
		for (const name of names) {
			if (by_row.has(name)) throw Error(`"${name}" is in a table twice`);
			by_row.set(name, value);
		}
	}
	return by_row;
};

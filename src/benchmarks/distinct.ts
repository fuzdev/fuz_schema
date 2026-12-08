/**
 * What a module in `libs/distinct/` exports: every scenario of its library's
 * module in `libs/` as a factory that takes an index, and builds the
 * scenario's schema with one more optional key, of a string, named for the
 * index. No two indexes give the same definition, as no two schemas of an app
 * are the same definition, which the figures of what a schema costs to build
 * and to hold are read from: creation in `allocations.ts`, and retained heap
 * per further schema in `heap.ts`.
 *
 * Read from a scenario's one definition built again and again, those figures
 * were of less than an app pays: a library that keeps the schema of a
 * definition hands the one it built back, as ArkType does for a `type`, and
 * the engine shares between objects of one shape what objects of different
 * shapes each hold.
 *
 * What the figures still are not, with the measurements of each, is in
 * `docs/benchmarks.md` § Distinct definitions. In short: the key is first in
 * its object, so the engine shares no shape between two definitions, which
 * with the key's own entry is about a kilobyte of every library's figure per
 * further schema; the definitions differ by that key and no more; a scenario
 * with no object, `DISTINCT_UNVARIED`, has no key to add and builds its one
 * definition; and a library built ahead of time has no factory to call with
 * an index, so its build writes each definition out, see `built_libs.ts`,
 * and it has no figure of creation.
 *
 * The scenario modules are not these: a bundle, a parse, and a cold start are
 * of a scenario's factory in `libs/`, whose text a varying key would add to.
 * `src/test/benchmarks.test.ts` holds each factory here to its scenario's
 * verdicts and to the text of the factory it is written from.
 *
 * @module
 */

import type { ScenarioName, ScenarioRunner } from './scenarios.ts';

/** A scenario's factory by index: the runner of its schema with the key the index names. */
export type DistinctFactory = (i: number) => ScenarioRunner;

/** What a module in `libs/distinct/` exports. */
export type DistinctModule = Record<`distinct_${ScenarioName}`, DistinctFactory>;

/** The scenarios with no object to add a key to, whose factories build one definition. */
export const DISTINCT_UNVARIED: ReadonlyArray<ScenarioName> = ['string', 'union'];

/**
 * The key a factory adds for an index, as the modules write it, but for a
 * library that marks an optional key in its name.
 */
export const to_distinct_key = (i: number): string => `v${i}`;

# Grading a change

```bash
npm run grade                                   # the working tree against HEAD
npm run grade -- --against HEAD~2 --filter each/union
npm run grade -- --against-file path/to/old_schema.ts
npm run grade -- --new-file path/to/variant.ts  # a file as the graded version
npm run grade -- --runs 6                       # more runs, for a smaller change
npm run grade -- --alone object/                # which cases also run alone
npm run grade -- --apart each/                  # which cases also run a version to a process
npm run grade -- --slice 2                      # longer timing slices
npm run grade -- --no-process                   # skip retained heap and cold start
npm run grade -- --class correctness            # price the bytes as a fix for correctness
npm run grade -- --class security               # price the bytes as a fix for security
npm run grade -- --class feature                # price the bytes as a new export
npm run grade -- --replay .gro/grade/<start>    # read a finished grade again, measuring nothing
```

`grade` compares a version of `schema.ts`, the working tree's unless
`--new-file` names one, with a baseline, from git or from a file. Before it
starts, it prints what it expects to take, with the machine's state:

- Node's version and the load average
- each CPU's clock, if `/proc/cpuinfo` gives it
- the first CPU's frequency governor, scaling driver, and
  energy-performance preference, and whether the CPUs may boost, if `/sys`
  gives them

A timing taken under load reads a wider A/A. When it is done it prints the
verdict first: the rule lines and the lists of cases slower, faster, and
marked, with the machine's state at the end. The tables come after, and it
writes the whole report, every case's readings with it, to
`.gro/grade/report.json`.

Each grade has a directory of its own, `.gro/grade/<start>/`, named for the
time it started, which the next grade leaves. It holds:

- a copy of its report
- its record, which `--replay` reads, [below](#replay)
- in `jobs/`, every job a process was given and what that process printed,
  every round of every instance, numbered from 0 in the order they started

The report says what the grade ran on and with: the host, the CPU's model,
Node's and V8's versions, the comparison libraries' and the bundler's, the
commit of the working tree and whether it had changes, the commit
`--against` resolved to, a hash of each version's `schema.ts` as it was
loaded, the args, the grade's directory, and when it started and ended. The
tables report, per [case](benchmarks.md#scenarios-and-cases):

- time per parse, the graded version over the baseline, beside its floor
- heap bytes allocated per parse
- whether the output is the input itself or a copy

each summarized by group and by path (what the parse does: return the input,
return a copy, build issues, or probe), then bundle size, retained heap per
scenario and per export, and cold start.

A case the baseline lacks, like one for a new export, or gives another verdict
on is measured for the graded version alone and reported in a table of its
own, `cases not compared`. No summary, A/A, rule, or list reads it, and the
matrix measures it after every case both versions have:
[benchmarks.md](benchmarks.md#extending) says how to add one.

Bytes are the figures in [`sizes.json`](benchmarks.md#the-whole-library), for
both versions:

- a table of the scenarios, each beside Valibot's bundle of the same
  scenario, and `all` for the scenarios together
- a table of the exports: `parse` alone, each other export's `last in` and
  `alone`, and `library`, every runtime export in one bundle

Each figure is core or opt-in, [below](#bytes). The export table lists
`parse` and each figure of an export that moved past the jitter, or that one
version lacks, and counts the exports it leaves out. `all` and `library` are
reported only: no rule reads them, and the opt-in verdict prints `library`'s
delta beside it. A scenario the baseline's scenario module has no factory
for, like one added since, is measured for the graded version alone, in the
bundle table and in retained heap, and compared on nothing: `all` then covers
the scenarios both have, so its delta is the change's, and the backstop is
still read on every scenario of one schema.

When a change targets a path no case isolates, add the case first.

## Flags

| flag                         | default                        | meaning                                                                                                                        |
| ---------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `--filter <part>`            | every case                     | measure and report only the cases whose name includes this                                                                     |
| `--against <ref>`            | `HEAD`                         | the git ref the baseline is taken from: its `schema.ts`, and its scenario module for bundle size, retained heap, and cold start |
| `--against-file <path>`      | none                           | a file as the baseline, instead of a git ref                                                                                   |
| `--against-libs-file <path>` | the working tree's             | the scenario module of a baseline given with `--against-file`, for one with another API. An error without `--against-file`      |
| `--new-file <path>`          | the working tree's `schema.ts` | a file as the graded version                                                                                                   |
| `--runs <n>`                 | 4                              | how many times the whole of the timing is repeated: an even count has each version loaded first equally often                  |
| `--alone [part]`             | `real/`                        | which cases also get processes of their own: those whose name includes this, and every case when given with no value           |
| `--no-alone`                 | off                            | no case runs alone                                                                                                             |
| `--apart [part]`             | a few cases, below             | which cases are also timed a version to a process: those whose name includes this, and every case when given with no value      |
| `--no-apart`                 | off                            | no case runs apart                                                                                                             |
| `--slice <ms>`               | 1                              | milliseconds one timing slice of one instance lasts                                                                            |
| `--samples <n>`              | 15                             | the cold-start rounds kept                                                                                                     |
| `--class <class>`            | `speed`                        | what the change is for, which prices its bytes: `speed`, `correctness`, `security`, or `feature`, [below](#bytes)              |
| `--bundle`                   | on                             | measure bundle size, and read rules 4 and 5 on it                                                                              |
| `--no-bundle`                | off                            | skip bundle size, and with it the verdicts of rules 4 and 5                                                                    |
| `--process`                  | on                             | measure retained heap and cold start, in processes of their own, and read rule 9 on them                                       |
| `--no-process`               | off                            | skip retained heap and cold start, and with them the verdict of rule 9                                                         |
| `--replay <dir>`             | none                           | measure nothing: read the grade whose record and jobs are in this directory again, [below](#replay)                            |

The exit code is 0 whatever the verdicts, and nonzero only when the grade
could not run:

- a positional arg, which it refuses, naming `--filter`
- another grade measuring in the same checkout
- a process that failed
- the file the bundles and the retained heap are built from changed
- a `--replay` of a directory it can't read

The bundles and the retained heap are built from the working tree's
`schema.ts` when no `--new-file` is given, read as it is then and not from
the copy timed. So a grade compares the file's hash with the one taken at
the start, before each of the two and after it, and stops if they differ,
rather than give the bytes or the heap of another file than the timing. With
`--new-file` the file is the grader's own copy under `.gro/grade/`, which
changes only if something else writes there.

Two grades at once in one checkout would write the same copies of the two
versions under `.gro/grade/`, which each other's processes load. So a grade
holds `.gro/grade/lock`, the pid of its process, from before it writes the
copies to its end, and one started while another holds it is refused. A
lock whose process is not running, like one a killed grade leaves, is taken
over with a note. If another process has since taken its pid, remove the
lock by hand, as the refusal says. `--replay` measures nothing and takes no
lock.

### Replay

A grade writes what it is and what it measured, except its jobs, to
`record.json` in its directory: its args and setup, the cases and which of
them ran alone and apart, the bundles, the retained heap, cold start, and the
number of each job's files in `jobs/`, by what the job was. `--replay <dir>`
reads a grade's directory, or any that holds a `record.json` and a `jobs/`
beside it, prints the verdict and the tables, and writes the report to
`report_replay.json` there, starting no process. It reads by the rules as
they are in the working tree, so a grade can be read again after a rule
changes, and its report is the grade's own when the rules are the same. A
directory that is not there, has no `record.json`, or lacks a job the record
names is refused with what is missing, as is a record without a field the
reading needs, by its name. A record from before the count of the realistic
cases was kept reads a subset without that count.
`src/benchmarks/grade_read.ts` is the reading, which
`src/test/grade_read.test.ts` holds to grades made up for it.

The grader builds the schemas of its own args with the working tree's
`schema.ts` and `meta.ts`, whatever `--new-file` names: a working tree whose
`schema.ts` doesn't load stops it at start, and one that parses wrong
misreads its args.

## How it measures

**Instances.** A timing process of `matrix` or `alone` loads each version
`INSTANCES` times over (`grade_plan.ts`), as module instances with their own
functions. Two instances of one file don't read the same. On a case here and
there one settles several percent from another, sometimes more than a tenth,
and stays there for the life of the process, and the next process draws again.
So one instance of each version is one draw of each, and their difference can
be all draw. What the instances of one version differ by is the noise, measured
in the same process at the same moment as the difference between the versions.
Each case's time is printed beside a floor read from it, and each summary's
beside an A/A.

**Regimes.** A case is timed in up to three programs, and all are real:

- **matrix**: one process runs every case before it times any, so every call
  site in the library has seen many schemas, as in an app. It answers what a
  change costs code that is shared. The `create` cases call a library
  instance of their own, so a creation in `matrix` is timed in factories
  that have seen only the `create` group's schemas, not the matrix's, see
  [benchmarks.md](benchmarks.md).
- **alone**: one process per case, which builds the groups of cases up to the
  case's own, putting last the group that parses a document as it builds, and
  runs only the case, so the engine specializes the library to that schema and
  can remove the context and the result object altogether. It answers what a
  change costs a program with one schema. The realistic cases run alone by
  default. `--alone <part of a name>` picks others, `--alone` with no value is
  every case, and `--no-alone` is none.
- **apart**: a process holds one version, uses every kind of schema, and
  times one case built as `alone` builds it. It answers what a change costs
  through the state a process shares, [below](#apart). A few cases run apart
  by default. `--apart <part of a name>` picks others, `--apart` with no
  value is every case, and `--no-apart` is none.

A change can win one regime and lose another. The bytes of `matrix` and `alone`
differ too, and both are right: a case reads less alone than in the matrix by
the objects the engine removed.

`--filter` picks the cases that are measured and reported. The matrix process
still runs every case first, so a filtered case is timed in the same code as
in a whole run. Every summary and rule reads only the cases measured, and the
verdict says how many of the realistic cases those are and that rules 4 and
6 were read on them.

**Runs.** The whole of the timing is repeated, four times by default, each
run in fresh processes with the instances loaded in another order: which
version's instance is loaded first alternates by run, so an even count has
each first equally often. Nothing is concluded from one run.

**Time and bytes** come from different processes. Time is taken under Node's
own flags, a consumer's, and `grade` refuses to start under any
`NODE_OPTIONS`, which every process would inherit. Bytes need a young
generation sized by flag, which moves what a parse takes. A bytes process
holds two instances of each version: when the two of one version differ by
what a case is listed for, the case is marked `~` and left out of the lists,
and a case is listed as allocating more only when both instances of the
graded version read past both of the baseline's.

**An instance is a module instance** of everything it is called through,
the library, the case matrix, and the loops, each under a URL with the
instance's own query, which a resolve hook passes on to what they import: a
function two versions shared would be specialized by the engine to the first
version's `parse`. A process checks that two instances of one file share no
function before it measures. The byte sampler, `measure_bytes` in
`measure.ts`, is one for the process, and measures two functions of its own
first, its primers, so that it inlines no case into its loops.

**The graded version builds every group of cases**, and a group of its that
throws fails the grade, by name, as does a case it builds on its own. A
baseline with an older API is compared on the groups and cases it can build.

**Every process checks its job** before it loads an instance, and fails if
any of these doesn't hold:

- every instance loads from one directory
- a timing runs under no flags of its own and no `NODE_OPTIONS`
- a bytes process holds two instances of each version or more
- a process apart holds one version

**Within a process** the instances of a case are warmed in turns, for a set
time and a floor of calls, then timed a round at a time, every instance once a
round, in orders that put each in every position equally often. A round is
timed first and thrown away. No collection is forced. An instance's time in a
round is the median batch of its slice, so a collection that falls in one
batch is mostly in no figure, where `npm run benchmark` keeps the whole of a
timing on purpose, see [benchmarks.md](benchmarks.md#timing-across-libraries).
Beside it each round records the whole of the slice over its calls,
collections and all, and an instance's `whole` is its mean over the rounds, where
its time is their median, so a round a collection lands in counts. Every
summary prints that figure as `whole`, with its own A/A taken the same way.
No rule reads it yet: a change that trades allocation for speed can read
faster on the median batch and not on the whole slice, and the gap between the
two is where to look for it.

### Apart

In `matrix` and `alone` a process holds both versions. Each instance has its
own functions, so what a version does inside the library is its own. What it
does to the state the whole process shares is not: every schema of both
versions is one kind of object to the engine, and a version that writes to a
field of one schema changes how that field is read on all of them. Both
versions then pay, and the grade reads no difference. A `lazy` that replaces
its own `run` on first use does this.
`src/test/schema.shape.test.ts` fails on that cause, and this regime is for
any other.

- **A process holds one version**, and each version has `APART_PROCESSES`
  processes per run for each case, as many as it has instances elsewhere, started
  in turns. A process is a draw, as an instance is, so the processes of one
  version are read as the instances are elsewhere:
  [below](#how-a-difference-is-decided).
- **The process uses the library before it times.** A change like that
  `lazy`'s costs nothing until a `lazy` has run, so a process that only ran
  its case would show it on a case with a `lazy` and on no other. So it first
  runs a small program, `src/benchmarks/program.ts`: one schema of every
  kind, each on an input that matches and one that doesn't, the same for
  either version, and as much of it as a version exports: a baseline with an
  older API runs fewer entries, and the grade says how many.
- **The program runs in an instance of its own**, a second copy of the same
  version beside the one that is timed. Run through the timed instance it
  would teach every call site in it several schemas, and the case would no
  longer be folded: an array of ten numbers took ten times as long after it,
  in both versions alike, with nothing left of what the `lazy` cost. In its
  own instance it changes what the process shares and leaves the timed
  functions having run one case.
- **The default cases**, `APART_CASES` in `src/benchmarks/grade_plan.ts`, are
  mostly ones the engine folds whole, each of another construction. A folded
  case is where shared state shows, since little else is left of the parse: the
  `lazy` above nearly doubled an array of strings and left a flat object
  where it was. One copies, a flat object whose last entry is filled in, so a
  change to the copy is read apart too. One is a recursive schema, which is
  not folded: it is the case that runs a `lazy` itself, so a change to `lazy`
  is read on what it is for. `src/test/grade_plan.test.ts` holds every name
  among them to a case of the matrix.
- **Both versions load from one directory.** `grade` copies each version's
  file into `.gro/grade/` and loads it from there, in every regime. The same
  bytes read apart by where their file sat: from a file outside any directory
  whose `package.json` gives a `type`, an array of a `pipe` with a `regex`
  took about a tenth longer, in most processes, than from a copy inside one.
  That is measured, and what in the engine or in Node makes it so is not
  established. A version is one file: a `schema.ts` that imported a sibling
  would not load from its copy.
- **It reads time only.** Bytes are read in the processes that hold both.

What it does not see is what using a feature does inside the library's own
functions, to the case's call sites, or to the library's module-level state:
the program runs in another instance, which has its own of both. `matrix`
times that, each instance in functions of its own that have run every case.

The estimate printed before the start says what of the timing is apart.

## How a difference is decided

**A case.** In one run, a case shows slower when every instance of the graded
version took longer than every instance of the baseline, and their medians
differ by more than the case's floor. The floor is twice what an instance is
from the median of its own version, at its median over both versions and every
run, and never under 1%. It is printed as the `floor` column. It is not an A/A
band: it is read from how far instances sit from their own version's median,
and an instance that settled apart from the others of its version barely moves
it. So a case reading outside its floor is not by itself a finding. The mark
is.

A case timed apart is read the same way, with a process in place of an
instance: slower in a run when every process of the graded version took longer than
every process of the baseline, by more than a floor read from how far the
processes of one version sit from their own median.

A case is confirmed slower when it shows slower in enough of the runs: every
run when there are fewer than five, and three quarters of them, rounded up,
from five. Faster is the same the other way. Fewer than three runs confirm
nothing.

- `*` marks a case that is confirmed.
- `?` marks one that showed it in exactly one run fewer than confirms it. With
  fewer than three runs, where nothing is confirmed, it marks one that showed
  it in every run there was. Two copies of one file have one now and then.

The rule is strict on purpose: over this many cases a looser one finds two
copies of one file apart somewhere in most runs. So it misses small changes
to one case: the further a case moved past its floor the likelier it is
confirmed, and one that moved by about its floor mostly is not. A case whose
instances scatter widely has a wide floor, and a small change to it is not
found by any number of runs worth waiting for.

**A summary line**, a mean over cases, is where a small change shows. Its figure
is the geometric mean of the cases' ratios, taken a run at a time and then at
the median of the runs. Its A/A comes from the same cases in the same runs:
each instance's mean over them, the standard deviation of those among the
instances of one version, pooled over the versions and the runs, times 3.3 over
the root of the runs. In `matrix` the instances are those of one process. In
`alone` each case has processes of its own, and an instance is the one at
the same place in each case's process. Apart, it comes from the processes of
one version in the same runs. A figure inside its A/A is not a difference, and a
shift inside it cannot be told from none. The grade prints the A/A it
measured beside every figure, with the count of cases the figure rests on.
It prints the A/A on the figure's own side, what the figure is compared
with: a slowdown is past it beyond `exp(band) - 1`, and a speedup beyond
`1 - exp(-band)`, the narrower. Both are printed to one digit, or to as many
more as they take to print apart, so a figure past its A/A never prints as
its equal, nor one inside it as past it. More runs narrow the A/A, and so do
more cases: much of what an instance reads apart comes from the case, and a
mean over more cases averages it out.

A path's line rests on the realistic cases that take the path. Those that
copy either:

- fill defaults in, like a config, svelte-docinfo's modules of a component,
  a class, functions, and types, and fuz_app's list request with no params
- or drop keys, like a form posted with fields of its own and a process's
  environment

The one through `is` is the check of a JSON-RPC frame every fuz_app server
makes, too few for the warning to read its line, which it prints,
[below](#rules). A guard that fails inside a list is among the realistic
invalid cases.

The 3.3 was set by resampling two ten-run A/As of one desktop machine, four
runs at a time as a grade takes them, `apart` left out. That is a few grades'
worth of processes, the draws overlap, and the band was fitted and checked on
the same data, so what one grade differs from another by is counted short:
runs of one grade agree with each other more than grades do. In those draws
the figure's standard deviation on the lines rule 6 fails on was 0.4 to 0.8 of
the deviation the A/A is built from, over the root of the runs, so the A/A is
four or more of them, and on a path of a few cases, like the realistic copy
path, about three, which is why a path only warns. A realistic slowdown spread
over the realistic cases was found by four runs about one time in five at 1%,
three in four at 1.5%, and nearly always from 2%; by six, one in three at 1%
and nearly always from 1.5%. Those chances are for that one desktop machine:
a noisier one reads a wider A/A, and finds less. Now and then, grade a
series of small accepted changes against an older ref (`--against <ref>`),
with more runs.

How often two copies of one file warn is derived from that, and not
measured. A line at three of its deviations reads slower past its A/A by
noise about once in 741, the one-sided tail of a normal draw past three. The
warning reads a line only when it rests on four cases or more, which with
the realistic cases as they are leaves eight, four in each of `matrix` and
`alone`: the realistic valid identity and copy paths, the realistic invalid
cases, and their issues. The count follows the cases: `grade_aa.ts`, below,
marks the lines it finds unread. So a grade of an identical tree warns about
once in ninety-three when every line's A/A is three of its deviations, at
most, since the lines overlap in their cases, and more often when one's A/A
is under three: at two and a half, a line is past it about once in 161, and eight
such lines warn about once in twenty. A line of fewer cases has an A/A read
from so little that how often it is past by noise is not known, which is why
the warning doesn't read it. A `WARN` on an identical tree is that, and is
read with the lists.

`npm run grade:aa -- <dir>...` reads grades of two copies of one file, each
the directory of a grade or one that holds them, like `.gro/grade/`. For each
summary line rule 6 fails on and the warning reads, it prints:

- how often its figure was slower past its A/A
- its mean over the A/A
- the most

It measures nothing, reads each grade by the rules as they are
in the working tree, as `--replay` does, and puts together only grades of
the same runs, instances, and cases. It is the evidence for the 3.3 and for
the rate above: grade a working tree whose `schema.ts` is its baseline's now
and then, and read the grades together.

## Rules

1. **Judge speed on the realistic cases**, valid input first, and read it
   by path: one figure can hide a path that got slower.
2. **A time difference is read against its A/A**, the one measured beside it,
   and inside it is noise. A quiet machine still matters: load widens the A/A,
   and a wide one hides a real change. Give a small change more runs.
   Bundle bytes are exact. Allocations are exact for the code the engine is
   running, and need no quiet machine: see
   [benchmarks.md](benchmarks.md#reading-the-numbers).
3. **Opt-in bytes for speed only have to pay for themselves.**
4. **Bytes every user pays need a return**: roughly a 10% speedup on the
   realistic cases per 50 gzipped bytes of core. Under 5% for any bytes is a no.
   The return is on the valid path, or on the invalid one when the valid path
   is not slower. A fix for correctness or conformance may add up to 4 bytes
   of core with no return, and past that the user rules.
5. **Bytes have a price per class.** Core is rule 4's. A fix for correctness
   or conformance may add up to about 50 gzipped bytes to any one opt-in
   figure, and past that the user rules. A change for speed pays for opt-in
   bytes by rule 3. Whatever the change, every scenario of one schema stays at or under 0.75
   of Valibot's gzipped size for the same scenario, or at the size it is
   pinned at by a ruling: the backstop. A fix for security past it goes to the
   user, [below](#bytes).
6. **The valid path is never slowed to speed up the invalid one.**
7. **Allocation breaks ties** when time is within noise.
8. **Generated code is opt-in**, because `new Function` breaks under a strict CSP.
9. **What each further schema holds has an allowance.** Any change may grow
   the retained heap per further schema by up to 16 bytes on any one figure,
   and past that the user rules, [below](#retained-heap).

`grade` checks 2, 4, 5, 6, and 9, and lists what allocates more, retains
more in total, or starts slower. The rest is judgment.

- **Rule 4**, for speed, reads the realistic cases in the matrix, all the
  runs together, the valid ones and the invalid ones each as one figure beside
  its own A/A. No bytes added is a pass. Added bytes pass when the valid speed is
  past its A/A and is the return the rule asks, which is never under its 5%.
  When it is not, and the valid path does not read slower past its A/A, they
  pass when the invalid speed is that return, at the same price and past its
  own A/A. A speedup inside its A/A has not been shown.
- **Rules 4 and 5**, for correctness, security, and feature, read the bytes
  alone, [below](#bytes). A figure over its price reads `ASK`: the user rules
  on it, and it is not a failure. Core that grows under `feature` reads `FAIL`.
- **Rule 6** reads parses, and no case of the `create` path. It fails when:
  - the valid path of the realistic cases reads slower past its A/A in
    `matrix` or `alone`
  - every valid case together does in `matrix`
  - a valid case, realistic or not, is confirmed slower in any regime,
    `apart` among them

  Each line a rule fails on is one more chance for two copies of one file to
  fail it, so the family is kept to these. A realistic valid path, like
  identity, copy, or probe, and the realistic invalid cases and their
  issues, `WARN` when they read slower past their A/A in `matrix` or
  `alone`: a path of a few cases reads past its A/A by noise far more often
  than the whole, and a warning is read with the lists. A line of fewer than four
  cases, `WARN_LEAST_CASES` in `src/benchmarks/grade_read.ts`, is printed
  with its count and not read. The summary of the cases timed apart is
  printed and no rule reads it: they are a few chosen cases, read one at a
  time. No rule reads the whole slice yet.
- **Rule 9** reads every figure of retained heap per further schema, under
  any class, and one over the allowance reads `ASK`.
- **Below three runs** rule 6, and rule 4 for speed when bytes were added,
  are not judged: their lines say so in place of a pass or a fail, and the figures
  are still printed. What rests on bytes or retained heap alone is judged at
  any run count.
- A case is listed as allocating more when it does by eight bytes or more to
  the nearest byte, a word, and by at least a fifth of a percent, which is
  what two readings of one parse can differ by on a large case: a smaller rise
  on a large case is in the table and not in the list.

A pass doesn't mean nothing regressed. Read the lists.

### Bytes

A change has one class, given with `--class`:

- `speed`, the default
- `correctness`, a fix for correctness or conformance and not for speed
- `security`, a fix for security, below
- `feature`, a new export

The class sets only what its bytes cost: a `FAIL` of any other rule stays a
failure under any, and a correctness change or a feature is not failed for
bringing no speed.

`security` is the class for a fix of correctness that is sensitive to
security:

- **over-acceptance**, an input that should fail and doesn't
- **denial of service on data-shaped input**, the values `JSON.parse` can
  produce, as time or memory far past the input's size
- **a leak of input into issues**, which name the type of what failed and
  hold none of its values, only the keys of their `path`

Such a fix goes ahead of other work. Its bytes are priced as correctness,
and the backstop reads `ASK` for it in place of `FAIL`: the user rules.

`feature` is the class for a new export. A new export's figures are all
growth, a return it can't give under `speed` and past the price under
`correctness`, so they are reported and not priced: its `last in` and
`alone` in the export table, and the bundle of a scenario it adds, which
the baseline's scenario module lacks, beside Valibot's and Zod Mini's
bundles of the same scenario. What the export costs against other
libraries is read there. Core may not grow by a byte, and every figure the
baseline has is priced as correctness.

Each figure has one class too:

- **Core** is what every consumer pays: the `strict_nested` scenario's
  bundle, the one built from `object`, the default object schema, and `parse`
  alone. Under `speed` rule 4 reads the more grown of the two, since each
  holds the other's growth where they share code, and a change that shrinks one and
  grows the other still pays for the growth. Under the other classes both are
  priced.
- **Opt-in** is what a consumer pays who uses it: every other scenario's
  bundle, and each other export's `last in` and its `alone`.

Both figures of an export are priced, because each misses what the other
sees. `last in` is what the export costs a consumer who has the rest, so it
can't see bytes added to a helper two exports share: remove either and the
helper stays for the other. `alone` is what the export costs over `parse` a
consumer who has only it, and pays for every helper it reaches. A change that
saves bytes in a shared helper's callers and grows the helper can read smaller
on the scenarios together while every bundle of one kind grows, and `alone`
is where that shows. Growth split across many exports, none past the jitter,
shows in neither and only in `library`, which the opt-in verdict prints and
no price reads.

When an export's two figures move in opposite directions, `alone` wins: it is
what a consumer of that one kind ships, where `last in` prices adding the
export to a bundle that has every other. The grader prices each figure on its
own; when they disagree, read its verdict this way.

| change        | core                                   | opt-in                                                       |
| ------------- | -------------------------------------- | ------------------------------------------------------------ |
| `speed`       | rule 4's return, on the more grown     | listed where it grew, to be weighed by rule 3                |
| `correctness` | up to +4 with no return, past it `ASK` | up to +50 on any one figure, past it `ASK`                   |
| `security`    | as `correctness`                       | as `correctness`                                             |
| `feature`     | +0, past it `FAIL`                     | as `correctness` on what the baseline has, the rest reported |

Core is read exactly, to the byte. An opt-in figure moves by a byte or a few
with no change to what it measures, since a byte changed elsewhere in a
bundle moves how the rest compresses, so a rise of 3 or less is not read as growth,
and the price is read 3 past its figure. An export one version lacks is read as
0 there.

The backstop is read on every scenario of one schema under every class,
against Valibot's bundle of the same scenario, and is a `FAIL` past 0.75 of
it, an `ASK` under `security`. The scenarios together, `all`, are no bundle a
consumer ships, and are reported beside Valibot's without a verdict.

A scenario of many schemas, `app` (`many_schemas` in `scenarios.ts`), is
reported and not priced by the backstop: its line gives its whole bundle
beside Valibot's and Zod Mini's, and the bundle table marks its ratio `r`.
Its bytes are mostly the schemas' definitions, not the library's code: the
code is paid once and each definition once a schema, and the definitions are
nearer Valibot's than the code is, so the ratio climbs with the count of
schemas, where the backstop is a bound on what one schema costs. Its delta
is still an opt-in figure.

A scenario the user has ruled may stand over the backstop is pinned, in
`BACKSTOP_PINS` of `src/benchmarks/grade_bytes.ts`, at its gzipped size then
and with the reason. A pinned scenario over the backstop fails, or under
`security` reads `ASK`, only when it grows past its pin, and the verdict line
names it with its pin, as the bundle table marks it `p`. A pin whose scenario
is back at or under the backstop, or that names no scenario, fails as stale
under every class, as a declared difference of the conformance tables that is
gone does: remove it. A pin above its scenario's size fails as stale too: lower
it to the size, so a pin never leaves room for its scenario to grow back
unseen. `src/test/grade_bytes.test.ts` holds each pin to `sizes.json`, at its
size.

### Retained heap

`--no-process` skips it, with cold start. A change's retained heap is read
in processes of its own, by `heap.ts` (see
[benchmarks.md](benchmarks.md#retained-heap)), for each version:

- **per scenario**: the library's total with one schema, and what each
  further schema of the scenario holds
- **per export**: what each further schema of one export alone holds, a
  schema of the export's entry in `src/benchmarks/program.ts`, an action
  inside a `pipe`. The scenarios are built of a few kinds, and a change to
  any other is read here and nowhere else: a `literals` holds a set of its
  values, and no scenario has one.

The figure per further schema is priced, and a total is reported. A total is
paid once, whatever an app does. What each schema holds is paid as often as
an app defines one, for as long as it keeps them, and is the figure a change
to a schema's construction moves.

| figure                   | any change, of any class                     |
| ------------------------ | -------------------------------------------- |
| retained heap per schema | up to +16 B on any one figure, past it `ASK` |
| total with one schema    | reported, listed where it grew past 1 KB     |

The allowance is two words of the 64-bit heap: room for a field, or a slot of
a closure's context, and not for an object or a closure of a schema's own.
Speed is not a class that buys memory: a change for speed that holds more
per schema says so, and the user rules. A figure repeats to within a byte, so
a rise of 2 or less is not read as growth, and the allowance is read 2 past
its figure. A figure one version lacks, like a scenario the baseline's module
has no factory for, or an export the baseline can't build its entry with, is
compared on nothing. An export whose process threw in either version, as
one the version lacks does, is printed under the export table with what it
threw, and is in the report as `heap_export_failures`, so an export a
baseline lacks is told from one its process crashed on.

The figures depend on Node's version and the machine's architecture, so they
are read fresh in every grade, of both versions on one machine, and kept in
no snapshot as `sizes.json` keeps the bytes.

### Cold start

`--no-process` skips it, with retained heap. Cold start is read by
`coldstart.ts` (see [benchmarks.md](benchmarks.md#method)) for `object_flat`,
`type_json`, and `app`, bundled and unbundled, in every stage, of both
versions. The unbundled entry of either version is its `schema.ts` with the
types stripped: the baseline has no build, so neither is one. A stage is
listed as slower when it took more than a tenth longer and the medians differ
by more than either's p10 to p90 spread. The verdict line gives the first
parse's ratio and that of parses 2 to 100 of a fresh process, timed inside
the processes of the hundredth from their clock after the first parse, each a
geometric mean over the scenarios and forms. Both are reported, and no rule
reads them.

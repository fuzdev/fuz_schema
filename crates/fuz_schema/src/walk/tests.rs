use super::*;
use crate::builder::SchemaBuilder;
use crate::error::JsonErrorKind;
use crate::schema::{SchemaKind, SchemaLiteral};

thread_local! {
    /// How many options the unions of this thread have run.
    pub static OPTION_RUNS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    /// How many a union may run before it gives up, unbounded but where
    /// `within_budget` sets it.
    static OPTION_BUDGET: std::cell::Cell<usize> = const { std::cell::Cell::new(usize::MAX) };
    /// Whether a union gave up since `within_budget` set the budget.
    static OVER_BUDGET: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Counts an option a union is about to run, and says whether it may.
pub fn count_option_run() -> bool {
    let runs = OPTION_RUNS.with(|runs| {
        runs.set(runs.get() + 1);
        runs.get()
    });
    if runs > OPTION_BUDGET.with(std::cell::Cell::get) {
        OVER_BUDGET.with(|over| over.set(true));
        return false;
    }
    true
}

/// What `evaluate` returns and how many options its unions ran, or `None`
/// when they ran more than `budget`, where the first union past it gave up
/// and what `evaluate` returned means nothing.
pub fn within_budget<T>(budget: usize, evaluate: impl FnOnce() -> T) -> Option<(T, usize)> {
    OPTION_RUNS.with(|runs| runs.set(0));
    OPTION_BUDGET.with(|limit| limit.set(budget));
    OVER_BUDGET.with(|over| over.set(false));
    let result = evaluate();
    OPTION_BUDGET.with(|limit| limit.set(usize::MAX));
    let runs = OPTION_RUNS.with(std::cell::Cell::get);
    (!OVER_BUDGET.with(std::cell::Cell::get)).then_some((result, runs))
}

/// A report that keeps the node of each failure.
#[derive(Debug)]
struct Ids(Vec<NodeId>, Probe);

impl Report for Ids {
    const PROBE: bool = false;

    fn fail(&mut self, node: NodeId, _: Failure, _: Received) {
        self.0.push(node);
    }

    fn count(&self) -> usize {
        self.0.len()
    }

    fn prefix(&mut self, _: usize, _: Segment<'_>) {}

    fn probe(&mut self) -> &mut Probe {
        &mut self.1
    }
}

/// Every issue of `text`, checked against the verdict of a probe.
fn issues(schema: &Schema, text: &str) -> Vec<SchemaIssue> {
    let issues = validate_json(schema, text).unwrap();
    assert_eq!(
        issues.is_empty(),
        matches_json(schema, text).unwrap(),
        "{text}"
    );
    issues
}

/// Every issue of `text` as its path, its kind, and the type that was
/// there.
fn failures(schema: &Schema, text: &str) -> Vec<String> {
    issues(schema, text)
        .iter()
        .map(|issue| {
            let path: Vec<String> = issue
                .path()
                .iter()
                .map(|segment| match segment {
                    PathSegment::Key(key) => key.to_string(),
                    PathSegment::Index(index) => index.to_string(),
                })
                .collect();
            format!(
                "{}: {} received {:?}",
                path.join("."),
                issue.kind(),
                issue.received()
            )
        })
        .collect()
}

/// Every issue of `text` as its `expected`.
fn expects(schema: &Schema, text: &str) -> Vec<String> {
    issues(schema, text)
        .iter()
        .map(|issue| issue.expected().to_owned())
        .collect()
}

pub fn build(build: impl FnOnce(&mut SchemaBuilder) -> NodeId) -> Schema {
    let mut builder = SchemaBuilder::new();
    let root = build(&mut builder);
    builder.build(root).unwrap()
}

fn check_exact(schema: &Schema, valid: &[&str], invalid: &[&str]) {
    for text in valid {
        assert_eq!(matches_json(schema, text), Ok(true), "{text}");
    }
    for text in invalid {
        assert_eq!(matches_json(schema, text), Ok(false), "{text}");
    }
}

const EVERY_TYPE: [&str; 9] = [
    "null", "true", "false", "0", "1.5", r#""""#, r#""a""#, "[]", "{}",
];

fn check_types(schema: &Schema, valid: &[&str]) {
    for text in EVERY_TYPE {
        assert_eq!(
            matches_json(schema, text),
            Ok(valid.contains(&text)),
            "{text}"
        );
    }
}

#[test]
fn primitives_match_their_type() {
    check_types(&build(SchemaBuilder::string), &[r#""""#, r#""a""#]);
    check_types(&build(SchemaBuilder::number), &["0", "1.5"]);
    check_types(&build(SchemaBuilder::boolean), &["true", "false"]);
    check_types(&build(SchemaBuilder::bigint), &[]);
    check_types(&build(SchemaBuilder::unknown), &EVERY_TYPE);
}

#[test]
fn literals_match_by_strict_equality() {
    check_exact(
        &build(|b| b.literal(1)),
        &["1", "1.0", "1e0", "10e-1"],
        &["2", r#""1""#, "true"],
    );
    check_exact(
        &build(|b| b.literal(0)),
        &["0", "-0", "0.0", "-0e5"],
        &["false", "null", r#""""#],
    );
    check_exact(&build(|b| b.literal(-0.0)), &["0", "-0"], &[]);
    check_exact(
        &build(|b| b.literal("a")),
        &[r#""a""#, r#""\u0061""#],
        &[r#""A""#, r#""a ""#, "1"],
    );
    check_exact(
        &build(|b| b.literal(true)),
        &["true"],
        &["false", "1", r#""true""#],
    );
    check_exact(
        &build(|b| b.literal(SchemaLiteral::Null)),
        &["null"],
        &["0", "false", r#""null""#, "[]"],
    );
    check_exact(
        &build(|b| b.literal(0.1 + 0.2)),
        &["0.30000000000000004"],
        &["0.3", "0.30000000000000001"],
    );
    let literals = build(|b| {
        b.literals([
            SchemaLiteral::from("a"),
            SchemaLiteral::from(1),
            SchemaLiteral::Null,
            SchemaLiteral::from(false),
        ])
    });
    check_exact(
        &literals,
        &[r#""a""#, "1", "1.0", "null", "false"],
        &[r#""b""#, "2", "true", "[]", "{}"],
    );
    check_types(&build(|b| b.literals::<SchemaLiteral>([])), &[]);
}

#[test]
fn wrappers_at_the_root_see_no_missing_key() {
    check_types(
        &build(|b| {
            let s = b.string();
            b.optional(s)
        }),
        &[r#""""#, r#""a""#],
    );
    check_types(
        &build(|b| {
            let s = b.string();
            b.nullable(s)
        }),
        &["null", r#""""#, r#""a""#],
    );
    check_types(
        &build(|b| {
            let s = b.string();
            b.with_default(s, Json::String("x".into()))
        }),
        &[r#""""#, r#""a""#],
    );
}

#[test]
fn a_missing_key_is_undefined() {
    let schema = build(|b| {
        let string = b.string();
        let unknown = b.unknown();
        let optional = b.optional(string);
        let nullable = b.nullable(string);
        let default = b.with_default(string, Json::Null);
        let held = b.nullable(unknown);
        let either = b.union([string, unknown]);
        let deferred = b.declare();
        b.define(deferred, held);
        let lenient = b.union([unknown, optional]);
        let optional_unknown = b.optional(unknown);
        let held_optional = b.nullable(optional_unknown);
        b.object([
            ("string", string),
            ("unknown", unknown),
            ("optional", optional),
            ("nullable", nullable),
            ("default", default),
            ("held", held),
            ("either", either),
            ("deferred", deferred),
            ("lenient", lenient),
            ("held_optional", held_optional),
        ])
    });
    // the entries a missing key fails, each with a value
    let needed = r#""string":"a","unknown":null,"nullable":null,"held":1,"either":2,"deferred":[]"#;
    let without = |key: &str| {
        let rest: Vec<&str> = needed
            .split(',')
            .filter(|entry| !entry.starts_with(&format!("\"{key}\"")))
            .collect();
        format!("{{{}}}", rest.join(","))
    };
    check_exact(
        &schema,
        &[
            &format!("{{{needed}}}"),
            &format!(r#"{{{needed},"optional":"c","default":"d","lenient":3,"held_optional":4}}"#),
            r#"{"deferred":null,"either":"","held":null,"nullable":"b","unknown":0,"string":""}"#,
        ],
        &[
            "{}",
            // an `unknown` accepts any value and needs its key, as the
            // entry and under a `nullable`, a `union`, and a `lazy`
            &without("string"),
            &without("unknown"),
            &without("nullable"),
            &without("held"),
            &without("either"),
            &without("deferred"),
            &format!(r#"{{{needed},"optional":null}}"#),
            &format!(r#"{{{needed},"default":null}}"#),
            &format!(r#"{{{needed},"default":1}}"#),
            &format!(r#"{{{needed},"extra":1}}"#),
        ],
    );
    // in the order of the entries. The `unknown` an entry reaches reports
    // the missing key, and a union none of whose options takes one
    // reports itself
    assert_eq!(
        failures(&schema, "{}"),
        [
            "string: string received Undefined",
            "unknown: missing_key received Undefined",
            "nullable: string received Undefined",
            "held: missing_key received Undefined",
            "either: union received Undefined",
            "deferred: missing_key received Undefined"
        ]
    );
    assert_eq!(expects(&schema, &without("unknown")), ["a required key"]);
    assert_eq!(expects(&schema, &without("held")), ["a required key"]);
    assert_eq!(expects(&schema, &without("either")), ["string | unknown"]);
    // and before the unknown keys
    assert_eq!(
        failures(
            &schema,
            r#"{"z":1,"string":"a","nullable":1,"held":1,"either":1,"deferred":1}"#
        ),
        [
            "unknown: missing_key received Undefined",
            "nullable: string received Number",
            "z: unknown_key received Number"
        ]
    );
    for kind in [SchemaKind::LooseObject, SchemaKind::StripObject] {
        let schema = build(|b| {
            let unknown = b.unknown();
            let optional = b.optional(unknown);
            let entries = [("a", unknown), ("b", optional)];
            if kind == SchemaKind::LooseObject {
                b.loose_object(entries)
            } else {
                b.strip_object(entries)
            }
        });
        check_exact(
            &schema,
            &[r#"{"a":null}"#, r#"{"z":1,"a":1}"#],
            &["{}", r#"{"b":1}"#],
        );
        assert_eq!(
            failures(&schema, r#"{"z":1}"#),
            ["a: missing_key received Undefined"],
            "{kind}"
        );
    }
}

#[test]
fn object_reports_entries_then_unknown_keys() {
    let schema = build(|b| {
        let string = b.string();
        let number = b.number();
        b.object([("b", string), ("a", number), ("2", number)])
    });
    check_exact(
        &schema,
        &[r#"{"b":"x","a":1,"2":2}"#, r#"{"2":2,"a":1,"b":"x"}"#],
        &[
            "[]",
            "null",
            r#""b""#,
            r#"{"b":"x","a":1}"#,
            r#"{"b":"x","a":1,"2":2,"c":3}"#,
            r#"{"b":"x","a":1,"2":2,"__proto__":3}"#,
        ],
    );
    // entries in the schema's order, which puts the index first, then the
    // unknown keys in the input's, which does too
    assert_eq!(
        failures(&schema, r#"{"z":1,"a":"no","7":1,"b":2,"0":null}"#),
        [
            "2: number received Undefined",
            "b: string received Number",
            "a: number received String",
            "0: unknown_key received Null",
            "7: unknown_key received Number",
            "z: unknown_key received Number"
        ]
    );
    assert_eq!(failures(&schema, "[]"), [": object received Array"]);
}

#[test]
fn a_repeated_key_is_its_last_value() {
    let schema = build(|b| {
        let number = b.number();
        b.object([("a", number)])
    });
    check_exact(&schema, &[r#"{"a":"x","a":1}"#], &[r#"{"a":1,"a":"x"}"#]);
}

#[test]
fn loose_and_strip_ignore_unknown_keys() {
    for kind in [SchemaKind::LooseObject, SchemaKind::StripObject] {
        let schema = build(|b| {
            let number = b.number();
            let entries = [("a", number)];
            if kind == SchemaKind::LooseObject {
                b.loose_object(entries)
            } else {
                b.strip_object(entries)
            }
        });
        check_exact(
            &schema,
            &[
                r#"{"a":1}"#,
                r#"{"a":1,"b":[],"__proto__":null}"#,
                r#"{"b":1,"a":1,"b":"x"}"#,
            ],
            &["{}", "[]", "null", "1", r#"{"a":"1"}"#, r#"{"b":1}"#],
        );
        assert_eq!(
            failures(&schema, "[]"),
            [format!(": {kind} received Array")]
        );
    }
}

#[test]
fn record_checks_every_value() {
    let schema = build(|b| {
        let number = b.number();
        b.record(number)
    });
    check_exact(
        &schema,
        &["{}", r#"{"a":1,"__proto__":2,"":3}"#, r#"{"a":"x","a":1}"#],
        &[
            "[]",
            "null",
            "1",
            r#"{"a":"x"}"#,
            r#"{"a":1,"__proto__":"x"}"#,
            r#"{"a":1,"a":"x"}"#,
        ],
    );
    assert_eq!(
        failures(&schema, r#"{"b":null,"a":1,"1":[]}"#),
        ["1: number received Array", "b: number received Null"]
    );
}

#[test]
fn array_checks_every_item() {
    let schema = build(|b| {
        let number = b.number();
        let inner = b.array(number);
        b.array(inner)
    });
    check_exact(
        &schema,
        &["[]", "[[]]", "[[1],[2,3],[]]"],
        &["{}", "null", "[1]", "[[1],[null]]", r#"[["1"]]"#, "[[[]]]"],
    );
    assert_eq!(
        failures(&schema, r#"[[1,"x"],2,[null]]"#),
        [
            "0.1: number received String",
            "1: array received Number",
            "2.0: number received Null"
        ]
    );
}

#[test]
fn union_matches_any_option_and_reports_once() {
    let schema = build(|b| {
        let string = b.string();
        let number = b.number();
        let flag = b.boolean();
        let a = b.object([("a", string)]);
        let c = b.object([("a", number), ("c", flag)]);
        b.union([string, a, c])
    });
    check_exact(
        &schema,
        &[r#""x""#, r#"{"a":"x"}"#, r#"{"a":1,"c":true}"#],
        &[
            "1",
            "null",
            "[]",
            "{}",
            r#"{"a":1}"#,
            r#"{"a":"x","c":true}"#,
        ],
    );
    assert_eq!(failures(&schema, r#"{"a":1}"#), [": union received Object"]);
    check_types(&build(|b| b.union([])), &[]);
}

#[test]
fn tagged_union_dispatches_on_the_discriminator() {
    let schema = build(|b| {
        let circle = b.literal("circle");
        let square = b.literal("square");
        let number = b.number();
        let one = b.literal(1);
        let null = b.literal(SchemaLiteral::Null);
        let a = b.object([("kind", circle), ("r", number)]);
        let s = b.loose_object([("kind", square), ("side", number)]);
        let n = b.strip_object([("kind", one)]);
        let z = b.object([("kind", null)]);
        b.tagged_union("kind", [a, s, n, z])
    });
    check_exact(
        &schema,
        &[
            r#"{"kind":"circle","r":1}"#,
            r#"{"r":1,"kind":"circle"}"#,
            r#"{"kind":"square","side":2,"extra":true}"#,
            r#"{"kind":1}"#,
            r#"{"kind":1.0,"extra":1}"#,
            r#"{"kind":null}"#,
            r#"{"kind":"square","r":"x","kind":"circle","r":1}"#,
        ],
        &[
            "{}",
            "[]",
            "null",
            r#""circle""#,
            r#"{"kind":"circle"}"#,
            r#"{"kind":"circle","r":1,"extra":1}"#,
            r#"{"kind":"triangle"}"#,
            r#"{"kind":"1"}"#,
            r#"{"kind":["circle"],"r":1}"#,
            r#"{"kind":{},"r":1}"#,
            r#"{"r":1}"#,
            r#"{"kind":"circle","r":1,"kind":"square"}"#,
        ],
    );
    assert_eq!(
        failures(&schema, "{}"),
        ["kind: tagged_union received Undefined"]
    );
    assert_eq!(failures(&schema, "[]"), [": tagged_union received Array"]);
    assert_eq!(
        failures(&schema, r#"{"kind":"circle","x":1}"#),
        [
            "r: number received Undefined",
            "x: unknown_key received Number"
        ]
    );
}

#[test]
fn string_pipes_measure_utf16() {
    let schema = build(|b| {
        let string = b.string();
        let min = b.min_length(2.0);
        let max = b.max_length(4.0);
        b.pipe([string, min, max])
    });
    check_exact(
        &schema,
        &[
            r#""ab""#,
            r#""abcd""#,
            r#""😀""#,
            r#""\ud83d\ude00""#,
            r#""😀😀""#,
            r#""a😀b""#,
            r#""é€""#,
            r#""\u0000\u0000""#,
        ],
        &[
            r#""""#,
            r#""a""#,
            r#""é""#,
            r#""abcde""#,
            r#""😀😀a""#,
            "2",
            "null",
            r#"["a","b"]"#,
        ],
    );
    // only the first step that fails reports
    assert_eq!(failures(&schema, "2"), [": string received Number"]);
    assert_eq!(
        failures(&schema, r#""a""#),
        [": min_length received String"]
    );
    let fractional = build(|b| {
        let string = b.string();
        let min = b.min_length(1.5);
        let max = b.max_length(2.5);
        b.pipe([string, min, max])
    });
    check_exact(&fractional, &[r#""ab""#], &[r#""a""#, r#""abc""#]);
}

#[test]
fn an_escaped_surrogate_pair_is_two_units() {
    let exactly = |length: f64| {
        build(|b| {
            let string = b.string();
            let min = b.min_length(length);
            let max = b.max_length(length);
            b.pipe([string, min, max])
        })
    };
    let pair = r#""\ud83d\ude00""#;
    assert_eq!(Json::parse(pair), Ok(Json::String("😀".into())));
    for (length, text) in [
        (2.0, pair),
        (2.0, r#""\uD83D\uDE00""#),
        (3.0, r#""a\ud83d\ude00""#),
        (4.0, r#""\ud83d\ude00\ud83d\ude00""#),
        (1.0, r#""\u00e9""#),
    ] {
        let schema = exactly(length);
        assert_eq!(matches_json(&schema, text), Ok(true), "{text}");
        assert_eq!(
            crate::stream::matches_json(&schema, text),
            Ok(true),
            "{text}"
        );
        let other = exactly(length + 1.0);
        assert_eq!(matches_json(&other, text), Ok(false), "{text}");
        assert_eq!(
            crate::stream::matches_json(&other, text),
            Ok(false),
            "{text}"
        );
    }
}

#[test]
fn number_pipes_test_the_value() {
    let integer = build(|b| {
        let number = b.number();
        let integer = b.integer();
        b.pipe([number, integer])
    });
    check_exact(
        &integer,
        &[
            "1",
            "1.0",
            "1e2",
            "0.1e1",
            "4.5e1",
            "-0",
            "1e21",
            "1e308",
            "9007199254740993",
        ],
        &["1.5", "5e-324", "0.1", r#""1""#, "null"],
    );
    let safe = build(|b| {
        let number = b.number();
        let safe = b.safe_integer();
        b.pipe([number, safe])
    });
    check_exact(
        &safe,
        &[
            "9007199254740991",
            "-9007199254740991",
            "9007199254740991.0",
            "0",
        ],
        &[
            "9007199254740992",
            "9007199254740993",
            "-9007199254740992",
            "1e21",
            "1.5",
        ],
    );
    let bounded = build(|b| {
        let number = b.number();
        let min = b.min_value(0.1);
        let max = b.max_value(0.3);
        b.pipe([number, min, max])
    });
    check_exact(
        &bounded,
        &[
            "0.1",
            "0.3",
            "0.2",
            "1e-1",
            "0.1000000000000000055511151231257827",
        ],
        &[
            "0.09999999999999999",
            "0.30000000000000004",
            "0",
            "-0.2",
            "1",
        ],
    );
    let zero = build(|b| {
        let number = b.number();
        let min = b.min_value(0.0);
        b.pipe([number, min])
    });
    check_exact(&zero, &["0", "-0", "5e-324"], &["-5e-324", "-1"]);
}

#[test]
fn number_rejects_what_is_not_finite() {
    // no text hands the walker one, so it is given the values
    let schema = build(SchemaBuilder::number);
    for value in [f64::INFINITY, f64::NEG_INFINITY, f64::NAN] {
        let value = Value::Number(value);
        assert!(
            !run(&schema, schema.root(), value, &mut Probe::default()),
            "{value:?}"
        );
        let mut collect = Collect::new(&schema);
        assert!(!run(&schema, schema.root(), value, &mut collect));
        let issues = collect.finish();
        assert_eq!(issues.len(), 1, "{value:?}");
        assert_eq!(issues[0].kind(), SchemaIssueKind::Number);
        assert_eq!(issues[0].expected(), "number");
        assert_eq!(issues[0].received(), Received::Number);
        assert!(issues[0].path().is_empty());
    }
    for value in [0.0, -0.0, 1.5, f64::MAX, f64::MIN, 5e-324] {
        let value = Value::Number(value);
        assert!(
            run(&schema, schema.root(), value, &mut Probe::default()),
            "{value:?}"
        );
    }
    // an integer of any size is a number
    check_exact(
        &schema,
        &[
            "9007199254740993",
            "123456789012345678901234567890",
            "1.7976931348623157e308",
        ],
        &[],
    );
    // and a number past a double is an error before it is a value
    for text in ["1e999", "-1e999", "2e308", "1.7976931348623159e308"] {
        assert_eq!(
            matches_json(&schema, text).unwrap_err().kind(),
            JsonErrorKind::NumberOutOfRange,
            "{text}"
        );
        assert_eq!(
            validate_json(&schema, text).unwrap_err().kind(),
            JsonErrorKind::NumberOutOfRange,
            "{text}"
        );
    }
}

#[test]
fn number_tests_stand_alone() {
    check_types(&build(SchemaBuilder::integer), &["0"]);
    check_types(&build(SchemaBuilder::safe_integer), &["0"]);
    let items = build(|b| {
        let integer = b.integer();
        let min = b.min_value(1.0);
        let positive = b.pipe([integer, min]);
        b.array(positive)
    });
    check_exact(
        &items,
        &["[]", "[1,2]"],
        &["[0]", "[1.5]", r#"["1"]"#, "[null]"],
    );
}

#[test]
fn array_pipes_count_items() {
    let schema = build(|b| {
        let number = b.number();
        let array = b.array(number);
        let min = b.min_length(1.0);
        let inner = b.pipe([array, min]);
        let max = b.max_length(2.0);
        b.pipe([inner, max])
    });
    check_exact(
        &schema,
        &["[1]", "[1,2]"],
        &["[]", "[1,2,3]", r#"["a"]"#, r#""ab""#, "{}", "1"],
    );
    // the array's failures, and no length is asked of what failed
    assert_eq!(
        failures(&schema, r#"["a",null,1]"#),
        ["0: number received String", "1: number received Null"]
    );
    assert_eq!(failures(&schema, "[]"), [": min_length received Array"]);
    assert_eq!(
        failures(&schema, "[1,2,3]"),
        [": max_length received Array"]
    );
}

#[test]
fn pipes_of_pipes_run_the_innermost_actions_first() {
    let schema = build(|b| {
        let string = b.string();
        let min = b.min_length(2.0);
        let max = b.max_length(3.0);
        let innermost = b.pipe([string, min, max]);
        let longer = b.min_length(3.0);
        let inner = b.pipe([innermost, longer]);
        let single = b.pipe([inner]);
        let shorter = b.max_length(2.0);
        b.pipe([single, shorter])
    });
    check_exact(
        &schema,
        &[],
        &[r#""a""#, r#""ab""#, r#""abc""#, r#""abcd""#, "1"],
    );
    // one failure each, of the first action to fail from the inside out
    assert_eq!(failures(&schema, "1"), [": string received Number"]);
    assert_eq!(
        failures(&schema, r#""a""#),
        [": min_length received String"]
    );
    assert_eq!(
        failures(&schema, r#""abcd""#),
        [": max_length received String"]
    );
    // of the two `max_length`, the one further in is asked first
    for (text, failed) in [(r#""abcd""#, 2), (r#""abc""#, 7)] {
        let json = Json::parse(text).unwrap();
        let mut ids = Ids(Vec::new(), Probe::default());
        assert!(!run(&schema, schema.root(), json.view(), &mut ids));
        assert_eq!(ids.0, [NodeId::new(failed)], "{text}");
    }
    let numbers = build(|b| {
        let integer = b.integer();
        let min = b.min_value(1.0);
        let inner = b.pipe([integer, min]);
        let max = b.max_value(2.0);
        b.pipe([inner, max])
    });
    check_exact(&numbers, &["1", "2"], &["0", "3", "1.5", "[]"]);
}

#[test]
fn recursive_schemas() {
    let json = build(|b| {
        let json = b.declare();
        let null = b.literal(SchemaLiteral::Null);
        let boolean = b.boolean();
        let number = b.number();
        let string = b.string();
        let array = b.array(json);
        let record = b.record(json);
        let any = b.union([null, boolean, number, string, array, record]);
        b.define(json, any);
        json
    });
    check_types(&json, &EVERY_TYPE);
    check_exact(&json, &[r#"{"a":[1,{"b":[null,"x",[[]]]}]}"#], &[]);
    let tree = build(|b| {
        let tree = b.declare();
        let number = b.number();
        let children = b.array(tree);
        let node = b.object([("value", number), ("children", children)]);
        b.define(tree, node);
        tree
    });
    check_exact(
        &tree,
        &[
            r#"{"value":1,"children":[]}"#,
            r#"{"value":1,"children":[{"value":2,"children":[{"value":3,"children":[]}]}]}"#,
        ],
        &[
            r#"{"value":1}"#,
            r#"{"value":1,"children":[{"value":2}]}"#,
            r#"{"value":1,"children":[{"value":"2","children":[]}]}"#,
        ],
    );
    assert_eq!(
        failures(
            &tree,
            r#"{"value":1,"children":[{"value":2,"children":[1]}]}"#
        ),
        ["children.0.children.0: object received Number"]
    );
}

#[test]
fn issues_say_what_was_expected() {
    // the kind's own name
    type Make = fn(&mut SchemaBuilder) -> NodeId;
    let kinds: [(Make, &str); 6] = [
        (SchemaBuilder::string, "string"),
        (SchemaBuilder::number, "number"),
        (SchemaBuilder::boolean, "boolean"),
        (SchemaBuilder::bigint, "bigint"),
        (SchemaBuilder::integer, "integer"),
        (SchemaBuilder::safe_integer, "safe_integer"),
    ];
    for (make, kind) in kinds {
        let schema = build(make);
        assert_eq!(expects(&schema, "null"), [kind]);
        assert_eq!(
            failures(&schema, "null"),
            [format!(": {kind} received Null")]
        );
    }
    // and the format tests, which follow a string
    let formats: [(Make, &str); 2] = [
        (SchemaBuilder::uuid, "uuid"),
        (SchemaBuilder::iso_datetime, "iso_datetime"),
    ];
    for (make, kind) in formats {
        let schema = build(|b| {
            let string = b.string();
            let test = make(b);
            b.pipe([string, test])
        });
        assert_eq!(expects(&schema, r#""x""#), [kind]);
        assert_eq!(
            failures(&schema, r#""x""#),
            [format!(": {kind} received String")]
        );
        assert_eq!(failures(&schema, "null"), [": string received Null"]);
    }
    // `object` and `array` name themselves, the other object schemas `object`
    let number = |b: &mut SchemaBuilder| b.number();
    assert_eq!(expects(&build(|b| b.object::<&str>([])), "[]"), ["object"]);
    assert_eq!(
        expects(&build(|b| b.loose_object::<&str>([])), "1"),
        ["object"]
    );
    assert_eq!(
        expects(&build(|b| b.strip_object::<&str>([])), "null"),
        ["object"]
    );
    assert_eq!(
        expects(
            &build(|b| {
                let number = number(b);
                b.record(number)
            }),
            "[]"
        ),
        ["object"]
    );
    assert_eq!(
        expects(
            &build(|b| {
                let number = number(b);
                b.array(number)
            }),
            "{}"
        ),
        ["array"]
    );
    assert_eq!(
        expects(&build(|b| b.object::<&str>([])), r#"{"a":1,"b":[]}"#),
        ["no unknown keys", "no unknown keys"]
    );
}

#[test]
fn a_union_names_its_options_through_a_union_or_a_pipe() {
    let schema = build(|b| {
        let string = b.string();
        let number = b.number();
        let boolean = b.boolean();
        let null = b.literal(SchemaLiteral::Null);
        let inner = b.union([number, string]);
        let deeper = b.union([inner, boolean]);
        let empty = b.union([]);
        let min = b.min_length(1.0);
        let piped = b.pipe([string, min]);
        let max = b.max_length(2.0);
        let items = b.array(number);
        let first = b.pipe([items, min]);
        let pipe_of_pipe = b.pipe([first, max]);
        let held = b.nullable(inner);
        let lazy = b.declare();
        let nested = b.array(lazy);
        let again = b.union([string, nested]);
        b.define(lazy, again);
        b.union([
            string,
            deeper,
            empty,
            piped,
            pipe_of_pipe,
            held,
            null,
            lazy,
            number,
        ])
    });
    assert_eq!(
        expects(&schema, "{}"),
        ["string | number | boolean | array | null | lazy"]
    );
    let lazy = build(|b| {
        let string = b.string();
        let lazy = b.declare();
        let items = b.array(lazy);
        let union = b.union([string, items]);
        b.define(lazy, union);
        lazy
    });
    assert_eq!(expects(&lazy, "1"), ["string | array"]);
}

#[test]
fn a_union_names_its_options_as_received_names_values() {
    let expects_union = |make: fn(&mut SchemaBuilder) -> NodeId| expects(&build(make), "[]");
    // a `nullable` is what its schema adds and then `null`
    assert_eq!(
        expects_union(|b| {
            let string = b.string();
            let number = b.number();
            let held = b.nullable(string);
            b.union([held, number])
        }),
        ["string | null | number"]
    );
    // `optional` and `with_default` are what their schema adds
    assert_eq!(
        expects_union(|b| {
            let string = b.string();
            let number = b.number();
            let boolean = b.boolean();
            let optional = b.optional(string);
            let held = b.nullable(boolean);
            let defaulted = b.with_default(held, Json::Null);
            b.union([number, optional, defaulted])
        }),
        ["number | string | boolean | null"]
    );
    // a `literal` or a `literals` is each of its values, deduplicated by text
    // with a `nullable`'s `null` and each other
    assert_eq!(
        expects_union(|b| {
            let string = b.string();
            let held = b.nullable(string);
            let null = b.literal(SchemaLiteral::Null);
            let a = b.literal("a");
            let zero = b.literal(0.0);
            let values = b.literals([
                SchemaLiteral::from("a"),
                SchemaLiteral::from("null"),
                SchemaLiteral::from(-0.0),
                SchemaLiteral::from(true),
                SchemaLiteral::from("x | y"),
            ]);
            b.union([held, null, a, zero, values])
        }),
        [r#"string | null | "a" | 0 | "null" | true | "x | y""#]
    );
    // every object schema is `object`, and an array `array`
    assert_eq!(
        expects(
            &build(|b| {
                let number = b.number();
                let strict = b.object([("schema", number)]);
                let loose = b.loose_object::<&str>([]);
                let strip = b.strip_object::<&str>([]);
                let record = b.record(number);
                let items = b.array(number);
                let tag = b.literal("t");
                let tagged = b.object([("k", tag)]);
                let tagged_union = b.tagged_union("k", [tagged]);
                b.union([strict, loose, strip, record, items, tagged_union])
            }),
            "true"
        ),
        ["object | array"]
    );
    // a union with nothing to name expects nothing
    assert_eq!(
        expects_union(|b| {
            let none = b.literals::<SchemaLiteral>([]);
            let empty = b.union([]);
            b.union([none, empty])
        }),
        [""]
    );
}

#[test]
fn literals_are_written_as_javascript_writes_them() {
    assert_eq!(expects(&build(|b| b.literal("a")), "1"), [r#""a""#]);
    assert_eq!(
        expects(&build(|b| b.literal("a\"b\nc")), "1"),
        [r#""a\"b\nc""#]
    );
    assert_eq!(expects(&build(|b| b.literal(-0.0)), "1"), ["0"]);
    assert_eq!(expects(&build(|b| b.literal(1e21)), "1"), ["1e+21"]);
    assert_eq!(expects(&build(|b| b.literal(1e-7)), "1"), ["1e-7"]);
    assert_eq!(
        expects(&build(|b| b.literal(0.1 + 0.2)), "1"),
        ["0.30000000000000004"]
    );
    assert_eq!(expects(&build(|b| b.literal(true)), "1"), ["true"]);
    assert_eq!(
        expects(&build(|b| b.literal(SchemaLiteral::Null)), "1"),
        ["null"]
    );
    let literals = build(|b| {
        b.literals([
            SchemaLiteral::from("a"),
            SchemaLiteral::from(1),
            SchemaLiteral::Null,
            SchemaLiteral::from(false),
            SchemaLiteral::from("null"),
            SchemaLiteral::from(-1.5),
        ])
    });
    assert_eq!(
        expects(&literals, "[]"),
        [r#""a" | 1 | null | false | "null" | -1.5"#]
    );
    assert_eq!(failures(&literals, "[]"), [": literals received Array"]);
    assert_eq!(
        expects(&build(|b| b.literals::<SchemaLiteral>([])), "1"),
        [""]
    );
}

#[test]
fn bounds_are_written_as_javascript_writes_them() {
    let schema = build(|b| {
        let number = b.number();
        let min = b.min_value(-0.0);
        let max = b.max_value(1e21);
        let bounded = b.pipe([number, min, max]);
        let string = b.string();
        let longer = b.min_length(1.5);
        let shorter = b.max_length(1e21);
        let text = b.pipe([string, longer, shorter]);
        let none = b.max_length(-1.0);
        let never = b.pipe([string, none]);
        b.loose_object([("n", bounded), ("s", text), ("x", never)])
    });
    assert_eq!(
        expects(&schema, r#"{"n":-1,"s":"a","x":""}"#),
        [">= 0", "length >= 1.5", "length <= -1"]
    );
    assert_eq!(
        failures(&schema, r#"{"n":1e22,"s":"a","x":""}"#),
        [
            "n: max_value received Number",
            "s: min_length received String",
            "x: max_length received String"
        ]
    );
    assert_eq!(
        expects(&schema, r#"{"n":1e22,"s":"ab","x":""}"#),
        ["<= 1e+21", "length <= -1"]
    );
}

#[test]
fn a_union_expects_the_kinds_of_its_options() {
    let schema = build(|b| {
        let string = b.string();
        let one = b.literal(1);
        let optional = b.optional(string);
        let integer = b.integer();
        let min = b.min_value(0.0);
        let piped = b.pipe([integer, min]);
        let loose = b.loose_object([("a", string)]);
        let lazy = b.declare();
        b.define(lazy, loose);
        let inner = b.union([string]);
        b.union([string, one, optional, piped, loose, lazy, inner])
    });
    assert_eq!(
        expects(&schema, "null"),
        // a pipe by its first schema, and the union's string once
        ["string | 1 | integer | object | lazy"]
    );
    assert_eq!(expects(&build(|b| b.union([])), "null"), [""]);
}

#[test]
fn a_tagged_union_expects_an_object_then_the_values_of_its_options() {
    let schema = build(|b| {
        let a = b.literal("a");
        let zero = b.literal(0.0);
        let negative_zero = b.literal(-0.0);
        let null = b.literal(SchemaLiteral::Null);
        let yes = b.literal(true);
        let number = b.number();
        let first = b.object([("k", a), ("n", number)]);
        let second = b.object([("k", zero)]);
        let third = b.loose_object([("k", a)]);
        let fourth = b.object([("k", negative_zero)]);
        let fifth = b.object([("k", null)]);
        let sixth = b.object([("k", yes)]);
        b.tagged_union("k", [first, second, third, fourth, fifth, sixth])
    });
    assert_eq!(expects(&schema, "[]"), ["object"]);
    assert_eq!(expects(&schema, "null"), ["object"]);
    // each value once, where it first appears
    let values = r#""a" | 0 | null | true"#;
    assert_eq!(expects(&schema, "{}"), [values]);
    assert_eq!(expects(&schema, r#"{"k":[]}"#), [values]);
    assert_eq!(
        failures(&schema, r#"{"k":{}}"#),
        ["k: tagged_union received Object"]
    );
    assert_eq!(failures(&schema, "[]"), [": tagged_union received Array"]);
    // the option a value given twice selects is the later one
    assert_eq!(expects(&schema, r#"{"k":"a","n":"x"}"#), [""; 0]);
    assert_eq!(
        failures(&schema, r#"{"k":0,"n":1}"#),
        ["n: unknown_key received Number"]
    );
    assert_eq!(expects(&build(|b| b.tagged_union("k", [])), "{}"), [""]);
}

#[test]
fn the_issues_under_a_key_share_one_copy_of_it() {
    // a key over a hundred failing items, and under a second key: a copy an
    // issue would hold a long key of the text a hundred times
    let schema = build(|b| {
        let number = b.number();
        let items = b.array(number);
        let inner = b.record(items);
        b.record(inner)
    });
    let long = "k".repeat(1 << 10);
    let items = vec!["null"; MAX_ISSUES + 20].join(",");
    let text = format!(r#"{{"outer":{{"{long}":[{items}]}}}}"#);
    let issues = issues(&schema, &text);
    assert_eq!(issues.len(), MAX_ISSUES);
    let key_at = |issue: &SchemaIssue, at: usize| match &issue.path()[at] {
        PathSegment::Key(key) => Arc::clone(key),
        PathSegment::Index(_) => panic!("an index at {at}"),
    };
    let (outer, inner) = (key_at(&issues[0], 0), key_at(&issues[0], 1));
    assert_eq!((&*outer, &*inner), ("outer", long.as_str()));
    for issue in &issues {
        assert!(Arc::ptr_eq(&key_at(issue, 0), &outer));
        assert!(Arc::ptr_eq(&key_at(issue, 1), &inner));
    }
    // and nothing else holds one: the issues' own, and the two taken here
    assert_eq!(Arc::strong_count(&inner), MAX_ISSUES + 1);
    // a key past the cap, whose failure built no issue, is in no path
    let after = format!(r#"{{"a":[{items}],"{long}":[null]}}"#);
    let schema = build(|b| {
        let number = b.number();
        let items = b.array(number);
        b.record(items)
    });
    let issues = self::issues(&schema, &after);
    assert_eq!(issues.len(), MAX_ISSUES);
    assert!(
        issues
            .iter()
            .all(|issue| issue.path()[0] == PathSegment::Key("a".into()))
    );
}

#[test]
fn paths_tell_a_key_from_an_index() {
    let schema = build(|b| {
        let number = b.number();
        let items = b.array(number);
        let fields = b.record(items);
        b.array(fields)
    });
    let issues = issues(&schema, r#"[{"0":[1,null],"a":[[]],"b":1},2]"#);
    let paths: Vec<&[PathSegment]> = issues.iter().map(SchemaIssue::path).collect();
    let key = |key: &str| PathSegment::Key(key.into());
    assert_eq!(
        paths,
        [
            &[PathSegment::Index(0), key("0"), PathSegment::Index(1)][..],
            &[PathSegment::Index(0), key("a"), PathSegment::Index(0)],
            &[PathSegment::Index(0), key("b")],
            &[PathSegment::Index(1)],
        ]
    );
    let kinds: Vec<SchemaIssueKind> = issues.iter().map(SchemaIssue::kind).collect();
    assert_eq!(
        kinds,
        [
            SchemaIssueKind::Number,
            SchemaIssueKind::Number,
            SchemaIssueKind::Array,
            SchemaIssueKind::Record
        ]
    );
}

/// The interchange form a TypeScript schema serializes to has its
/// entries in JavaScript's order already. One written by hand need not,
/// and reports in that order all the same.
#[test]
fn a_schema_loaded_out_of_key_order_reports_in_javascript_order() {
    let number = r#"{"kind":"number"}"#;
    let schema = Schema::from_json(&format!(
            r#"{{"schema":{{"kind":"object","def":{{"b":{number},"10":{number},"a":{number},"2":{number},"01":{number}}}}}}}"#
        ))
        .unwrap();
    assert_eq!(
        failures(&schema, r#"{"z":1,"3":1}"#),
        [
            "2: number received Undefined",
            "10: number received Undefined",
            "b: number received Undefined",
            "a: number received Undefined",
            "01: number received Undefined",
            "3: unknown_key received Number",
            "z: unknown_key received Number"
        ]
    );
}

/// The entries of a schema built out of JavaScript's key order run in
/// it all the same, whichever object schema they are of: what
/// `Object.keys` gives of the same entries.
#[test]
fn a_schema_built_out_of_key_order_reports_in_javascript_order() {
    let keys = ["b", "10", "a", "2", "01", "4294967295", "0"];
    let entries = [
        "0: number received Undefined",
        "2: number received Undefined",
        "10: number received Undefined",
        "b: number received Undefined",
        "a: number received Undefined",
        "01: number received Undefined",
        "4294967295: number received Undefined",
    ];
    let unknown = [
        "3: unknown_key received Number",
        "z: unknown_key received Number",
    ];
    for kind in [
        SchemaKind::Object,
        SchemaKind::LooseObject,
        SchemaKind::StripObject,
    ] {
        let schema = build(|b| {
            let number = b.number();
            let entries = keys.map(|key| (key, number));
            match kind {
                SchemaKind::Object => b.object(entries),
                SchemaKind::LooseObject => b.loose_object(entries),
                _ => b.strip_object(entries),
            }
        });
        let mut expected = entries.to_vec();
        if kind == SchemaKind::Object {
            expected.extend(unknown);
        }
        assert_eq!(failures(&schema, r#"{"z":1,"3":1}"#), expected, "{kind}");
    }
    // and the entries of the option a `tagged_union` selects
    let schema = build(|b| {
        let number = b.number();
        let x = b.literal("x");
        let option = b.object([("b", number), ("10", number), ("k", x), ("2", number)]);
        b.tagged_union("k", [option])
    });
    assert_eq!(
        failures(&schema, r#"{"k":"x","z":1,"3":1}"#),
        [
            "2: number received Undefined",
            "10: number received Undefined",
            "b: number received Undefined",
            "3: unknown_key received Number",
            "z: unknown_key received Number",
        ]
    );
}

#[test]
fn validate_json_reports_what_is_not_json() {
    let schema = build(SchemaBuilder::number);
    assert_eq!(validate_json(&schema, "1"), Ok(Vec::new()));
    for text in ["", "{", "1 2", "1e400", r#"{"a":1,}"#] {
        assert_eq!(
            validate_json(&schema, text).map_err(|error| error.kind()),
            Err(matches_json(&schema, text).unwrap_err().kind()),
            "{text}"
        );
    }
}

/// How many options the unions run in `evaluate`.
fn option_runs(evaluate: impl FnOnce()) -> usize {
    OPTION_RUNS.with(|runs| runs.set(0));
    evaluate();
    OPTION_RUNS.with(std::cell::Cell::get)
}

/// `Expr`, a union of `options` objects each holding an array of `Expr`
/// and the literal that tells them apart. With the array first, every
/// option reads the whole value below it before it can fail. Its `lazy`,
/// then its union.
fn define_expr(b: &mut SchemaBuilder, options: usize, op_first: bool) -> (NodeId, NodeId) {
    let lazy = b.declare();
    let objects: Vec<NodeId> = (0..options)
        .map(|option| {
            let args = b.array(lazy);
            let op = b.literal(option.to_string().as_str());
            if op_first {
                b.object([("op", op), ("args", args)])
            } else {
                b.object([("args", args), ("op", op)])
            }
        })
        .collect();
    let union = b.union(objects);
    b.define(lazy, union);
    (lazy, union)
}

fn expr(options: usize, op_first: bool) -> Schema {
    build(|b| define_expr(b, options, op_first).0)
}

/// A chain of `depth` objects, each the only item of the one above's
/// `args`, every one matching the last option, and `leaf` the only item
/// of the deepest.
fn expr_chain(depth: usize, op: &str, leaf: &str) -> String {
    let open = r#"{"args":["#.repeat(depth);
    let close = format!(r#"],"op":"{op}"}}"#).repeat(depth);
    format!("{open}{leaf}{close}")
}

/// The option runs of `text` in each evaluator, each with its verdict,
/// asserted to be the same in all three.
fn option_runs_of(schema: &Schema, text: &str, matched: bool) -> usize {
    let exact = option_runs(|| assert_eq!(matches_json(schema, text), Ok(matched), "{text}"));
    let issues = option_runs(|| {
        assert_eq!(validate_json(schema, text).unwrap().is_empty(), matched);
    });
    let stream = option_runs(|| {
        assert_eq!(crate::stream::matches_json(schema, text), Ok(matched));
    });
    assert_eq!((issues, stream), (exact, exact), "{text}");
    exact
}

/// A union a `lazy` brings back to the same value through each of its
/// options runs them once per value, and not once per path to it, which
/// multiplies by the options with each level: the count is linear in the
/// depth, to the deepest input the parser reads.
#[test]
fn a_recursive_union_runs_its_options_once_per_value() {
    for options in [2, 3] {
        let schema = expr(options, false);
        let last = (options - 1).to_string();
        // small depths first, where the count without the memo is still
        // countable, so that losing it fails here and not by hanging
        for depth in [1, 2, 3, 10, 20, 63] {
            let matching = expr_chain(depth, &last, "");
            // the deepest object has no option's literal
            let failing = expr_chain(depth - 1, &last, r#"{"args":[],"op":"none"}"#);
            // each object runs every option, the last matching or none
            let runs = options * depth;
            assert_eq!(option_runs_of(&schema, &matching, true), runs);
            assert_eq!(option_runs_of(&schema, &failing, false), runs);
        }
    }
}

/// A union whose options a `literal` first tells apart keeps no verdicts,
/// and needs none: an option that isn't the value's fails at the literal,
/// so the count is linear in the depth without them.
#[test]
fn a_union_told_apart_first_runs_its_options_once_per_value() {
    for options in [2, 3] {
        let mut union = None;
        let schema = build(|b| {
            let (lazy, id) = define_expr(b, options, true);
            union = Some(id);
            lazy
        });
        assert_eq!(schema.memoized[union.unwrap().index()], [false, false]);
        let last = (options - 1).to_string();
        let chain = |depth: usize, leaf: &str| {
            let open = format!(r#"{{"op":"{last}","args":["#).repeat(depth);
            format!("{open}{leaf}{}", "]}".repeat(depth))
        };
        for depth in [1, 2, 3, 10, 20, 63] {
            let matching = chain(depth, "");
            let failing = chain(depth - 1, r#"{"op":"none","args":[]}"#);
            let runs = options * depth;
            assert_eq!(option_runs_of(&schema, &matching, true), runs);
            assert_eq!(option_runs_of(&schema, &failing, false), runs);
        }
    }
}

/// A union of two arrays that reach its cycle keeps its verdicts on
/// arrays and on nothing else: each array runs both options once, and
/// the deepest, which holds a number, runs them on the number too.
#[test]
fn a_union_keeps_its_verdicts_on_the_container_it_is_memoized_for() {
    let mut union = None;
    let schema = build(|b| {
        let lazy = b.declare();
        let first = b.array(lazy);
        let second = b.array(lazy);
        let id = b.union([first, second]);
        union = Some(id);
        b.define(lazy, id);
        lazy
    });
    assert_eq!(schema.memoized[union.unwrap().index()], [true, false]);
    for depth in [1, 2, 3, 10, 20, 126] {
        let text = format!("{}1{}", "[".repeat(depth), "]".repeat(depth));
        assert_eq!(option_runs_of(&schema, &text, false), 2 * depth + 4);
    }
}

/// `U_k`, a chain of recursive schemas whose second option reads one level
/// in to the next: each union's two options reach a cycle, its own and
/// the next, so it keeps its verdicts, and the count stays polynomial in
/// the depth however long the chain. Each option that reads into the
/// next cycle walks what is below again, which is the square.
#[test]
fn a_chain_of_recursive_schemas_stays_polynomial_in_the_depth() {
    let chain = |links: usize| {
        build(|b| {
            let json = b.declare();
            let null = b.literal(SchemaLiteral::Null);
            let array = b.array(json);
            let record = b.record(json);
            let value = b.union([null, array, record]);
            b.define(json, value);
            let mut next = json;
            for _ in 0..links {
                let lazy = b.declare();
                let items = b.array(lazy);
                let a = b.literal("a");
                let own = b.object([("x", items), ("t", a)]);
                let items = b.array(next);
                let on = b.loose_object([("x", items)]);
                let union = b.union([own, on]);
                b.define(lazy, union);
                next = lazy;
            }
            next
        })
    };
    let text = |depth: usize| {
        format!(
            "{}{}",
            r#"{"x":["#.repeat(depth),
            r#"],"t":"b"}"#.repeat(depth)
        )
    };
    // small depths first, so that losing the bound fails here and not by
    // hanging
    for (links, depths) in [(4, &[1, 2, 3, 8, 16, 32, 63][..]), (40, &[8, 20][..])] {
        let schema = chain(links);
        for &depth in depths {
            // past the chain, a `t` is a string, which the last link's
            // JSON values don't have
            let runs = option_runs_of(&schema, &text(depth), depth <= links);
            assert!(
                runs <= 4 * depth * depth,
                "{links} links, depth {depth}: {runs}"
            );
        }
    }
}

/// A memoized union asked of an array, and of the object that is its
/// first item, keeps two verdicts: the array's is not read back for the
/// object. `Json` holds the object past its tag, so the two addresses
/// differ as it is laid out today, and this guards the key against a
/// layout that has them the same.
#[test]
fn an_array_and_its_first_item_are_kept_apart() {
    let mut memoized = None;
    let schema = build(|b| {
        let lazy = b.declare();
        // two options for an array and two for an object come back, so
        // it keeps its verdicts on both
        let array = b.array(lazy);
        let other_array = b.array(lazy);
        let one = b.literal(1.0);
        let k_value = b.union([lazy, one]);
        let k = b.object([("k", k_value)]);
        let record = b.record(lazy);
        let recursive = b.union([array, other_array, k, record]);
        memoized = Some(recursive);
        b.define(lazy, recursive);
        let number = b.number();
        let item = b.union([lazy, number]);
        let items = b.array(item);
        let a = b.literal("a");
        let bb = b.literal("b");
        let first = b.object([("x", lazy), ("t", a)]);
        let second = b.object([("x", items), ("t", bb)]);
        b.union([first, second])
    });
    let memoized = memoized.unwrap();
    assert!(schema.memoizes_on(memoized, Container::Array));
    assert!(schema.memoizes_on(memoized, Container::Object));
    // the first option keeps the object's verdict, true, then the
    // array's, false, and the second asks of the object again
    let text = r#"{"x":[{"k":1},5],"t":"b"}"#;
    assert_eq!(matches_json(&schema, text), Ok(true));
    assert_eq!(crate::stream::matches_json(&schema, text), Ok(true));
    assert_eq!(validate_json(&schema, text), Ok(Vec::new()));
}

/// The streaming evaluator reads each item that more than one option
/// could match into a tree of its own, dropped before the next: no
/// verdict outlives its tree, whose addresses the next can have. Whether
/// the next has them is the allocator's to say, so this guards the
/// lifetime of a memo and doesn't prove it.
#[test]
fn no_verdict_outlives_its_tree() {
    let item = |op: &str| expr_chain(3, op, "");
    let mut memoized = None;
    let items = build(|b| {
        let (lazy, union) = define_expr(b, 2, false);
        memoized = Some(union);
        b.array(lazy)
    });
    assert!(items.memoizes_on(memoized.unwrap(), Container::Object));
    for count in [2, 3, 10] {
        let mut texts: Vec<String> = (0..count).map(|_| item("1")).collect();
        let last = texts.len() - 1;
        texts[last] = item("2");
        let text = format!("[{}]", texts.join(","));
        assert_eq!(
            crate::stream::matches_json(&items, &text),
            Ok(false),
            "{text}"
        );
        assert_eq!(matches_json(&items, &text), Ok(false), "{text}");
    }
}

/// The deepest input the parser reads, against the most nesting a schema
/// may have at every level, on a small stack: what the limit on nesting
/// is for. A debug build, as the tests are, has the largest frames.
#[test]
fn the_deepest_input_under_the_most_nesting_fits_a_small_stack() {
    use crate::schema::MAX_NESTING;
    // three quarters of what a spawned thread has by default
    let stack = 3 << 19;
    let nested = build(|b| {
        let lazy = b.declare();
        let array = b.array(lazy);
        // each union is one more step around the array at every level
        let mut id = array;
        for _ in 0..MAX_NESTING - 1 {
            let never = b.bigint();
            id = b.union([never, id]);
        }
        b.define(lazy, id);
        lazy
    });
    // the same for an object, with a second option at every union that
    // comes back and fails at once, so that every union keeps its
    // verdicts and is asked through the frames that keep them
    let mut unions = Vec::new();
    let nested_memoized = build(|b| {
        let lazy = b.declare();
        let mut id = b.record(lazy);
        for _ in 0..MAX_NESTING - 1 {
            let never = b.literal("never");
            let back = b.object([("t", never), ("a", lazy)]);
            id = b.union([back, id]);
            unions.push(id);
        }
        b.define(lazy, id);
        lazy
    });
    assert!(
        unions
            .iter()
            .all(|&id| nested_memoized.memoizes_on(id, Container::Object))
    );
    let arrays = build(|b| {
        let lazy = b.declare();
        let array = b.array(lazy);
        b.define(lazy, array);
        lazy
    });
    let objects = build(|b| {
        let lazy = b.declare();
        let optional = b.optional(lazy);
        let object = b.object([("a", optional)]);
        b.define(lazy, object);
        lazy
    });
    let records = build(|b| {
        let lazy = b.declare();
        let record = b.record(lazy);
        b.define(lazy, record);
        lazy
    });
    // a pipe that starts with a pipe, as far as that goes, at every level
    let pipes = |b: &mut SchemaBuilder, mut id: NodeId, count: usize| {
        for _ in 0..count {
            let min = b.min_length(0.0);
            id = b.pipe([id, min]);
        }
        id
    };
    let piped = build(|b| {
        let lazy = b.declare();
        let array = b.array(lazy);
        let id = pipes(b, array, MAX_NESTING - 1);
        b.define(lazy, id);
        lazy
    });
    // and the same under a union, which the streaming evaluator steps
    // through to its one option for an array
    let piped_option = build(|b| {
        let lazy = b.declare();
        let array = b.array(lazy);
        let id = pipes(b, array, MAX_NESTING - 2);
        let never = b.bigint();
        let either = b.union([never, id]);
        b.define(lazy, either);
        lazy
    });
    // the deepest frames of all: one pipe inside as many unions as fit
    let piped_unions = build(|b| {
        let lazy = b.declare();
        let array = b.array(lazy);
        let mut id = pipes(b, array, 1);
        for _ in 0..MAX_NESTING - 2 {
            let never = b.bigint();
            id = b.union([never, id]);
        }
        b.define(lazy, id);
        lazy
    });
    let deepest_array = format!("{}{}", "[".repeat(127), "]".repeat(127));
    let deepest_object = format!("{}{{}}{}", r#"{"a":"#.repeat(126), "}".repeat(126));
    // and the same with the innermost value one no schema there takes, so
    // that a failure is reported, and its path built, from the bottom up
    let deepest_array_wrong = format!("{}1{}", "[".repeat(126), "]".repeat(126));
    let deepest_object_wrong = format!("{}1{}", r#"{"a":"#.repeat(126), "}".repeat(126));
    let thread = std::thread::Builder::new()
        .stack_size(stack)
        .spawn(move || {
            let array = (&deepest_array, &deepest_array_wrong);
            let object = (&deepest_object, &deepest_object_wrong);
            for (schema, (text, wrong)) in [
                (&nested, array),
                (&nested_memoized, object),
                (&piped, array),
                (&piped_option, array),
                (&piped_unions, array),
                (&arrays, array),
                (&objects, object),
                (&records, object),
            ] {
                assert_eq!(matches_json(schema, text), Ok(true));
                assert_eq!(crate::stream::matches_json(schema, text), Ok(true));
                assert_eq!(validate_json(schema, text), Ok(Vec::new()));
                assert_eq!(matches_json(schema, wrong), Ok(false));
                assert_eq!(crate::stream::matches_json(schema, wrong), Ok(false));
                let issues = validate_json(schema, wrong).unwrap();
                assert_eq!(issues.len(), 1, "{issues:?}");
            }
            // where no union probes it, the issue is at the bottom
            let issues = validate_json(&arrays, &deepest_array_wrong).unwrap();
            assert_eq!(issues[0].path().len(), 126);
            let issues = validate_json(&records, &deepest_object_wrong).unwrap();
            assert_eq!(issues[0].path().len(), 126);
        });
    thread.unwrap().join().unwrap();
}

#[test]
fn the_steps_after_to_lower_case_are_given_the_lowercase() {
    // a dotted capital I is two units lowercase
    let longer = build(|b| {
        let string = b.string();
        let lower = b.to_lower_case();
        let max = b.max_length(1.0);
        b.pipe([string, lower, max])
    });
    check_exact(&longer, &[r#""A""#, r#""a""#], &[r#""\u0130""#]);
    assert_eq!(
        failures(&longer, r#""\u0130""#),
        [": max_length received String"]
    );
    // a step before it is given the input
    let before = build(|b| {
        let string = b.string();
        let max = b.max_length(1.0);
        let lower = b.to_lower_case();
        b.pipe([string, max, lower])
    });
    check_exact(&before, &[r#""\u0130""#], &[r#""ab""#]);
    // an `iso_datetime` after it is given a lowercase `t` and `z`, and
    // matches nothing, and one before it matches as it would alone
    let datetime = |after: bool| {
        build(move |b| {
            let string = b.string();
            let lower = b.to_lower_case();
            let test = b.iso_datetime();
            b.pipe(if after {
                [string, lower, test]
            } else {
                [string, test, lower]
            })
        })
    };
    check_exact(
        &datetime(false),
        &[r#""2024-01-01T00:00:00Z""#],
        &[r#""x""#],
    );
    check_exact(&datetime(true), &[], &[r#""2024-01-01T00:00:00Z""#]);
    assert_eq!(
        failures(&datetime(true), r#""2024-01-01T00:00:00Z""#),
        [": iso_datetime received String"]
    );
    // through a pipe it starts with, whose actions come first
    let nested = build(|b| {
        let string = b.string();
        let lower = b.to_lower_case();
        let inner = b.pipe([string, lower]);
        let max = b.max_length(1.0);
        let again = b.to_lower_case();
        b.pipe([inner, max, again])
    });
    check_exact(&nested, &[r#""A""#], &[r#""\u0130""#, "1"]);
    // a uuid either side of it, in either case
    for uuid_first in [true, false] {
        let schema = build(move |b| {
            let string = b.string();
            let uuid = b.uuid();
            let lower = b.to_lower_case();
            b.pipe(if uuid_first {
                [string, uuid, lower]
            } else {
                [string, lower, uuid]
            })
        });
        check_exact(
            &schema,
            &[
                r#""123E4567-E89B-42D3-A456-426614174000""#,
                r#""ffffffff-FFFF-ffff-FFFF-ffffffffffff""#,
            ],
            &[r#""x""#, "null"],
        );
    }
}

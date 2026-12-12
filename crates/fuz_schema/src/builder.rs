//! The builder: how a `Schema` is made, and where one the crate does not
//! carry across from the TypeScript library is refused.

use std::collections::HashSet;

use crate::bits::Bits;
use crate::error::{SchemaBuildError, SchemaBuildErrorKind};
use crate::js;
use crate::json::{self, Json, Value};
use crate::schema::compare_literal;
use crate::schema::{
    Candidates, MAX_NESTING, NodeId, Schema, SchemaEntries, SchemaKind, SchemaLiteral, SchemaNode,
    TaggedUnionDef, UnionTexts, WithDefaultDef,
};
use crate::walk;

/// Builds a `Schema` one node at a time.
///
/// Every method but `build` adds a node and returns its id, to give to the
/// methods that take schemas. A schema that refers to itself declares a
/// `lazy`, uses its id, and defines it once the schema it defers to exists:
///
/// ```
/// use fuz_schema::SchemaBuilder;
///
/// let mut builder = SchemaBuilder::new();
/// let tree = builder.declare();
/// let children = builder.array(tree);
/// let node = builder.object([("children", children)]);
/// builder.define(tree, node);
/// let schema = builder.build(tree)?;
/// assert!(schema.matches_json(r#"{"children":[{"children":[]}]}"#)?);
/// assert!(!schema.matches_json(r#"{"children":[1]}"#)?);
/// # Ok::<(), Box<dyn std::error::Error>>(())
/// ```
///
/// Nothing is checked until `build`, which refuses what the crate does not
/// carry across from the TypeScript library.
#[derive(Debug, Clone, Default)]
pub struct SchemaBuilder {
    nodes: Vec<SchemaNode>,
    /// Every `lazy`, with the name its target has in the interchange form.
    lazies: Vec<(NodeId, Box<str>)>,
    /// A `define` that could not be done, reported by `build`.
    deferred: Option<SchemaBuildErrorKind>,
}

impl SchemaBuilder {
    /// A builder with no nodes.
    pub fn new() -> Self {
        Self::default()
    }

    fn push(&mut self, node: SchemaNode) -> NodeId {
        let id = NodeId::new(self.nodes.len());
        self.nodes.push(node);
        id
    }

    /// Matches a string.
    pub fn string(&mut self) -> NodeId {
        self.push(SchemaNode::String)
    }

    /// Matches a finite number, which every number of a JSON text the crate
    /// reads is.
    pub fn number(&mut self) -> NodeId {
        self.push(SchemaNode::Number)
    }

    /// Matches a boolean.
    pub fn boolean(&mut self) -> NodeId {
        self.push(SchemaNode::Boolean)
    }

    /// Matches a bigint, which JSON never holds.
    pub fn bigint(&mut self) -> NodeId {
        self.push(SchemaNode::Bigint)
    }

    /// Matches anything, and needs the key of the entry it is reached from:
    /// as the entry itself, and under a `nullable`, a `lazy`, or a `union`.
    pub fn unknown(&mut self) -> NodeId {
        self.push(SchemaNode::Unknown)
    }

    /// Matches `value` by JavaScript's `===`.
    pub fn literal(&mut self, value: impl Into<SchemaLiteral>) -> NodeId {
        self.push(SchemaNode::Literal(value.into()))
    }

    /// Matches any of `values`.
    pub fn literals<T: Into<SchemaLiteral>>(
        &mut self,
        values: impl IntoIterator<Item = T>,
    ) -> NodeId {
        self.push(SchemaNode::Literals(
            values.into_iter().map(Into::into).collect(),
        ))
    }

    /// Accepts a missing key, or matches `schema`.
    pub fn optional(&mut self, schema: NodeId) -> NodeId {
        self.push(SchemaNode::Optional(schema))
    }

    /// Accepts `null`, or matches `schema`.
    pub fn nullable(&mut self, schema: NodeId) -> NodeId {
        self.push(SchemaNode::Nullable(schema))
    }

    /// Accepts a missing key, or matches `schema`. `value` is what the key is
    /// given in the output, and is not validated.
    pub fn with_default(&mut self, schema: NodeId, value: Json) -> NodeId {
        self.push(SchemaNode::WithDefault(Box::new(WithDefaultDef {
            schema,
            value,
        })))
    }

    /// Declares a `lazy`, to be given the schema it defers to with `define`.
    pub fn declare(&mut self) -> NodeId {
        let name = format!("${}", self.lazies.len());
        self.declare_named(name.into_boxed_str())
    }

    /// Declares a `lazy` whose target has `name` in the interchange form.
    pub(crate) fn declare_named(&mut self, name: Box<str>) -> NodeId {
        let id = self.push(SchemaNode::Lazy(NodeId::UNDEFINED));
        self.lazies.push((id, name));
        id
    }

    /// Gives the `lazy` declared as `lazy` the schema it defers to.
    ///
    /// A `lazy` that is not one `declare` returned, or that is already
    /// defined, makes `build` fail.
    pub fn define(&mut self, lazy: NodeId, schema: NodeId) {
        match self.nodes.get_mut(lazy.index()) {
            Some(SchemaNode::Lazy(target)) if *target == NodeId::UNDEFINED => *target = schema,
            Some(SchemaNode::Lazy(_)) => {
                self.deferred
                    .get_or_insert(SchemaBuildErrorKind::RedefinedLazy);
            }
            _ => {
                self.deferred
                    .get_or_insert(SchemaBuildErrorKind::InvalidNode);
            }
        }
    }

    fn entries<K: Into<Box<str>>>(entries: impl IntoIterator<Item = (K, NodeId)>) -> SchemaEntries {
        let entries = entries
            .into_iter()
            .map(|(key, schema)| (key.into(), schema))
            .collect();
        SchemaEntries::new(entries)
    }

    /// Matches an object with `entries` and no other key.
    pub fn object<K: Into<Box<str>>>(
        &mut self,
        entries: impl IntoIterator<Item = (K, NodeId)>,
    ) -> NodeId {
        self.push(SchemaNode::Object(Box::new(Self::entries(entries))))
    }

    /// Matches an object with `entries`, whatever other keys it has.
    pub fn loose_object<K: Into<Box<str>>>(
        &mut self,
        entries: impl IntoIterator<Item = (K, NodeId)>,
    ) -> NodeId {
        self.push(SchemaNode::LooseObject(Box::new(Self::entries(entries))))
    }

    /// Matches an object with `entries`, whatever other keys it has.
    pub fn strip_object<K: Into<Box<str>>>(
        &mut self,
        entries: impl IntoIterator<Item = (K, NodeId)>,
    ) -> NodeId {
        self.push(SchemaNode::StripObject(Box::new(Self::entries(entries))))
    }

    /// Matches an object whose values all match `schema`.
    pub fn record(&mut self, schema: NodeId) -> NodeId {
        self.push(SchemaNode::Record(schema))
    }

    /// Matches an array whose items all match `schema`.
    pub fn array(&mut self, schema: NodeId) -> NodeId {
        self.push(SchemaNode::Array(schema))
    }

    /// Matches when any of `options` does, tried in order.
    pub fn union(&mut self, options: impl IntoIterator<Item = NodeId>) -> NodeId {
        self.push(SchemaNode::Union(options.into_iter().collect()))
    }

    /// Matches the object schema in `options` whose `literal` entry at `key`
    /// equals the value's.
    pub fn tagged_union(
        &mut self,
        key: impl Into<Box<str>>,
        options: impl IntoIterator<Item = NodeId>,
    ) -> NodeId {
        self.push(SchemaNode::TaggedUnion(Box::new(TaggedUnionDef {
            key: key.into(),
            options: options.into_iter().collect(),
            table: Box::default(),
            sorted: Box::default(),
        })))
    }

    /// Matches when every one of `steps` does: a schema that fixes the type
    /// of the value, then actions for that type.
    pub fn pipe(&mut self, steps: impl IntoIterator<Item = NodeId>) -> NodeId {
        self.push(SchemaNode::Pipe(steps.into_iter().collect()))
    }

    /// An action: a string or array of at least `min` length.
    pub fn min_length(&mut self, min: f64) -> NodeId {
        self.push(SchemaNode::MinLength(min))
    }

    /// An action: a string or array of at most `max` length.
    pub fn max_length(&mut self, max: f64) -> NodeId {
        self.push(SchemaNode::MaxLength(max))
    }

    /// An action: a number at least `min`.
    pub fn min_value(&mut self, min: f64) -> NodeId {
        self.push(SchemaNode::MinValue(min))
    }

    /// An action: a number at most `max`.
    pub fn max_value(&mut self, max: f64) -> NodeId {
        self.push(SchemaNode::MaxValue(max))
    }

    /// Matches a number with no fraction. An action too.
    pub fn integer(&mut self) -> NodeId {
        self.push(SchemaNode::Integer)
    }

    /// Matches an integer every neighbor of which is a distinct double. An
    /// action too.
    pub fn safe_integer(&mut self) -> NodeId {
        self.push(SchemaNode::SafeInteger)
    }

    /// An action: a string that is a UUID of RFC 9562.
    pub fn uuid(&mut self) -> NodeId {
        self.push(SchemaNode::Uuid)
    }

    /// An action: a string that is a date and time of RFC 3339 in UTC.
    pub fn iso_datetime(&mut self) -> NodeId {
        self.push(SchemaNode::IsoDatetime)
    }

    /// An action: a string, lowercase for the steps after it.
    pub fn to_lower_case(&mut self) -> NodeId {
        self.push(SchemaNode::ToLowerCase)
    }

    /// Checks the nodes reachable from `root` and from every defined `lazy`,
    /// and makes the schema that starts at `root`.
    ///
    /// It reaches nothing of the issues: no `expected` text, no
    /// `js::number_to_string` or `js::quote`, no formatting of an `f64`. The
    /// wasm build carries `build`, the loader, and the verdicts, and not the
    /// issues, so what this reaches is in its bytes: an issue's text brings
    /// core's float formatting and its tables along. What an issue needs is
    /// made where the issue is, in `walk::Collect`, and a union's `expected`
    /// is written at its first failure into the slot `build` leaves for it.
    ///
    /// # Errors
    ///
    /// When the schema is one the crate refuses, with the reason and a path to
    /// it. See `SchemaBuildErrorKind`.
    pub fn build(self, root: NodeId) -> Result<Schema, SchemaBuildError> {
        let Self {
            mut nodes,
            lazies,
            deferred,
        } = self;
        // no schema is made that the evaluators would misread a number under
        if !json::parser_reads_numbers() {
            return Err(SchemaBuildError::new(
                SchemaBuildErrorKind::ArbitraryPrecision,
                "",
            ));
        }
        if let Some(kind) = deferred {
            return Err(SchemaBuildError::new(kind, ""));
        }
        if nodes.len() >= NodeId::UNDEFINED.index() {
            return Err(SchemaBuildError::new(
                SchemaBuildErrorKind::TooManyNodes,
                "",
            ));
        }
        let order = Checker::new(&nodes, &lazies, root)?.check()?;
        for node in &mut nodes {
            if let SchemaNode::Object(entries)
            | SchemaNode::LooseObject(entries)
            | SchemaNode::StripObject(entries) = node
            {
                entries.finish();
            }
        }
        for &id in &order {
            if let SchemaNode::TaggedUnion(tagged_union) = &nodes[id.index()] {
                let table = tagged_union_table(&nodes, tagged_union);
                if let SchemaNode::TaggedUnion(tagged_union) = &mut nodes[id.index()] {
                    tagged_union.table = table;
                    tagged_union.index();
                }
            }
        }
        // a node out of reach was not checked, is never evaluated, and reads
        // as not accepting
        let mut memo = vec![None; nodes.len()];
        for &id in &order {
            accepts_any(&nodes, id, &mut memo);
        }
        let any = memo.into_iter().map(|any| any == Some(true)).collect();
        let mut memo = vec![None; nodes.len()];
        let mut candidates = vec![[Candidates::None; 2]; nodes.len()];
        for &id in &order {
            if let SchemaNode::Union(options) = &nodes[id.index()] {
                candidates[id.index()] = union_candidates(&nodes, options, &mut memo);
            }
        }
        // a union with two options that reach a cycle, and could take the
        // same array or object, can be asked of one value once for each of
        // them at every level above: its verdicts on those are kept
        let reaches = reaches_cycle(&nodes, &order);
        let mut memoized = vec![[false; 2]; nodes.len()];
        for &id in &order {
            if let SchemaNode::Union(options) = &nodes[id.index()] {
                memoized[id.index()] = union_memoized(&nodes, &reaches, options, &mut memo);
            }
        }
        let union_texts = UnionTexts::new(nodes.len());
        let mut schema = Schema {
            nodes: nodes.into_boxed_slice(),
            root,
            any,
            candidates: candidates.into_boxed_slice(),
            memoized: memoized.into_boxed_slice(),
            union_texts,
        };
        // an entry is required when a missing key fails it, which the tree
        // evaluator is asked
        for &id in &order {
            let Some(entries) = schema.at(id).entries() else {
                continue;
            };
            let mut required = Bits::new(entries.len());
            for (position, (_, entry)) in entries.iter().enumerate() {
                if !walk::run(
                    &schema,
                    entry,
                    Value::Undefined,
                    &mut walk::Probe::default(),
                ) {
                    required.insert(position);
                }
            }
            if let SchemaNode::Object(entries)
            | SchemaNode::LooseObject(entries)
            | SchemaNode::StripObject(entries) = &mut schema.nodes[id.index()]
            {
                entries.required = required;
            }
        }
        Ok(schema)
    }
}

/// The discriminator values of a tagged union's options and the option each
/// selects.
///
/// A value given more than once has one row, where it was first given, with
/// the last option given for it, as the `Map` of the library's `tagged_union`
/// keeps a key it is set twice. Found by sorting, so a table of many options
/// is not compared row against row.
fn tagged_union_table(
    nodes: &[SchemaNode],
    tagged_union: &TaggedUnionDef,
) -> Box<[(SchemaLiteral, NodeId)]> {
    // a row an option, and `None` for one a row before it stands for
    let mut rows: Vec<(&SchemaLiteral, Option<NodeId>)> = Vec::new();
    for &option in &tagged_union.options {
        let literal = nodes
            .get(option.index())
            .and_then(SchemaNode::entries)
            .and_then(|entries| entries.get(&tagged_union.key))
            .and_then(|entry| nodes.get(entry.index()));
        // an option without one was refused, or is out of reach of the root
        let Some(SchemaNode::Literal(literal)) = literal else {
            continue;
        };
        rows.push((literal, Some(option)));
    }
    // the rows by value, and of one value by where they were given
    let order = json::sort_positions(rows.len(), &mut |a, b| {
        compare_literals(rows[a].0, rows[b].0).then(a.cmp(&b))
    });
    let mut first = 0;
    for at in 1..order.len() {
        if literals_equal(rows[order[at]].0, rows[order[first]].0) {
            rows[order[first]].1 = rows[order[at]].1.take();
        } else {
            first = at;
        }
    }
    let mut table = Vec::new();
    for (literal, option) in rows {
        if let Some(option) = option {
            table.push((literal.clone(), option));
        }
    }
    table.into_boxed_slice()
}

/// The order of two literals that `compare_literal` gives a literal and a
/// value: equal where `literals_equal` says they are one.
fn compare_literals(a: &SchemaLiteral, b: &SchemaLiteral) -> std::cmp::Ordering {
    count_comparison();
    compare_literal(a, b.as_value())
}

#[cfg(test)]
thread_local! {
    /// How many literals and keys the two passes below have compared, which a
    /// test reads to hold them to the size of what they are given.
    pub(super) static COMPARISONS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[cfg(test)]
fn count_comparison() {
    COMPARISONS.set(COMPARISONS.get() + 1);
}

#[cfg(not(test))]
const fn count_comparison() {}

/// Whether two literals are one value, as `===` and the keys of a `Map` have
/// it: `0` and `-0` are one.
fn literals_equal(a: &SchemaLiteral, b: &SchemaLiteral) -> bool {
    count_comparison();
    match (a, b) {
        (SchemaLiteral::Number(a), SchemaLiteral::Number(b)) => js::number_equals(*a, *b),
        _ => a == b,
    }
}

/// Whether the node accepts every value that is present.
///
/// Recurses only along `SchemaNode::nesting`, which `Checker` has bounded for the
/// nodes it reached, the only ones this is asked of.
fn accepts_any(nodes: &[SchemaNode], id: NodeId, memo: &mut [Option<bool>]) -> bool {
    if let Some(known) = memo[id.index()] {
        return known;
    }
    let node = &nodes[id.index()];
    let any = match node {
        SchemaNode::Unknown => true,
        SchemaNode::Optional(_)
        | SchemaNode::Nullable(_)
        | SchemaNode::WithDefault(_)
        | SchemaNode::Lazy(_) => node
            .nesting()
            .iter()
            .all(|&schema| accepts_any(nodes, schema, memo)),
        SchemaNode::Union(options) => options
            .iter()
            .any(|&option| accepts_any(nodes, option, memo)),
        _ => false,
    };
    memo[id.index()] = Some(any);
    any
}

/// Whether the node could match an array, and whether it could an object.
///
/// It could when what it steps to for the same value could: a wrapper, a
/// `lazy`, and the first schema of a `pipe` are looked through, and a `union`
/// could when any option could. The answer is of the kind and not of what is
/// held, so an array schema could match an array whatever its items are.
///
/// Recurses only along `SchemaNode::nesting`, as `accepts_any` does.
fn holds_containers(nodes: &[SchemaNode], id: NodeId, memo: &mut [Option<[bool; 2]>]) -> [bool; 2] {
    if let Some(known) = memo[id.index()] {
        return known;
    }
    let node = &nodes[id.index()];
    let holds = match node {
        SchemaNode::Unknown => [true, true],
        SchemaNode::Array(_) => [true, false],
        SchemaNode::Object(_)
        | SchemaNode::LooseObject(_)
        | SchemaNode::StripObject(_)
        | SchemaNode::Record(_)
        | SchemaNode::TaggedUnion(_) => [false, true],
        // the rest are scalars and actions, which step nowhere
        _ => node.nesting().iter().fold([false, false], |holds, &next| {
            let [array, object] = holds_containers(nodes, next, memo);
            [holds[0] || array, holds[1] || object]
        }),
    };
    memo[id.index()] = Some(holds);
    holds
}

/// The candidates of a `union` with `options`, for an array and for an object.
fn union_candidates(
    nodes: &[SchemaNode],
    options: &[NodeId],
    memo: &mut [Option<[bool; 2]>],
) -> [Candidates; 2] {
    let mut candidates = [Candidates::None; 2];
    for &option in options {
        let holds = holds_containers(nodes, option, memo);
        for (candidates, holds) in candidates.iter_mut().zip(holds) {
            if holds {
                *candidates = match candidates {
                    Candidates::None => Candidates::One(option),
                    _ => Candidates::Many,
                };
            }
        }
    }
    candidates
}

/// Whether the `union` with `options` keeps its verdicts on arrays, and on
/// objects: when two or more of the options that could take one reach a
/// cycle, unless a `literal` tells those objects apart first, see
/// `told_apart`.
///
/// An option that reaches no cycle reads the value it is given no deeper than
/// the schema under it goes. Only an option that reaches one can read without
/// end, so a union with one such option for a value carries every path that
/// reaches it on into one path, and one with two doubles them at every level
/// it is asked at. Its verdicts, kept, are computed once for each value.
fn union_memoized(
    nodes: &[SchemaNode],
    reaches: &[bool],
    options: &[NodeId],
    memo: &mut [Option<[bool; 2]>],
) -> [bool; 2] {
    let mut recursive = [Vec::new(), Vec::new()];
    for &option in options {
        if reaches[option.index()] {
            let holds = holds_containers(nodes, option, memo);
            for (recursive, holds) in recursive.iter_mut().zip(holds) {
                if holds {
                    recursive.push(option);
                }
            }
        }
    }
    let [arrays, objects] = recursive;
    [
        arrays.len() > 1,
        objects.len() > 1 && !told_apart(nodes, reaches, &objects),
    ]
}

/// Whether one key tells `options` apart before any of them reads on into a
/// cycle: each, looked through its wrappers and `lazy`, is an object schema
/// with a `literal` at the key, their values distinct, and the entry runs
/// before every entry that reaches a cycle.
///
/// The walker runs an object's entries in order, and a probe stops at the
/// first that fails. A missing key is `undefined`, which no `literal` is. So
/// of the options asked of one object, at most one gets past the key and
/// reads on without end.
fn told_apart(nodes: &[SchemaNode], reaches: &[bool], options: &[NodeId]) -> bool {
    // every option's literal entries that run before it reaches a cycle
    let mut found: Vec<(&str, &SchemaLiteral)> = Vec::new();
    for &option in options {
        let Some(entries) = object_entries(nodes, option) else {
            return false;
        };
        for (key, entry) in entries.iter() {
            if reaches[entry.index()] {
                break;
            }
            if let SchemaNode::Literal(literal) = &nodes[entry.index()] {
                found.push((key, literal));
            }
        }
    }
    // by key and then by value, so the keys every option has, and whether
    // their values differ, are read off one walk: a search of each option for
    // each key of the first is the square of their entries
    let order = json::sort_positions(found.len(), &mut |a, b| {
        count_comparison();
        found[a]
            .0
            .cmp(found[b].0)
            .then_with(|| compare_literal(found[a].1, found[b].1.as_value()))
    });
    // an object has a key once, so a key every option has is a run as long as
    // the options are many, and it tells them apart where no two values of the
    // run, which are in order, are one
    let mut start = 0;
    for at in 1..=order.len() {
        if at < order.len() && found[order[at]].0 == found[order[start]].0 {
            continue;
        }
        if at - start == options.len()
            && (start + 1..at)
                .all(|next| !literals_equal(found[order[next - 1]].1, found[order[next]].1))
        {
            return true;
        }
        start = at;
    }
    false
}

/// The entries of the object schema `id` is, looked through the wrappers and
/// `lazy`, which an object passes through to it.
fn object_entries(nodes: &[SchemaNode], mut id: NodeId) -> Option<&SchemaEntries> {
    loop {
        match &nodes[id.index()] {
            SchemaNode::Optional(inner) | SchemaNode::Nullable(inner) | SchemaNode::Lazy(inner) => {
                id = *inner;
            }
            SchemaNode::WithDefault(default) => id = default.schema,
            SchemaNode::Object(entries)
            | SchemaNode::LooseObject(entries)
            | SchemaNode::StripObject(entries) => return Some(entries),
            _ => return None,
        }
    }
}

/// Whether each reached node reaches a cycle, which only a `lazy` can close,
/// counting one it is on.
///
/// By Tarjan's algorithm without recursion, which finishes a strongly
/// connected component after every component it reaches. A component with
/// more than one node is a cycle, as a node never refers to itself, and one
/// of one node reaches a cycle when a child does.
fn reaches_cycle(nodes: &[SchemaNode], order: &[NodeId]) -> Vec<bool> {
    const UNSEEN: usize = usize::MAX;
    let mut index = vec![UNSEEN; nodes.len()];
    let mut low = vec![0; nodes.len()];
    let mut on_stack = vec![false; nodes.len()];
    let mut stack: Vec<NodeId> = Vec::new();
    let mut reaches = vec![false; nodes.len()];
    let mut count = 0;
    // each frame is a node, its children, and the next of them to visit
    let mut frames: Vec<(NodeId, Vec<NodeId>, usize)> = Vec::new();
    for &start in order {
        if index[start.index()] != UNSEEN {
            continue;
        }
        let mut pending = Some(start);
        loop {
            if let Some(id) = pending.take() {
                index[id.index()] = count;
                low[id.index()] = count;
                count += 1;
                stack.push(id);
                on_stack[id.index()] = true;
                let mut children = Vec::new();
                for_each_child(&nodes[id.index()], |_, child| children.push(child));
                frames.push((id, children, 0));
            }
            let Some((id, children, next)) = frames.last_mut() else {
                break;
            };
            let id = *id;
            if let Some(&child) = children.get(*next) {
                *next += 1;
                if index[child.index()] == UNSEEN {
                    pending = Some(child);
                } else if on_stack[child.index()] {
                    low[id.index()] = low[id.index()].min(index[child.index()]);
                }
                continue;
            }
            let Some((_, children, _)) = frames.pop() else {
                break;
            };
            if let Some((parent, _, _)) = frames.last() {
                low[parent.index()] = low[parent.index()].min(low[id.index()]);
            }
            if low[id.index()] == index[id.index()] {
                let mut members = Vec::new();
                while let Some(member) = stack.pop() {
                    on_stack[member.index()] = false;
                    members.push(member);
                    if member == id {
                        break;
                    }
                }
                // every component a member reaches is finished, so its
                // children outside this one are settled
                let reached =
                    members.len() > 1 || children.iter().any(|child| reaches[child.index()]);
                if reached {
                    for member in members {
                        reaches[member.index()] = true;
                    }
                }
            }
        }
    }
    reaches
}

/// What a step of a pipe has fixed the value to be.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ValueType {
    String,
    Number,
    Array,
}

/// How a node is reached from the one before it on its path.
#[derive(Debug, Clone, Copy)]
enum Step {
    /// The `def` itself: the schema of an `array`, `record`, or `lazy`.
    Def,
    /// `def.schema`, of a wrapper.
    Schema,
    /// `def[key]`, the entry at this position of an object schema.
    Entry(usize),
    /// `def[index]`, of a `union`, a `pipe`, or the values of a `literals`.
    Index(usize),
    /// `def.options[index]`, of a `tagged_union`.
    Option(usize),
    /// `def.key`, of a `tagged_union`.
    Key,
}

/// Where a reachable node was first reached from.
#[derive(Debug, Clone, Copy)]
enum Origin {
    Unreached,
    /// A root, by its position in `Checker::roots`.
    Root(usize),
    Child(NodeId, Step),
}

/// The checks `SchemaBuilder::build` makes, over the nodes reachable from the
/// root and from every `lazy` target.
struct Checker<'a> {
    nodes: &'a [SchemaNode],
    /// The path of each root and its node: the schema, then each lazy target
    /// under the name it has in the interchange form.
    roots: Vec<(String, NodeId)>,
    origins: Vec<Origin>,
    /// The reachable nodes, in the order they were reached.
    order: Vec<NodeId>,
}

type Refusal = (SchemaBuildErrorKind, NodeId, Option<Step>);

impl<'a> Checker<'a> {
    /// Finds the reachable nodes, refusing an id that is not the builder's.
    fn new(
        nodes: &'a [SchemaNode],
        lazies: &[(NodeId, Box<str>)],
        root: NodeId,
    ) -> Result<Self, SchemaBuildError> {
        let mut roots = vec![("/schema".to_owned(), root)];
        let mut named: HashSet<&str> = HashSet::new();
        for (lazy, name) in lazies {
            if let Some(SchemaNode::Lazy(target)) = nodes.get(lazy.index())
                && *target != NodeId::UNDEFINED
                && named.insert(&**name)
            {
                roots.push((format!("/defs/{}", pointer_token(name)), *target));
            }
        }
        let mut checker = Self {
            nodes,
            roots,
            origins: vec![Origin::Unreached; nodes.len()],
            order: Vec::new(),
        };
        checker.reach()?;
        Ok(checker)
    }

    fn reach(&mut self) -> Result<(), SchemaBuildError> {
        let nodes = self.nodes;
        for root in 0..self.roots.len() {
            let id = self.roots[root].1;
            if id.index() >= nodes.len() {
                let path = self.roots[root].0.clone();
                return Err(SchemaBuildError::new(
                    SchemaBuildErrorKind::InvalidNode,
                    path,
                ));
            }
            if !matches!(self.origins[id.index()], Origin::Unreached) {
                continue;
            }
            self.origins[id.index()] = Origin::Root(root);
            let mut next = self.order.len();
            self.order.push(id);
            while let Some(&parent) = self.order.get(next) {
                next += 1;
                let node = &nodes[parent.index()];
                // a lazy's target is a root of its own
                if matches!(node, SchemaNode::Lazy(_)) {
                    continue;
                }
                let mut refused = None;
                for_each_child(node, |step, child| {
                    // a node refers only to nodes made before it, so that
                    // only a lazy can close a cycle
                    if child.index() >= parent.index() {
                        refused.get_or_insert(step);
                    } else if matches!(self.origins[child.index()], Origin::Unreached) {
                        self.origins[child.index()] = Origin::Child(parent, step);
                        self.order.push(child);
                    }
                });
                if let Some(step) = refused {
                    return Err(self.error(SchemaBuildErrorKind::InvalidNode, parent, Some(step)));
                }
            }
        }
        Ok(())
    }

    /// Checks every reachable node and returns them.
    fn check(self) -> Result<Vec<NodeId>, SchemaBuildError> {
        for (_, root) in &self.roots {
            let kind = self.nodes[root.index()].kind();
            if kind.needs_pipe() {
                return Err(self.error(
                    SchemaBuildErrorKind::ActionOutsidePipe { kind },
                    *root,
                    None,
                ));
            }
        }
        for &id in &self.order {
            self.check_node(id)
                .map_err(|(kind, node, step)| self.error(kind, node, step))?;
        }
        self.check_nesting()
            .map_err(|(kind, node, step)| self.error(kind, node, step))?;
        Ok(self.order)
    }

    const fn kind(&self, id: NodeId) -> SchemaKind {
        self.nodes[id.index()].kind()
    }

    /// The checks of one node and of how it uses its children.
    fn check_node(&self, id: NodeId) -> Result<(), Refusal> {
        let node = &self.nodes[id.index()];
        let outside_pipe = |step: Step, child: NodeId| {
            let kind = self.kind(child);
            if kind.needs_pipe() {
                Err((
                    SchemaBuildErrorKind::ActionOutsidePipe { kind },
                    id,
                    Some(step),
                ))
            } else {
                Ok(())
            }
        };
        match node {
            SchemaNode::Literal(literal) => {
                if !literal.is_finite() {
                    return Err((SchemaBuildErrorKind::NonFiniteNumber, id, Some(Step::Def)));
                }
            }
            SchemaNode::Literals(literals) => {
                if let Some(index) = literals.iter().position(|literal| !literal.is_finite()) {
                    return Err((
                        SchemaBuildErrorKind::NonFiniteNumber,
                        id,
                        Some(Step::Index(index)),
                    ));
                }
            }
            SchemaNode::MinLength(bound)
            | SchemaNode::MaxLength(bound)
            | SchemaNode::MinValue(bound)
            | SchemaNode::MaxValue(bound) => {
                if !bound.is_finite() {
                    return Err((SchemaBuildErrorKind::NonFiniteNumber, id, Some(Step::Def)));
                }
            }
            SchemaNode::Optional(schema) | SchemaNode::Nullable(schema) => {
                outside_pipe(Step::Schema, *schema)?;
            }
            SchemaNode::WithDefault(default) => outside_pipe(Step::Schema, default.schema)?,
            SchemaNode::Lazy(target) => {
                if *target == NodeId::UNDEFINED {
                    return Err((SchemaBuildErrorKind::UndefinedLazy, id, None));
                }
                // the target is a root, and checked as one
            }
            SchemaNode::Record(schema) | SchemaNode::Array(schema) => {
                outside_pipe(Step::Def, *schema)?;
            }
            SchemaNode::Object(entries)
            | SchemaNode::LooseObject(entries)
            | SchemaNode::StripObject(entries) => {
                for (position, (key, schema)) in entries.iter().enumerate() {
                    if js::OBJECT_PROTOTYPE_KEYS.contains(&key) {
                        return Err((
                            SchemaBuildErrorKind::PrototypeKey { key: key.into() },
                            id,
                            Some(Step::Entry(position)),
                        ));
                    }
                    outside_pipe(Step::Entry(position), schema)?;
                }
                let keys: Vec<&str> = entries.iter().map(|(key, _)| key).collect();
                let order = json::sort_positions(keys.len(), &mut |a, b| keys[a].cmp(keys[b]));
                if let Some(pair) = order.windows(2).find(|pair| keys[pair[0]] == keys[pair[1]]) {
                    return Err((
                        SchemaBuildErrorKind::DuplicateKey {
                            key: keys[pair[0]].into(),
                        },
                        id,
                        None,
                    ));
                }
            }
            SchemaNode::Union(options) => {
                for (index, &option) in options.iter().enumerate() {
                    outside_pipe(Step::Index(index), option)?;
                }
            }
            SchemaNode::TaggedUnion(tagged_union) => {
                // with options the key is an entry of each, and refused there
                if tagged_union.options.is_empty()
                    && js::OBJECT_PROTOTYPE_KEYS.contains(&&*tagged_union.key)
                {
                    let key = tagged_union.key.clone();
                    return Err((
                        SchemaBuildErrorKind::PrototypeKey { key },
                        id,
                        Some(Step::Key),
                    ));
                }
                for (index, &option) in tagged_union.options.iter().enumerate() {
                    let step = Some(Step::Option(index));
                    let Some(entries) = self.nodes[option.index()].entries() else {
                        let kind = self.kind(option);
                        return Err((SchemaBuildErrorKind::TaggedUnionOption { kind }, id, step));
                    };
                    let literal = entries
                        .get(&tagged_union.key)
                        .is_some_and(|entry| self.kind(entry) == SchemaKind::Literal);
                    if !literal {
                        let key = tagged_union.key.clone();
                        return Err((
                            SchemaBuildErrorKind::TaggedUnionDiscriminator { key },
                            id,
                            step,
                        ));
                    }
                }
            }
            SchemaNode::Pipe(steps) => self.check_pipe(id, steps)?,
            SchemaNode::String
            | SchemaNode::Number
            | SchemaNode::Boolean
            | SchemaNode::Bigint
            | SchemaNode::Unknown
            | SchemaNode::Integer
            | SchemaNode::SafeInteger
            | SchemaNode::Uuid
            | SchemaNode::IsoDatetime
            | SchemaNode::ToLowerCase => {}
        }
        Ok(())
    }

    fn check_pipe(&self, id: NodeId, steps: &[NodeId]) -> Result<(), Refusal> {
        let Some((&head, actions)) = steps.split_first() else {
            return Err((SchemaBuildErrorKind::EmptyPipe, id, None));
        };
        let Some(value_type) = self.value_type(head) else {
            let kind = self.kind(head);
            return Err((
                SchemaBuildErrorKind::PipeHead { kind },
                id,
                Some(Step::Index(0)),
            ));
        };
        for (index, &action) in actions.iter().enumerate() {
            let kind = self.kind(action);
            let step = Some(Step::Index(index + 1));
            if !kind.is_action() {
                return Err((SchemaBuildErrorKind::PipeStep { kind }, id, step));
            }
            // every action named, so a new one is given its type here
            let fits = match kind {
                SchemaKind::MinLength | SchemaKind::MaxLength => value_type != ValueType::Number,
                SchemaKind::MinValue
                | SchemaKind::MaxValue
                | SchemaKind::Integer
                | SchemaKind::SafeInteger => value_type == ValueType::Number,
                SchemaKind::Uuid | SchemaKind::IsoDatetime | SchemaKind::ToLowerCase => {
                    value_type == ValueType::String
                }
                SchemaKind::String
                | SchemaKind::Number
                | SchemaKind::Boolean
                | SchemaKind::Bigint
                | SchemaKind::Unknown
                | SchemaKind::Literal
                | SchemaKind::Literals
                | SchemaKind::Optional
                | SchemaKind::Nullable
                | SchemaKind::WithDefault
                | SchemaKind::Lazy
                | SchemaKind::Object
                | SchemaKind::LooseObject
                | SchemaKind::StripObject
                | SchemaKind::Record
                | SchemaKind::Array
                | SchemaKind::Union
                | SchemaKind::TaggedUnion
                | SchemaKind::Pipe => false,
            };
            if !fits {
                return Err((SchemaBuildErrorKind::ActionMismatch { kind }, id, step));
            }
        }
        Ok(())
    }

    /// The type a node fixes its value to be, when it fixes one.
    fn value_type(&self, mut id: NodeId) -> Option<ValueType> {
        // a pipe's first step was made before the pipe, so this ends
        loop {
            match &self.nodes[id.index()] {
                SchemaNode::String => return Some(ValueType::String),
                SchemaNode::Number | SchemaNode::Integer | SchemaNode::SafeInteger => {
                    return Some(ValueType::Number);
                }
                SchemaNode::Array(_) => return Some(ValueType::Array),
                SchemaNode::Pipe(steps) => id = *steps.first()?,
                _ => return None,
            }
        }
    }

    /// Refuses a schema that comes back to itself without reading into the
    /// value, and one that nests further than `MAX_NESTING`.
    fn check_nesting(&self) -> Result<(), Refusal> {
        const NEW: u8 = 0;
        const OPEN: u8 = 1;
        const DONE: u8 = 2;
        let mut state = vec![NEW; self.nodes.len()];
        let mut depth = vec![0usize; self.nodes.len()];
        let mut stack: Vec<(NodeId, usize)> = Vec::new();
        for &start in &self.order {
            if state[start.index()] != NEW {
                continue;
            }
            state[start.index()] = OPEN;
            stack.push((start, 0));
            while let Some((id, next)) = stack.last_mut() {
                let id = *id;
                let nesting = self.nodes[id.index()].nesting();
                if let Some(&child) = nesting.get(*next) {
                    *next += 1;
                    match state[child.index()] {
                        NEW => {
                            state[child.index()] = OPEN;
                            stack.push((child, 0));
                        }
                        OPEN => {
                            return Err((SchemaBuildErrorKind::UnguardedRecursion, child, None));
                        }
                        _ => {}
                    }
                } else {
                    let below = nesting.iter().map(|child| depth[child.index()]).max();
                    depth[id.index()] = below.map_or(0, |below| below + 1);
                    if depth[id.index()] > MAX_NESTING {
                        let limit = MAX_NESTING;
                        return Err((SchemaBuildErrorKind::TooNested { limit }, id, None));
                    }
                    state[id.index()] = DONE;
                    stack.pop();
                }
            }
        }
        Ok(())
    }

    /// An error at `node`, or at the child of `node` that `step` leads to.
    fn error(
        &self,
        kind: SchemaBuildErrorKind,
        node: NodeId,
        step: Option<Step>,
    ) -> SchemaBuildError {
        let mut steps: Vec<(NodeId, Step)> = step.map(|step| (node, step)).into_iter().collect();
        let mut current = node;
        let root = loop {
            match self.origins[current.index()] {
                Origin::Child(parent, step) => {
                    steps.push((parent, step));
                    current = parent;
                }
                Origin::Root(root) => break Some(root),
                Origin::Unreached => break None,
            }
        };
        let mut path = root.map_or_else(String::new, |root| self.roots[root].0.clone());
        for &(parent, step) in steps.iter().rev() {
            match step {
                Step::Def => path.push_str("/def"),
                Step::Schema => path.push_str("/def/schema"),
                Step::Entry(position) => {
                    let key = self.nodes[parent.index()]
                        .entries()
                        .and_then(|entries| entries.keys.get(position));
                    path.push_str("/def/");
                    path.push_str(&pointer_token(key.map_or("", |key| key)));
                }
                Step::Index(index) => {
                    path.push_str("/def/");
                    path.push_str(&index.to_string());
                }
                Step::Option(index) => {
                    path.push_str("/def/options/");
                    path.push_str(&index.to_string());
                }
                Step::Key => path.push_str("/def/key"),
            }
        }
        SchemaBuildError::new(kind, path)
    }
}

/// Calls `visit` with every node `node` refers to and the step to it.
fn for_each_child(node: &SchemaNode, mut visit: impl FnMut(Step, NodeId)) {
    match node {
        SchemaNode::Optional(schema) | SchemaNode::Nullable(schema) => visit(Step::Schema, *schema),
        SchemaNode::WithDefault(default) => visit(Step::Schema, default.schema),
        SchemaNode::Lazy(schema) | SchemaNode::Record(schema) | SchemaNode::Array(schema) => {
            visit(Step::Def, *schema);
        }
        SchemaNode::Object(entries)
        | SchemaNode::LooseObject(entries)
        | SchemaNode::StripObject(entries) => {
            for (position, &schema) in entries.schemas.iter().enumerate() {
                visit(Step::Entry(position), schema);
            }
        }
        SchemaNode::Union(schemas) | SchemaNode::Pipe(schemas) => {
            for (index, &schema) in schemas.iter().enumerate() {
                visit(Step::Index(index), schema);
            }
        }
        SchemaNode::TaggedUnion(tagged_union) => {
            for (index, &option) in tagged_union.options.iter().enumerate() {
                visit(Step::Option(index), option);
            }
        }
        SchemaNode::String
        | SchemaNode::Number
        | SchemaNode::Boolean
        | SchemaNode::Bigint
        | SchemaNode::Unknown
        | SchemaNode::Literal(_)
        | SchemaNode::Literals(_)
        | SchemaNode::MinLength(_)
        | SchemaNode::MaxLength(_)
        | SchemaNode::MinValue(_)
        | SchemaNode::MaxValue(_)
        | SchemaNode::Integer
        | SchemaNode::SafeInteger
        | SchemaNode::Uuid
        | SchemaNode::IsoDatetime
        | SchemaNode::ToLowerCase => {}
    }
}

/// A key as a reference token of a JSON Pointer.
pub fn pointer_token(key: &str) -> String {
    key.replace('~', "~0").replace('/', "~1")
}

#[cfg(test)]
mod tests;

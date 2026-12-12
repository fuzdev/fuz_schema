//! The schema model: an arena of nodes, one per schema or action.
//!
//! The kinds are those of the TypeScript library's `SchemaDefs` contract that
//! can be carried across: everything but `regex`, `check`, `transform`, and
//! `with_default_fn`, which hold JavaScript values, and `object_with_rest`,
//! `keyed_record`, and `to_integer`, which the crate doesn't carry yet.

use std::fmt;
use std::sync::OnceLock;

use crate::bits::Bits;
use crate::js;
use crate::json::{Json, LINEAR_MAX, Value, sort_positions};

/// The most wrappers, `lazy`, `union` options, and starts of a `pipe` that
/// may be around one value.
///
/// Each is a step the evaluators take without reading into the input, so this
/// bounds how deep they recurse per level of the input. It does not bound the
/// work. The verdicts some unions keep bound part of it; `docs/rust.md` says
/// which.
pub const MAX_NESTING: usize = 16;

/// A node of a schema: an index into its arena.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct NodeId(u32);

impl NodeId {
    /// The target of a `lazy` that has not been defined.
    pub(crate) const UNDEFINED: Self = Self(u32::MAX);

    /// The id of the node at `index`. An index past what an id holds becomes
    /// `UNDEFINED`, and `build` refuses a schema that large.
    pub(crate) fn new(index: usize) -> Self {
        Self(u32::try_from(index).unwrap_or(u32::MAX))
    }

    pub(crate) const fn index(self) -> usize {
        self.0 as usize
    }
}

/// The kind of a node, named as the TypeScript library names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[non_exhaustive]
pub enum SchemaKind {
    /// `string`.
    String,
    /// `number`.
    Number,
    /// `boolean`.
    Boolean,
    /// `bigint`.
    Bigint,
    /// `unknown`.
    Unknown,
    /// `literal`.
    Literal,
    /// `literals`.
    Literals,
    /// `optional`.
    Optional,
    /// `nullable`.
    Nullable,
    /// `with_default`.
    WithDefault,
    /// `lazy`.
    Lazy,
    /// `object`.
    Object,
    /// `loose_object`.
    LooseObject,
    /// `strip_object`.
    StripObject,
    /// `record`.
    Record,
    /// `array`.
    Array,
    /// `union`.
    Union,
    /// `tagged_union`.
    TaggedUnion,
    /// `pipe`.
    Pipe,
    /// `min_length`.
    MinLength,
    /// `max_length`.
    MaxLength,
    /// `min_value`.
    MinValue,
    /// `max_value`.
    MaxValue,
    /// `integer`.
    Integer,
    /// `safe_integer`.
    SafeInteger,
    /// `uuid`.
    Uuid,
    /// `iso_datetime`.
    IsoDatetime,
    /// `to_lower_case`.
    ToLowerCase,
}

impl SchemaKind {
    /// Every kind.
    pub const ALL: &'static [Self] = &[
        Self::String,
        Self::Number,
        Self::Boolean,
        Self::Bigint,
        Self::Unknown,
        Self::Literal,
        Self::Literals,
        Self::Optional,
        Self::Nullable,
        Self::WithDefault,
        Self::Lazy,
        Self::Object,
        Self::LooseObject,
        Self::StripObject,
        Self::Record,
        Self::Array,
        Self::Union,
        Self::TaggedUnion,
        Self::Pipe,
        Self::MinLength,
        Self::MaxLength,
        Self::MinValue,
        Self::MaxValue,
        Self::Integer,
        Self::SafeInteger,
        Self::Uuid,
        Self::IsoDatetime,
        Self::ToLowerCase,
    ];

    /// The kind's name, the `kind` of the TypeScript schema.
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::String => "string",
            Self::Number => "number",
            Self::Boolean => "boolean",
            Self::Bigint => "bigint",
            Self::Unknown => "unknown",
            Self::Literal => "literal",
            Self::Literals => "literals",
            Self::Optional => "optional",
            Self::Nullable => "nullable",
            Self::WithDefault => "with_default",
            Self::Lazy => "lazy",
            Self::Object => "object",
            Self::LooseObject => "loose_object",
            Self::StripObject => "strip_object",
            Self::Record => "record",
            Self::Array => "array",
            Self::Union => "union",
            Self::TaggedUnion => "tagged_union",
            Self::Pipe => "pipe",
            Self::MinLength => "min_length",
            Self::MaxLength => "max_length",
            Self::MinValue => "min_value",
            Self::MaxValue => "max_value",
            Self::Integer => "integer",
            Self::SafeInteger => "safe_integer",
            Self::Uuid => "uuid",
            Self::IsoDatetime => "iso_datetime",
            Self::ToLowerCase => "to_lower_case",
        }
    }

    /// The kind named `name`.
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.iter().copied().find(|kind| kind.as_str() == name)
    }

    /// Whether the kind is an action: a step of a `pipe` for a value whose
    /// type an earlier step has fixed, a check of it or, as `to_lower_case`
    /// is, a new value of that type for the steps after it.
    pub const fn is_action(self) -> bool {
        matches!(
            self,
            Self::MinLength
                | Self::MaxLength
                | Self::MinValue
                | Self::MaxValue
                | Self::Integer
                | Self::SafeInteger
                | Self::Uuid
                | Self::IsoDatetime
                | Self::ToLowerCase
        )
    }

    /// Whether the kind is an action that only means something in a `pipe`.
    /// The number tests answer for any value and stand alone. The format
    /// tests answer for any value too, and are held to a `pipe` as the
    /// library's `to_schema_json` holds them, for a string it has fixed.
    /// `to_lower_case` throws in the library on a value that isn't a string.
    pub(crate) const fn needs_pipe(self) -> bool {
        matches!(
            self,
            Self::MinLength
                | Self::MaxLength
                | Self::MinValue
                | Self::MaxValue
                | Self::Uuid
                | Self::IsoDatetime
                | Self::ToLowerCase
        )
    }
}

impl fmt::Display for SchemaKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// A value a `literal` or `literals` matches by JavaScript's `===`.
#[derive(Debug, Clone, PartialEq)]
#[non_exhaustive]
pub enum SchemaLiteral {
    /// `null`.
    Null,
    /// `true` or `false`.
    Boolean(bool),
    /// A number, which must be finite. `0` matches `-0`.
    Number(f64),
    /// A string.
    String(Box<str>),
}

impl SchemaLiteral {
    pub(crate) fn matches(&self, value: Value<'_>) -> bool {
        match (self, value) {
            (Self::Null, Value::Null) => true,
            (Self::Boolean(a), Value::Bool(b)) => *a == b,
            (Self::Number(a), Value::Number(b)) => js::number_equals(*a, b),
            (Self::String(a), Value::String(b)) => **a == *b,
            _ => false,
        }
    }

    /// The literal as a value of the tree.
    pub(crate) fn as_value(&self) -> Value<'_> {
        match self {
            Self::Null => Value::Null,
            Self::Boolean(value) => Value::Bool(*value),
            Self::Number(value) => Value::Number(*value),
            Self::String(value) => Value::String(value),
        }
    }

    pub(crate) const fn is_finite(&self) -> bool {
        match self {
            Self::Number(number) => number.is_finite(),
            _ => true,
        }
    }
}

impl From<bool> for SchemaLiteral {
    fn from(value: bool) -> Self {
        Self::Boolean(value)
    }
}

impl From<f64> for SchemaLiteral {
    fn from(value: f64) -> Self {
        Self::Number(value)
    }
}

impl From<i32> for SchemaLiteral {
    fn from(value: i32) -> Self {
        Self::Number(f64::from(value))
    }
}

impl From<&str> for SchemaLiteral {
    fn from(value: &str) -> Self {
        Self::String(value.into())
    }
}

impl From<String> for SchemaLiteral {
    fn from(value: String) -> Self {
        Self::String(value.into_boxed_str())
    }
}

/// A node: a schema or action and what its `def` holds.
#[derive(Debug, Clone, PartialEq)]
#[non_exhaustive]
pub enum SchemaNode {
    /// Matches a string.
    String,
    /// Matches a finite number. No JSON text holds another: one past a
    /// double is an error of the parser.
    Number,
    /// Matches a boolean.
    Boolean,
    /// Matches a bigint, which JSON never holds.
    Bigint,
    /// Matches anything, and needs the key of the entry it is reached from:
    /// as the entry itself, and under a `nullable`, a `lazy`, or a `union`.
    Unknown,
    /// Matches one value.
    Literal(SchemaLiteral),
    /// Matches any of the values.
    Literals(Box<[SchemaLiteral]>),
    /// Accepts a missing key, or matches the schema.
    Optional(NodeId),
    /// Accepts `null`, or matches the schema.
    Nullable(NodeId),
    /// Accepts a missing key, or matches the schema.
    WithDefault(Box<WithDefaultDef>),
    /// Defers to the schema, which is how a schema refers to itself.
    Lazy(NodeId),
    /// Matches an object with the entries and no other key.
    Object(Box<SchemaEntries>),
    /// Matches an object with the entries, whatever other keys it has.
    LooseObject(Box<SchemaEntries>),
    /// Matches an object with the entries, whatever other keys it has. It
    /// differs from `LooseObject` in the output, which a verdict has none of.
    StripObject(Box<SchemaEntries>),
    /// Matches an object whose values all match the schema.
    Record(NodeId),
    /// Matches an array whose items all match the schema.
    Array(NodeId),
    /// Matches when any of the options does, tried in order.
    Union(Box<[NodeId]>),
    /// Matches the option whose discriminator equals the value's.
    TaggedUnion(Box<TaggedUnionDef>),
    /// Matches when every step does, in order: a schema, then actions.
    Pipe(Box<[NodeId]>),
    /// A string or array at least this long. A string's length is in UTF-16
    /// code units.
    MinLength(f64),
    /// A string or array at most this long.
    MaxLength(f64),
    /// A number at least this.
    MinValue(f64),
    /// A number at most this.
    MaxValue(f64),
    /// A number with no fraction.
    Integer,
    /// An integer every neighbor of which is a distinct double.
    SafeInteger,
    /// A string that is a UUID of RFC 9562: 8-4-4-4-12 hex digits of either
    /// case, a version from 1 to 8 and the RFC's variant, or the nil or max
    /// UUID.
    Uuid,
    /// A string that is a date and time of RFC 3339 in UTC: a real date of a
    /// four-digit year, `T`, the time with seconds, a fraction of 1 to 9
    /// digits or none, and `Z`.
    IsoDatetime,
    /// A string, which the steps of the `pipe` after it are given lowercase,
    /// as JavaScript's `toLowerCase` makes it. It never fails.
    ToLowerCase,
}

impl SchemaNode {
    /// The node's kind.
    pub const fn kind(&self) -> SchemaKind {
        match self {
            Self::String => SchemaKind::String,
            Self::Number => SchemaKind::Number,
            Self::Boolean => SchemaKind::Boolean,
            Self::Bigint => SchemaKind::Bigint,
            Self::Unknown => SchemaKind::Unknown,
            Self::Literal(_) => SchemaKind::Literal,
            Self::Literals(_) => SchemaKind::Literals,
            Self::Optional(_) => SchemaKind::Optional,
            Self::Nullable(_) => SchemaKind::Nullable,
            Self::WithDefault(_) => SchemaKind::WithDefault,
            Self::Lazy(_) => SchemaKind::Lazy,
            Self::Object(_) => SchemaKind::Object,
            Self::LooseObject(_) => SchemaKind::LooseObject,
            Self::StripObject(_) => SchemaKind::StripObject,
            Self::Record(_) => SchemaKind::Record,
            Self::Array(_) => SchemaKind::Array,
            Self::Union(_) => SchemaKind::Union,
            Self::TaggedUnion(_) => SchemaKind::TaggedUnion,
            Self::Pipe(_) => SchemaKind::Pipe,
            Self::MinLength(_) => SchemaKind::MinLength,
            Self::MaxLength(_) => SchemaKind::MaxLength,
            Self::MinValue(_) => SchemaKind::MinValue,
            Self::MaxValue(_) => SchemaKind::MaxValue,
            Self::Integer => SchemaKind::Integer,
            Self::SafeInteger => SchemaKind::SafeInteger,
            Self::Uuid => SchemaKind::Uuid,
            Self::IsoDatetime => SchemaKind::IsoDatetime,
            Self::ToLowerCase => SchemaKind::ToLowerCase,
        }
    }

    /// The entries of an object schema.
    pub(crate) fn entries(&self) -> Option<&SchemaEntries> {
        match self {
            Self::Object(entries) | Self::LooseObject(entries) | Self::StripObject(entries) => {
                Some(entries)
            }
            _ => None,
        }
    }

    /// The nodes this one steps to without reading into the value.
    pub(crate) fn nesting(&self) -> &[NodeId] {
        match self {
            Self::Optional(schema) | Self::Nullable(schema) | Self::Lazy(schema) => {
                std::slice::from_ref(schema)
            }
            Self::WithDefault(default) => std::slice::from_ref(&default.schema),
            Self::Union(options) => options,
            Self::Pipe(steps) => steps.get(..1).unwrap_or_default(),
            _ => &[],
        }
    }
}

/// What a `with_default` holds.
#[derive(Debug, Clone, PartialEq)]
pub struct WithDefaultDef {
    pub(crate) schema: NodeId,
    pub(crate) value: Json,
}

impl WithDefaultDef {
    /// The schema a present value must match.
    pub const fn schema(&self) -> NodeId {
        self.schema
    }

    /// The value a missing key is given in the output. It is never validated.
    pub const fn value(&self) -> &Json {
        &self.value
    }
}

/// The entries of an object schema, in the order they run: the order the
/// keys were given in, with array indices first, as JavaScript orders them.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SchemaEntries {
    pub(crate) keys: Box<[Box<str>]>,
    pub(crate) schemas: Box<[NodeId]>,
    /// The positions sorted by key, empty for a small object.
    sorted: Box<[usize]>,
    /// The entries that reject a missing key, which `SchemaBuilder::build`
    /// finds once every node is finished.
    pub(crate) required: Bits,
}

impl SchemaEntries {
    pub(crate) fn new(entries: Vec<(Box<str>, NodeId)>) -> Self {
        let (keys, schemas): (Vec<_>, Vec<_>) = entries.into_iter().unzip();
        Self {
            keys: keys.into_boxed_slice(),
            schemas: schemas.into_boxed_slice(),
            sorted: Box::default(),
            required: Bits::default(),
        }
    }

    /// Puts the entries in JavaScript's order and builds the lookup index.
    pub(crate) fn finish(&mut self) {
        let keys = std::mem::take(&mut self.keys).into_vec();
        let schemas = std::mem::take(&mut self.schemas).into_vec();
        *self = Self::new(js::key_order(keys.into_iter().zip(schemas).collect()));
        if self.keys.len() > LINEAR_MAX {
            let keys = &self.keys;
            self.sorted = sort_positions(keys.len(), &mut |a, b| keys[a].cmp(&keys[b]));
        }
    }

    /// The number of entries.
    pub const fn len(&self) -> usize {
        self.keys.len()
    }

    /// Whether there are no entries.
    pub const fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }

    /// The schema of the entry at `key`.
    pub fn get(&self, key: &str) -> Option<NodeId> {
        self.position(key).map(|position| self.schemas[position])
    }

    /// The keys and their schemas, in the order they run.
    pub fn iter(&self) -> impl ExactSizeIterator<Item = (&str, NodeId)> {
        self.keys
            .iter()
            .zip(&self.schemas)
            .map(|(key, &schema)| (&**key, schema))
    }

    /// Where the entry at `key` is in the order.
    pub(crate) fn position(&self, key: &str) -> Option<usize> {
        if self.sorted.is_empty() {
            self.keys.iter().position(|k| &**k == key)
        } else {
            self.sorted
                .binary_search_by(|&position| (*self.keys[position]).cmp(key))
                .ok()
                .map(|found| self.sorted[found])
        }
    }

    /// Like `position`, trying `hint` first: input written in the schema's
    /// order is found without a search.
    pub(crate) fn position_from(&self, hint: usize, key: &str) -> Option<usize> {
        if self.keys.get(hint).is_some_and(|k| &**k == key) {
            Some(hint)
        } else {
            self.position(key)
        }
    }

    pub(crate) fn schema_at(&self, position: usize) -> NodeId {
        self.schemas[position]
    }

    /// The entries that reject a missing key.
    pub(crate) const fn required(&self) -> &Bits {
        &self.required
    }
}

/// What a `tagged_union` holds.
#[derive(Debug, Clone, PartialEq)]
pub struct TaggedUnionDef {
    pub(crate) key: Box<str>,
    pub(crate) options: Box<[NodeId]>,
    /// Each discriminator value and the option it selects, in the order the
    /// values first appear. A value given twice selects the later option, as
    /// the TypeScript library's `Map` does.
    pub(crate) table: Box<[(SchemaLiteral, NodeId)]>,
    /// The positions of `table` sorted by value, empty for a small table.
    pub(crate) sorted: Box<[usize]>,
}

impl TaggedUnionDef {
    /// The discriminator: the key whose value selects the option.
    pub fn key(&self) -> &str {
        &self.key
    }

    /// The options, each an object schema with a `literal` entry at the key.
    pub fn options(&self) -> &[NodeId] {
        &self.options
    }

    /// The option `value` selects, as the value at the discriminator.
    pub(crate) fn select(&self, value: Value<'_>) -> Option<NodeId> {
        if self.sorted.is_empty() {
            return self
                .table
                .iter()
                .find(|(literal, _)| literal.matches(value))
                .map(|&(_, option)| option);
        }
        // a value no literal is the type of, such as an array, selects none
        literal_rank(value)?;
        self.sorted
            .binary_search_by(|&position| compare_literal(&self.table[position].0, value))
            .ok()
            .map(|found| self.table[self.sorted[found]].1)
    }

    /// Builds the index of a table of more values than are searched in order.
    pub(crate) fn index(&mut self) {
        self.sorted = Box::default();
        if self.table.len() > LINEAR_MAX {
            let table = &self.table;
            self.sorted = sort_positions(table.len(), &mut |a, b| {
                compare_literal(&table[a].0, table[b].0.as_value())
            });
        }
    }
}

/// Where the type of a literal's value sorts among the others, or `None` for
/// a value no literal is.
const fn literal_rank(value: Value<'_>) -> Option<u8> {
    match value {
        Value::Null => Some(0),
        Value::Bool(_) => Some(1),
        Value::Number(_) => Some(2),
        Value::String(_) => Some(3),
        Value::Undefined | Value::Array(_) | Value::Object(_) => None,
    }
}

/// The order of a tagged union's index: by type, then by value, with `0` and `-0`
/// one value as `===` has them. A literal is finite, so no `NaN` is ordered.
pub fn compare_literal(literal: &SchemaLiteral, value: Value<'_>) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let ours = literal.as_value();
    match (ours, value) {
        (Value::Bool(a), Value::Bool(b)) => a.cmp(&b),
        (Value::Number(a), Value::Number(b)) => a.partial_cmp(&b).unwrap_or(Ordering::Equal),
        (Value::String(a), Value::String(b)) => a.cmp(b),
        _ => literal_rank(ours).cmp(&literal_rank(value)),
    }
}

/// An array or an object: what a `union` is asked about before one is read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Container {
    Array,
    Object,
}

/// The options of a `union` that an array, or an object, could match.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Candidates {
    /// No option, so the union matches none.
    None,
    /// This option and no other, so the union matches what it matches.
    One(NodeId),
    /// More than one, so which is not known until the value is whole.
    Many,
}

/// The `expected` text of each `union`'s issue, written at its first failure
/// and kept, as the TypeScript library's `union` keeps it.
///
/// What it holds is a function of the nodes, so it takes no part in whether
/// two schemas are equal: one that has reported a union's issue equals one
/// that hasn't.
#[derive(Debug, Clone)]
pub struct UnionTexts(Box<[OnceLock<Box<str>>]>);

impl UnionTexts {
    /// A slot for each of `len` nodes, none written.
    pub fn new(len: usize) -> Self {
        Self((0..len).map(|_| OnceLock::new()).collect())
    }

    /// The text of the `union` with `id`, written by `write` the first time.
    pub fn get_or_write(&self, id: NodeId, write: impl FnOnce() -> Box<str>) -> &str {
        self.0[id.index()].get_or_init(write)
    }
}

impl PartialEq for UnionTexts {
    fn eq(&self, _: &Self) -> bool {
        true
    }
}

/// A schema: an arena of nodes and the one validation starts at.
///
/// Made by `SchemaBuilder`, or loaded from the interchange form with
/// `Schema::from_json`. It owns everything it refers to and can be shared
/// between threads. The nodes are plain data, and a `union` keeps the text of
/// its `expected` once it has failed.
#[derive(Debug, Clone, PartialEq)]
pub struct Schema {
    pub(crate) nodes: Box<[SchemaNode]>,
    pub(crate) root: NodeId,
    /// Whether each node accepts every value that is present, so that the
    /// value need not be read.
    pub(crate) any: Box<[bool]>,
    /// For each `union`, its candidates for an array and for an object. Any
    /// other node has none.
    pub(crate) candidates: Box<[[Candidates; 2]]>,
    /// For each `union`, whether its verdicts on arrays, and on objects, are
    /// kept while a tree is walked: when two or more of the options that could
    /// take one reach a cycle, and for objects, no `literal` entry tells
    /// those options apart before they reach one. Any other node keeps none.
    pub(crate) memoized: Box<[[bool; 2]]>,
    /// For each `union`, the `expected` of its issue once it has failed.
    pub(crate) union_texts: UnionTexts,
}

impl Schema {
    /// The node validation starts at.
    pub const fn root(&self) -> NodeId {
        self.root
    }

    /// The node with `id`, when `id` is one of this schema's.
    pub fn node(&self, id: NodeId) -> Option<&SchemaNode> {
        self.nodes.get(id.index())
    }

    /// The node with `id`, which must be one this schema's nodes refer to.
    pub(crate) fn at(&self, id: NodeId) -> &SchemaNode {
        &self.nodes[id.index()]
    }

    /// Every node, in no order that means anything. All but those a builder
    /// was given and never used are reachable from the root.
    pub fn nodes(&self) -> impl ExactSizeIterator<Item = &SchemaNode> {
        self.nodes.iter()
    }

    /// Whether the node accepts every value that is present.
    pub(crate) fn accepts_any(&self, id: NodeId) -> bool {
        self.any[id.index()]
    }

    /// Whether the `union` with `id` keeps its verdicts on `container`: two or
    /// more of its options that could take one reach a cycle, and, for
    /// objects, no `literal` tells them apart first.
    pub(crate) fn memoizes_on(&self, id: NodeId, container: Container) -> bool {
        self.memoized[id.index()][container as usize]
    }

    /// The same schema with no union keeping its verdicts, to hold the ones
    /// that do to what they would give without.
    #[cfg(test)]
    pub(crate) fn without_memo(&self) -> Self {
        let mut schema = self.clone();
        schema.memoized.fill([false; 2]);
        schema
    }

    /// The options of the `union` with `id` that `container` could match.
    pub(crate) fn candidates(&self, id: NodeId, container: Container) -> Candidates {
        self.candidates[id.index()][container as usize]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::builder::SchemaBuilder;
    use crate::json::Json;

    fn built(build: impl FnOnce(&mut SchemaBuilder) -> NodeId) -> Schema {
        let mut builder = SchemaBuilder::new();
        let root = build(&mut builder);
        builder.build(root).unwrap()
    }

    #[test]
    fn kinds_have_distinct_names_that_read_back() {
        for &kind in SchemaKind::ALL {
            assert_eq!(SchemaKind::from_name(kind.as_str()), Some(kind));
            assert_eq!(kind.to_string(), kind.as_str());
        }
        let mut names: Vec<&str> = SchemaKind::ALL.iter().map(|kind| kind.as_str()).collect();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), SchemaKind::ALL.len());
        for name in ["regex", "check", "transform", "", "String"] {
            assert_eq!(SchemaKind::from_name(name), None);
        }
    }

    /// The place of each kind in `SchemaKind::ALL`. Every one is named, so a new
    /// one does not compile until it is given a place here, which the test
    /// then asks `ALL` for.
    const fn place(kind: SchemaKind) -> usize {
        match kind {
            SchemaKind::String => 0,
            SchemaKind::Number => 1,
            SchemaKind::Boolean => 2,
            SchemaKind::Bigint => 3,
            SchemaKind::Unknown => 4,
            SchemaKind::Literal => 5,
            SchemaKind::Literals => 6,
            SchemaKind::Optional => 7,
            SchemaKind::Nullable => 8,
            SchemaKind::WithDefault => 9,
            SchemaKind::Lazy => 10,
            SchemaKind::Object => 11,
            SchemaKind::LooseObject => 12,
            SchemaKind::StripObject => 13,
            SchemaKind::Record => 14,
            SchemaKind::Array => 15,
            SchemaKind::Union => 16,
            SchemaKind::TaggedUnion => 17,
            SchemaKind::Pipe => 18,
            SchemaKind::MinLength => 19,
            SchemaKind::MaxLength => 20,
            SchemaKind::MinValue => 21,
            SchemaKind::MaxValue => 22,
            SchemaKind::Integer => 23,
            SchemaKind::SafeInteger => 24,
            SchemaKind::Uuid => 25,
            SchemaKind::IsoDatetime => 26,
            SchemaKind::ToLowerCase => 27,
        }
    }

    #[test]
    fn every_kind_is_listed_at_its_place() {
        for (index, &kind) in SchemaKind::ALL.iter().enumerate() {
            assert_eq!(place(kind), index, "{kind}");
        }
        // the last place is the last of the list, so none is past its end
        assert_eq!(place(SchemaKind::ToLowerCase) + 1, SchemaKind::ALL.len());
    }

    #[test]
    fn a_schema_is_shared_between_threads() {
        const fn shared<T: Send + Sync>() {}
        shared::<Schema>();
    }

    #[test]
    fn a_union_keeps_its_text_from_its_first_failure_and_stays_equal() {
        let union_of = |b: &mut SchemaBuilder| {
            let string = b.string();
            let x = b.literal(1.5);
            let union = b.union([string, x]);
            b.array(union)
        };
        let failed = built(union_of);
        let fresh = built(union_of);
        let union = failed
            .nodes()
            .position(|node| matches!(node, SchemaNode::Union(_)));
        let union = NodeId::new(union.unwrap());
        // `build` writes no text, and a match writes none
        assert!(failed.union_texts.0[union.index()].get().is_none());
        assert!(failed.validate_json(r#"["a", 1.5]"#).unwrap().is_empty());
        assert!(failed.union_texts.0[union.index()].get().is_none());
        let issues = failed.validate_json("[true, null]").unwrap();
        assert_eq!(issues.len(), 2);
        assert!(
            issues
                .iter()
                .all(|issue| issue.expected() == "string | 1.5")
        );
        assert_eq!(
            failed.union_texts.0[union.index()]
                .get()
                .map(|text| &**text),
            Some("string | 1.5")
        );
        assert_eq!(
            failed.validate_json("[0]").unwrap()[0].expected(),
            "string | 1.5"
        );
        // a clone keeps the text, and equality reads none of it
        let copy = failed.clone();
        assert!(copy.union_texts.0[union.index()].get().is_some());
        assert_eq!(copy, fresh);
        assert_eq!(failed, fresh);
    }

    #[test]
    fn nodes_are_read_back() {
        let mut builder = SchemaBuilder::new();
        let name = builder.string();
        let age = builder.number();
        let person = builder.object([("name", name), ("age", age)]);
        let schema = builder.build(person).unwrap();
        assert_eq!(schema.root(), person);
        let Some(SchemaNode::Object(entries)) = schema.node(person) else {
            panic!("not an object");
        };
        assert_eq!(entries.len(), 2);
        assert!(!entries.is_empty());
        assert_eq!(entries.get("name"), Some(name));
        assert_eq!(entries.get("missing"), None);
        assert_eq!(
            entries.iter().collect::<Vec<_>>(),
            [("name", name), ("age", age)]
        );
        assert_eq!(
            schema.node(name).map(SchemaNode::kind),
            Some(SchemaKind::String)
        );
        assert_eq!(schema.node(NodeId::new(99)), None);
    }

    #[test]
    fn entries_run_in_javascript_order() {
        let schema = built(|b| {
            let s = b.string();
            b.object([("b", s), ("10", s), ("a", s), ("2", s), ("01", s)])
        });
        let entries = schema.at(schema.root()).entries().unwrap();
        let keys: Vec<&str> = entries.iter().map(|(key, _)| key).collect();
        assert_eq!(keys, ["2", "10", "b", "a", "01"]);
    }

    #[test]
    fn many_entries_are_found_through_the_index() {
        let mut builder = SchemaBuilder::new();
        let string = builder.string();
        let optional = builder.optional(string);
        let keys: Vec<String> = (0..100).map(|i| format!("k{i}")).collect();
        let object = builder.object(keys.iter().map(|key| {
            (
                key.as_str(),
                if key.ends_with('0') { optional } else { string },
            )
        }));
        let schema = builder.build(object).unwrap();
        let entries = schema.at(object).entries().unwrap();
        for (position, key) in keys.iter().enumerate() {
            assert_eq!(entries.position(key), Some(position));
            assert_eq!(entries.position_from(position, key), Some(position));
            assert_eq!(entries.position_from(0, key), Some(position));
            assert_eq!(entries.position_from(1000, key), Some(position));
            assert_eq!(entries.required().contains(position), !key.ends_with('0'));
        }
        assert_eq!(entries.position("k100"), None);
        assert_eq!(entries.position_from(3, "nope"), None);
    }

    #[test]
    fn required_entries_are_those_a_missing_key_fails() {
        let schema = built(|b| {
            let string = b.string();
            let unknown = b.unknown();
            let optional = b.optional(string);
            let nullable = b.nullable(string);
            let default = b.with_default(string, Json::Null);
            let nested = b.nullable(optional);
            let either = b.union([string, optional]);
            let held = b.nullable(unknown);
            let option = b.union([string, unknown]);
            let deferred = b.declare();
            b.define(deferred, unknown);
            let optional_unknown = b.optional(unknown);
            let both = b.union([unknown, nullable]);
            let unknown_or_optional = b.union([unknown, optional]);
            let held_optional = b.nullable(optional_unknown);
            b.loose_object([
                ("string", string),
                ("unknown", unknown),
                ("optional", optional),
                ("nullable", nullable),
                ("default", default),
                ("nested", nested),
                ("either", either),
                ("held", held),
                ("option", option),
                ("deferred", deferred),
                ("optional_unknown", optional_unknown),
                ("both", both),
                ("unknown_or_optional", unknown_or_optional),
                ("held_optional", held_optional),
            ])
        });
        let entries = schema.at(schema.root()).entries().unwrap();
        let required: Vec<&str> = entries
            .iter()
            .enumerate()
            .filter(|&(position, _)| entries.required().contains(position))
            .map(|(_, (key, _))| key)
            .collect();
        // an `unknown` needs its key wherever the entry reaches it, and an
        // `optional` on the way, or beside it in a `union`, lets the key be
        // missing
        assert_eq!(
            required,
            [
                "string", "unknown", "nullable", "held", "option", "deferred", "both"
            ]
        );
    }

    #[test]
    fn accepts_any_follows_wrappers_and_unions() {
        let mut b = SchemaBuilder::new();
        let unknown = b.unknown();
        let string = b.string();
        let optional_unknown = b.optional(unknown);
        let nullable_string = b.nullable(string);
        let either = b.union([string, optional_unknown]);
        let neither = b.union([string, nullable_string]);
        let lazy = b.declare();
        b.define(lazy, unknown);
        let root = b.object([
            ("a", unknown),
            ("b", optional_unknown),
            ("c", nullable_string),
            ("d", either),
            ("e", neither),
            ("f", lazy),
        ]);
        let schema = b.build(root).unwrap();
        for (id, any) in [
            (unknown, true),
            (string, false),
            (optional_unknown, true),
            (nullable_string, false),
            (either, true),
            (neither, false),
            (lazy, true),
            (root, false),
        ] {
            assert_eq!(schema.accepts_any(id), any, "{:?}", schema.at(id));
        }
    }

    #[test]
    fn a_union_knows_the_options_a_container_could_match() {
        use Candidates::{Many, One};
        const NONE: Candidates = Candidates::None;
        let mut b = SchemaBuilder::new();
        let string = b.string();
        let number = b.number();
        let null = b.literal(SchemaLiteral::Null);
        let unknown = b.unknown();
        let strings = b.array(string);
        let numbers = b.array(number);
        let object = b.object([("a", number)]);
        let loose = b.loose_object([("a", number)]);
        let strip = b.strip_object([("a", number)]);
        let record = b.record(number);
        let tag = b.literal("t");
        let tagged = b.object([("k", tag)]);
        let tagged_union = b.tagged_union("k", [tagged]);
        // what is looked through
        let optional = b.optional(strings);
        let nullable = b.nullable(object);
        let default = b.with_default(record, Json::Null);
        let min = b.min_length(1.0);
        let piped = b.pipe([numbers, min]);
        let piped_twice = b.pipe([piped, min]);
        let long = b.pipe([string, min]);
        let lazy = b.declare();
        let lazier = b.declare();
        b.define(lazy, lazier);
        b.define(lazier, strings);
        let scalars = b.union([string, number, null, long]);
        let inner = b.union([null, numbers]);
        // a union that comes back to itself through its containers
        let json = b.declare();
        let items = b.array(json);
        let fields = b.record(json);
        let any = b.union([null, string, items, fields]);
        b.define(json, any);
        let cases: Vec<(Vec<NodeId>, Candidates, Candidates)> = vec![
            (vec![], NONE, NONE),
            (vec![string, number, null, long], NONE, NONE),
            (vec![string, strings], One(strings), NONE),
            (vec![null, object], NONE, One(object)),
            (vec![strings, object], One(strings), One(object)),
            (vec![strings, numbers], Many, NONE),
            (vec![strings, strings], Many, NONE),
            (vec![object, record], NONE, Many),
            (vec![loose, strip], NONE, Many),
            (vec![object, tagged_union], NONE, Many),
            (vec![string, tagged_union], NONE, One(tagged_union)),
            (vec![string, loose], NONE, One(loose)),
            (vec![strip, numbers], One(numbers), One(strip)),
            (vec![string, optional], One(optional), NONE),
            (vec![nullable, number], NONE, One(nullable)),
            (vec![default, strings], One(strings), One(default)),
            (vec![piped_twice, null], One(piped_twice), NONE),
            (vec![long, piped], One(piped), NONE),
            (vec![lazy, object], One(lazy), One(object)),
            (vec![lazy, numbers], Many, NONE),
            (vec![string, inner], One(inner), NONE),
            (vec![inner, strings], Many, NONE),
            (vec![scalars, object], NONE, One(object)),
            (vec![scalars, inner, nullable], One(inner), One(nullable)),
            (vec![unknown, strings], Many, One(unknown)),
            (vec![unknown, object, strings], Many, Many),
            (vec![json, number], One(json), One(json)),
        ];
        let unions: Vec<NodeId> = cases
            .iter()
            .map(|(options, ..)| b.union(options.iter().copied()))
            .collect();
        let root = b.union(unions.iter().copied());
        let schema = b.build(root).unwrap();
        for (&union, (options, array, object)) in unions.iter().zip(&cases) {
            let found = [Container::Array, Container::Object].map(|c| schema.candidates(union, c));
            assert_eq!(found, [*array, *object], "{options:?}");
        }
        assert_eq!(
            [Container::Array, Container::Object].map(|c| schema.candidates(any, c)),
            [One(items), One(fields)]
        );
        // only a union has any
        for id in [
            string,
            strings,
            object,
            optional,
            lazy,
            piped,
            tagged_union,
            unknown,
        ] {
            for container in [Container::Array, Container::Object] {
                assert_eq!(
                    schema.candidates(id, container),
                    NONE,
                    "{:?}",
                    schema.at(id)
                );
            }
        }
    }

    #[test]
    fn a_tagged_union_selects_by_its_table() {
        let mut b = SchemaBuilder::new();
        let a = b.literal("a");
        let one = b.literal(1);
        let zero = b.literal(0.0);
        let negative_zero = b.literal(-0.0);
        let null = b.literal(SchemaLiteral::Null);
        let yes = b.literal(true);
        let first = b.object([("k", a)]);
        let second = b.loose_object([("k", one)]);
        let third = b.strip_object([("k", a)]);
        let fourth = b.object([("k", zero)]);
        let fifth = b.object([("k", negative_zero)]);
        let sixth = b.object([("k", null)]);
        let seventh = b.object([("k", yes)]);
        let tagged_union =
            b.tagged_union("k", [first, second, third, fourth, fifth, sixth, seventh]);
        let schema = b.build(tagged_union).unwrap();
        let SchemaNode::TaggedUnion(def) = schema.at(tagged_union) else {
            panic!("not a tagged_union");
        };
        assert_eq!(def.key(), "k");
        assert_eq!(def.options().len(), 7);
        // a value given twice selects the later option, at the first position
        assert_eq!(
            def.table
                .iter()
                .map(|(_, option)| *option)
                .collect::<Vec<_>>(),
            [third, second, fifth, sixth, seventh]
        );
        assert_eq!(def.select(Value::String("a")), Some(third));
        assert_eq!(def.select(Value::Number(1.0)), Some(second));
        assert_eq!(def.select(Value::Number(0.0)), Some(fifth));
        assert_eq!(def.select(Value::Number(-0.0)), Some(fifth));
        assert_eq!(def.select(Value::Null), Some(sixth));
        assert_eq!(def.select(Value::Bool(true)), Some(seventh));
        assert_eq!(def.select(Value::Bool(false)), None);
        assert_eq!(def.select(Value::String("1")), None);
        assert_eq!(def.select(Value::Undefined), None);
        assert_eq!(def.select(Value::Array(&[])), None);
    }

    /// A tagged union of more values than are searched in order selects through
    /// its index what a search in order selects, of every type, with `0` and
    /// `-0` one value and a value given twice the later option's.
    #[test]
    fn a_tagged_union_of_many_values_selects_through_its_index() {
        let literals: Vec<SchemaLiteral> = vec![
            "b".into(),
            "a".into(),
            "".into(),
            "é".into(),
            "a".into(),
            1.into(),
            (-0.0).into(),
            0.into(),
            1.5.into(),
            (-1e21).into(),
            true.into(),
            false.into(),
            SchemaLiteral::Null,
            "1".into(),
            "null".into(),
            "true".into(),
        ];
        let mut b = SchemaBuilder::new();
        let options: Vec<NodeId> = literals
            .iter()
            .map(|literal| {
                let tag = b.literal(literal.clone());
                b.object([("k", tag)])
            })
            .collect();
        let tagged_union = b.tagged_union("k", options.iter().copied());
        let schema = b.build(tagged_union).unwrap();
        let SchemaNode::TaggedUnion(def) = schema.at(tagged_union) else {
            panic!("not a tagged_union");
        };
        assert!(def.table.len() > LINEAR_MAX);
        assert_eq!(def.sorted.len(), def.table.len());
        let in_order = |value: Value<'_>| {
            def.table
                .iter()
                .find(|(literal, _)| literal.matches(value))
                .map(|&(_, option)| option)
        };
        let values = [
            Value::String("a"),
            Value::String("b"),
            Value::String(""),
            Value::String("é"),
            Value::String("1"),
            Value::String("null"),
            Value::String("c"),
            Value::Number(1.0),
            Value::Number(0.0),
            Value::Number(-0.0),
            Value::Number(1.5),
            Value::Number(-1e21),
            Value::Number(2.0),
            Value::Bool(true),
            Value::Bool(false),
            Value::Null,
            Value::Undefined,
            Value::Array(&[]),
        ];
        for value in values {
            assert_eq!(def.select(value), in_order(value), "{value:?}");
        }
        assert_eq!(def.select(Value::String("a")), Some(options[4]));
        assert_eq!(def.select(Value::Number(-0.0)), Some(options[7]));
        assert_eq!(def.select(Value::String("c")), None);
        assert_eq!(def.select(Value::Undefined), None);
    }
}

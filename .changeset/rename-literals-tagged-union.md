---
'@fuzdev/fuz_schema': minor
---

**breaking** feat: `one_of` is `literals`, `variant` is `tagged_union`, and the metadata readers are renamed

- rename `one_of` to `literals` and `OneOfSchema` to `LiteralsSchema`, with schema and issue kind `'literals'`
- rename `variant` to `tagged_union` and `VariantSchema` to `TaggedUnionSchema`, with schema and issue kind `'tagged_union'`
- in `introspect.ts`, rename `get_schema_meta` to `resolve_schema_meta`, `find_schema_meta` to `collect_schema_meta`, and `FindSchemaMetaOptions` to `CollectSchemaMetaOptions`
- the object helper types are named for their exports: `SchemaObjectOutput` and `SchemaObjectInput` are `SchemaEntriesOutput` and `SchemaEntriesInput`, and `SchemaStrictObjectOutput` and `SchemaStrictObjectInput` take the freed names; a consumer of the old `SchemaObjectOutput` or `SchemaObjectInput` still compiles, and gets `Record<string, never>` for no entries

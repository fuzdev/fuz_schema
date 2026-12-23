---
'@fuzdev/fuz_schema': patch
---

fix: `to_json_schema` and `to_schema_json` no longer misstate or let through some schemas

- on the output side, `pipe(meta(pipe(string, to_lower_case), {description}), to_integer())` no longer has the string's metadata on the `integer`
- with `unrepresentable: 'any'`, an entry is no longer always `required` where a kind defined outside the library is handed the missing key, alone or in a `pipe`, as it can take it
- `to_schema_json` throws on a default array with a key that is not an item, which it dropped
- both refuse a default that holds an array with a `toJSON` method, or a plain object with a non-enumerable one, and `to_json_schema` such metadata, where they wrote what it returns in place of the value
- `to_json_schema` throws on metadata that isn't JSON, or whose key is a keyword, on a step of a `pipe` that it doesn't write, as it does on the others

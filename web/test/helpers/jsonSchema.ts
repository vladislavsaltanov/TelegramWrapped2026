/**
 * Test-only JSON Schema Draft 2020-12 validator for the subset of keywords used
 * by `contracts/schemas/*.json`. Exists so we never add a schema-validator npm
 * dependency just for tests (AGENTS.md dependency rule).
 */

export type JsonSchema = Record<string, unknown>;
export type SchemaRegistry = Record<string, JsonSchema>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function matchesType(type: unknown, value: unknown): boolean {
  if (typeof type !== "string") return true;
  switch (type) {
    case "object":
      return isPlainObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    default:
      return true;
  }
}

function resolveRef(
  ref: string,
  root: JsonSchema,
  registry: SchemaRegistry,
): { schema: JsonSchema; root: JsonSchema } | null {
  const hashIndex = ref.indexOf("#");
  const filePart = hashIndex >= 0 ? ref.slice(0, hashIndex) : "";
  const pointerPart = hashIndex >= 0 ? ref.slice(hashIndex + 1) : ref;
  const targetRoot = filePart === "" ? root : registry[filePart];
  if (!targetRoot) return null;
  if (!pointerPart || pointerPart === "/")
    return { schema: targetRoot, root: targetRoot };
  if (!pointerPart.startsWith("/")) return null;
  let current: unknown = targetRoot;
  for (const rawToken of pointerPart.slice(1).split("/")) {
    const token = rawToken.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!isPlainObject(current) && !Array.isArray(current)) return null;
    current = (current as Record<string, unknown>)[token];
  }
  return isPlainObject(current) ? { schema: current, root: targetRoot } : null;
}

export function validateAgainstSchema(
  value: unknown,
  schema: JsonSchema,
  rootSchema: JsonSchema = schema,
  registry: SchemaRegistry = {},
  path = "$",
): string[] {
  const errors: string[] = [];
  const add = (msg: string) => errors.push(`${path}: ${msg}`);

  if (typeof schema.$ref === "string") {
    const resolved = resolveRef(schema.$ref, rootSchema, registry);
    if (!resolved) {
      add(`unresolved $ref ${schema.$ref}`);
      return errors;
    }
    return validateAgainstSchema(
      value,
      resolved.schema,
      resolved.root,
      registry,
      path,
    );
  }

  if (schema.const !== undefined && value !== schema.const) {
    add(`expected const ${JSON.stringify(schema.const)}`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    add(`value ${JSON.stringify(value)} not in enum`);
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(t, value))) {
      add(`type mismatch, expected ${types.join("|")}, got ${typeof value}`);
      return errors;
    }
  }

  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) {
      if (isPlainObject(sub)) {
        errors.push(
          ...validateAgainstSchema(value, sub, rootSchema, registry, path),
        );
      }
    }
  }

  if (Array.isArray(schema.oneOf)) {
    const matches = schema.oneOf.filter(
      (sub) =>
        isPlainObject(sub) &&
        validateAgainstSchema(value, sub, rootSchema, registry, path).length ===
          0,
    ).length;
    if (matches !== 1) add(`expected exactly 1 oneOf match, got ${matches}`);
  }

  if (isPlainObject(schema.not)) {
    if (
      validateAgainstSchema(value, schema.not, rootSchema, registry, path)
        .length === 0
    ) {
      add("matched forbidden `not` schema");
    }
  }

  if (isPlainObject(schema.if)) {
    const condOk =
      validateAgainstSchema(value, schema.if, rootSchema, registry, path)
        .length === 0;
    if (condOk && isPlainObject(schema.then)) {
      errors.push(
        ...validateAgainstSchema(
          value,
          schema.then,
          rootSchema,
          registry,
          path,
        ),
      );
    }
    if (!condOk && isPlainObject(schema.else)) {
      errors.push(
        ...validateAgainstSchema(
          value,
          schema.else,
          rootSchema,
          registry,
          path,
        ),
      );
    }
  }

  if (typeof value === "string") {
    if (
      typeof schema.minLength === "number" &&
      value.length < schema.minLength
    ) {
      add(`string shorter than minLength ${schema.minLength}`);
    }
    if (
      typeof schema.maxLength === "number" &&
      value.length > schema.maxLength
    ) {
      add(`string longer than maxLength ${schema.maxLength}`);
    }
    if (typeof schema.pattern === "string") {
      if (!new RegExp(schema.pattern, "u").test(value)) {
        add(
          `string ${JSON.stringify(value.slice(0, 40))} fails pattern ${schema.pattern}`,
        );
      }
    }
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      add(`number ${value} < minimum ${schema.minimum}`);
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      add(`number ${value} > maximum ${schema.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      add(`array length ${value.length} < minItems ${schema.minItems}`);
    }
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      add(`array length ${value.length} > maxItems ${schema.maxItems}`);
    }
    if (schema.uniqueItems === true) {
      const seen = new Set(value.map((v) => JSON.stringify(v)));
      if (seen.size !== value.length) add("array items are not unique");
    }
    if (isPlainObject(schema.items)) {
      value.forEach((item, index) => {
        errors.push(
          ...validateAgainstSchema(
            item,
            schema.items as JsonSchema,
            rootSchema,
            registry,
            `${path}[${index}]`,
          ),
        );
      });
    }
  }

  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (typeof req === "string" && !(req in value)) {
          add(`missing required property "${req}"`);
        }
      }
    }
    if (
      typeof schema.maxProperties === "number" &&
      keys.length > schema.maxProperties
    ) {
      add(`too many properties (${keys.length} > ${schema.maxProperties})`);
    }
    const props = isPlainObject(schema.properties) ? schema.properties : {};
    for (const [key, propSchema] of Object.entries(props)) {
      if (key in value && isPlainObject(propSchema)) {
        errors.push(
          ...validateAgainstSchema(
            value[key],
            propSchema,
            rootSchema,
            registry,
            `${path}.${key}`,
          ),
        );
      }
    }
    if (isPlainObject(schema.propertyNames)) {
      for (const key of keys) {
        errors.push(
          ...validateAgainstSchema(
            key,
            schema.propertyNames,
            rootSchema,
            registry,
            `${path}<key:${key}>`,
          ),
        );
      }
    }
    if (schema.additionalProperties === false) {
      const allowed = new Set(Object.keys(props));
      for (const key of keys) {
        if (!allowed.has(key)) add(`unexpected additional property "${key}"`);
      }
    }
  }

  return errors;
}

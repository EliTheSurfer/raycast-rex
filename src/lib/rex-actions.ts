export interface ArgumentSchema {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
}

export interface RexAction {
  name: string;
  kind?: string;
  title?: string;
  description?: string;
  category?: string;
  keywords?: string;
  source?: string;
  args?: { properties?: Record<string, ArgumentSchema>; required?: string[] };
}

export function listedActions(actions: RexAction[]): RexAction[] {
  return actions.filter((action) => Boolean(action.title?.trim()));
}

export function actionSourceTag(action: RexAction): string {
  if (action.kind === "lua") return action.source?.split(":")[0] || "init.lua";
  const parts = action.name.split(".");
  return parts.length > 1 ? parts.slice(0, -1).join(".") : action.kind || "action";
}

export function actionArguments(action: RexAction): { name: string; schema: ArgumentSchema; required: boolean }[] {
  const properties = action.args?.properties ?? {};
  const required = new Set(action.args?.required ?? []);
  return Object.entries(properties).map(([name, schema]) => ({ name, schema, required: required.has(name) }));
}

function primaryType(schema: ArgumentSchema): string {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  return types.find((type) => type && type !== "null") ?? "string";
}

export function coerceArguments(
  action: RexAction,
  values: Record<string, string | boolean | undefined>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const { name, schema, required } of actionArguments(action)) {
    const raw = values[name];
    const type = primaryType(schema);
    if (type === "boolean") {
      result[name] = Boolean(raw);
      continue;
    }
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text) {
      if (required) throw new Error(`Enter a value for “${name}”.`);
      continue;
    }
    if (type === "integer" || type === "number") {
      const number = Number(text);
      if (!Number.isFinite(number) || (type === "integer" && !Number.isInteger(number))) {
        throw new Error(`“${name}” must be ${type === "integer" ? "a whole number" : "a number"}.`);
      }
      result[name] = number;
      continue;
    }
    if (type === "object" || type === "array") {
      try {
        result[name] = JSON.parse(text);
      } catch {
        throw new Error(`“${name}” must be valid JSON.`);
      }
      continue;
    }
    result[name] = text;
  }
  return result;
}

export function invokeArgs(name: string, args: Record<string, unknown>): string[] {
  return Object.keys(args).length ? ["do", name, "--args", JSON.stringify(args)] : ["do", name];
}

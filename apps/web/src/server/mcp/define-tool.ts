import { z } from 'zod';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { callRoute, type CallRouteInput } from '@/server/mcp/dispatch';
import { toToolResult } from '@/server/mcp/result';
import type { RouteRef } from '@/server/mcp/route-ref';

export type ToolCall = (ref: RouteRef, input?: CallRouteInput) => Promise<CallToolResult>;

export type ToolDef<S extends z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  input: S;
  /** Every route `run` may dispatch to; the drift guard reads this statically. */
  routes: RouteRef[];
  adminOnly?: boolean;
  destructive?: boolean;
  idempotent?: boolean;
  run(args: z.infer<S>, call: ToolCall): Promise<CallToolResult>;
};

/** A tool with its input schema erased, so tool modules can be listed together without casts. */
export type AnyTool = ToolDef<z.ZodObject>;

/**
 * Collect tools of differing input schemas into one `AnyTool[]`. The single
 * cast lives here: `run` is contravariant in its args, but every tool is only
 * ever invoked with input already parsed by its own schema.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toolList(...tools: ToolDef<any>[]): AnyTool[] {
  return tools as AnyTool[];
}

/** Erase one tool's input schema type (see `toolList`). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function asAnyTool(tool: ToolDef<any>): AnyTool {
  return tool as AnyTool;
}

export function defineTool<S extends z.ZodObject>(def: ToolDef<S>): ToolDef<S> {
  return def;
}

/** A tool is read-only when every route it can dispatch to is safe. */
export function isReadOnlyTool(t: ToolDef<z.ZodObject>): boolean {
  return t.routes.every((r) => r.safe);
}

/** The `call` handed to a tool's `run`: refuses routes the tool did not declare. */
export function makeToolCall(tool: { name: string; routes: RouteRef[] }): ToolCall {
  return async (ref, input) => {
    if (!tool.routes.includes(ref)) {
      throw new Error(`Tool ${tool.name}: route ${ref.method} ${ref.path} is not declared`);
    }
    return toToolResult(await callRoute(ref, input));
  };
}

/** Run a tool with its guarded `call`. Must run inside the agent context. */
export function invokeTool<S extends z.ZodObject>(
  tool: ToolDef<S>,
  args: z.infer<S>,
): Promise<CallToolResult> {
  return tool.run(args, makeToolCall(tool));
}

/** One tool, one route: map the tool args to the route input. */
export function simpleTool<S extends z.ZodObject>(def: {
  name: string;
  title: string;
  description: string;
  input: S;
  ref: RouteRef;
  toInput?: (args: z.infer<S>) => CallRouteInput;
  adminOnly?: boolean;
  destructive?: boolean;
  idempotent?: boolean;
}): ToolDef<S> {
  const { ref, toInput, ...rest } = def;
  return defineTool({
    ...rest,
    routes: [ref],
    run: (args, call) => call(ref, toInput ? toInput(args) : {}),
  });
}

/** One operation of a `multiTool`: its own required fields, route and request mapping. */
export type Operation = {
  schema: z.ZodObject;
  ref: RouteRef;
  /** Map the operation's parsed args to the route input. */
  build: (parsed: unknown) => CallRouteInput;
};

/** Build an `Operation`; `toInput` is typed from `schema`. */
export function op<S extends z.ZodObject>(def: {
  schema: S;
  ref: RouteRef;
  toInput?: (args: z.infer<S>) => CallRouteInput;
}): Operation {
  const { schema, ref, toInput } = def;
  return {
    schema,
    ref,
    build: (parsed) => (toInput ? toInput(parsed as z.infer<S>) : {}),
  };
}

/**
 * Flat published input for several operations: each field is optional, and a
 * field that appears in several operations with different schemas becomes a
 * union of them (identical schema instances are deduplicated). Each operation
 * still validates with its own schema at call time.
 */
function mergeOptionalShapes(schemas: z.ZodObject[]): Record<string, z.ZodType> {
  const byKey = new Map<string, z.ZodType[]>();
  for (const schema of schemas) {
    for (const [key, field] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
      const list = byKey.get(key) ?? [];
      if (!list.includes(field)) list.push(field);
      byKey.set(key, list);
    }
  }
  const shape: Record<string, z.ZodType> = {};
  for (const [key, list] of byKey) {
    const only = list.length === 1 ? list[0] : undefined;
    shape[key] =
      only !== undefined
        ? only.optional()
        : z.union(list as [z.ZodType, z.ZodType, ...z.ZodType[]]).optional();
  }
  return shape;
}

/**
 * One tool covering several related routes, selected by `selector` ('action' or
 * 'section'). The published input is a flat object (a top-level discriminated
 * union is not a ZodObject); each operation's own schema validates its required
 * fields at call time, so a call behaves like a discriminated union. A tool with
 * any unsafe route is a write tool.
 */
export function multiTool(def: {
  name: string;
  title: string;
  description: string;
  selector: 'action' | 'section' | 'area';
  /** Operation used when the selector is omitted (read tools only). */
  fallback?: string;
  ops: Record<string, Operation>;
  adminOnly?: boolean;
  destructive?: boolean;
  idempotent?: boolean;
}) {
  const keys = Object.keys(def.ops) as [string, ...string[]];
  const selectorSchema = z
    .enum(keys)
    .describe(`Which operation to run. ${def.fallback ? `Default ${def.fallback}.` : 'Required.'}`);
  for (const [opName, o] of Object.entries(def.ops)) {
    if (def.selector in o.schema.shape) {
      throw new Error(
        `multiTool ${def.name}: operation "${opName}" has a field named like the selector "${def.selector}"`,
      );
    }
  }
  const shape = mergeOptionalShapes(Object.values(def.ops).map((o) => o.schema));
  shape[def.selector] = def.fallback ? selectorSchema.optional() : selectorSchema;
  const fail = (text: string): CallToolResult => ({
    isError: true,
    content: [{ type: 'text', text }],
  });
  return defineTool({
    name: def.name,
    title: def.title,
    description: def.description,
    input: z.object(shape),
    routes: Object.values(def.ops).map((o) => o.ref),
    adminOnly: def.adminOnly,
    destructive: def.destructive,
    idempotent: def.idempotent,
    run: async (args: Record<string, unknown>, call) => {
      const key = (args[def.selector] as string | undefined) ?? def.fallback;
      if (key === undefined || !Object.hasOwn(def.ops, key)) {
        return fail(`Unknown ${def.selector}: ${String(key)}. Valid: ${keys.join(', ')}`);
      }
      const operation = def.ops[key] as Operation;
      const parsed = operation.schema.safeParse(args);
      if (!parsed.success) {
        const issues = parsed.error.issues
          .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
          .join('; ');
        return fail(`Invalid input for ${def.selector} "${key}": ${issues}`);
      }
      return call(operation.ref, operation.build(parsed.data));
    },
  });
}

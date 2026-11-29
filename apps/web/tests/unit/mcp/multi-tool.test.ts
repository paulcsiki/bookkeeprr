import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { multiTool, op } from '@/server/mcp/define-tool';
import { route } from '@/server/mcp/route-ref';
import { runAsAgent, type AgentContext } from '@/server/mcp/agent-context';

const getRef = route('GET', '/api/a/{id}', () => new Response('{}'), { safe: true });
const postRef = route('POST', '/api/b', () => new Response('{}'));
const patchRef = route('PATCH', '/api/c/{id}', () => new Response('{}'));

const id = z.number().int();

const tool = multiTool({
  name: 'demo',
  title: 'Demo',
  description: 'demo',
  selector: 'action',
  ops: {
    read: op({ schema: z.object({ id }), ref: getRef, toInput: (a) => ({ params: { id: a.id } }) }),
    create: op({
      schema: z.object({ name: z.string(), parentId: z.number().optional() }),
      ref: postRef,
      toInput: (a) => ({ body: a }),
    }),
    move: op({
      schema: z.object({ id, parentId: z.number().nullable().optional() }),
      ref: patchRef,
      toInput: ({ id: i, ...body }) => ({ params: { id: i }, body }),
    }),
  },
});

const agent: AgentContext = {
  userId: 1,
  username: 'u',
  role: 'admin',
  access: 'full',
  grantId: 1,
  clientName: 'c',
  publicOrigin: 'http://localhost:3000',
} as AgentContext;

type Call = { ref: unknown; input: unknown };
async function run(args: Record<string, unknown>) {
  const calls: Call[] = [];
  const result = await runAsAgent(agent, () =>
    tool.run(args, async (ref, input) => {
      calls.push({ ref, input });
      return { content: [{ type: 'text', text: 'ok' }] };
    }),
  );
  return { result, calls };
}
const text = (r: { content: Array<{ type: string; text?: string }> }) => r.content[0]?.text ?? '';

describe('multiTool', () => {
  it('errors on an unknown selector without dispatching', async () => {
    const { result, calls } = await run({ action: 'nope' });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('Unknown action');
    expect(calls).toHaveLength(0);
  });

  it('does not treat prototype keys as operations', async () => {
    const { result } = await run({ action: 'toString' });
    expect(result.isError).toBe(true);
  });

  it('errors naming the action and the missing field', async () => {
    const { result, calls } = await run({ action: 'create' });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('"create"');
    expect(text(result)).toContain('name');
    expect(calls).toHaveLength(0);
  });

  it("strips other operations' fields before toInput", async () => {
    const { calls } = await run({ action: 'create', name: 'x', id: 5, parentId: 2 });
    expect(calls[0]?.input).toEqual({ body: { name: 'x', parentId: 2 } });
  });

  it('publishes a union when a field name collides with different schemas', () => {
    const parent = tool.input.shape.parentId!;
    expect(parent.safeParse(3).success).toBe(true);
    expect(parent.safeParse(null).success).toBe(true);
    expect(parent.safeParse(undefined).success).toBe(true);
    expect(parent.safeParse('x').success).toBe(false);
    // Identical schema instances are not unioned.
    expect(tool.input.shape.id!.safeParse(1).success).toBe(true);
    expect(tool.input.safeParse({ action: 'move', parentId: null }).success).toBe(true);
  });

  it('declares exactly the operation routes', () => {
    expect(new Set(tool.routes)).toEqual(new Set([getRef, postRef, patchRef]));
    expect(tool.routes).toHaveLength(3);
  });

  it('falls back to the default operation for read tools', async () => {
    const t = multiTool({
      name: 'r',
      title: 'r',
      description: 'r',
      selector: 'section',
      fallback: 'a',
      ops: { a: op({ schema: z.object({}), ref: getRef }) },
    });
    const calls: unknown[] = [];
    await t.run({}, async (ref) => {
      calls.push(ref);
      return { content: [] };
    });
    expect(calls).toEqual([getRef]);
  });

  it('throws at definition time when an op field collides with the selector', () => {
    expect(() =>
      multiTool({
        name: 'bad',
        title: 'Bad',
        description: 'bad',
        selector: 'action',
        ops: { x: op({ schema: z.object({ action: z.string() }), ref: postRef }) },
      }),
    ).toThrow(/selector "action"/);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { agentActionDigest, executeAgentReadTool, parseAgentPlan, validateAgentToolArguments } from './toolRegistry';

describe('agent tool registry', () => {
  it('accepts only registered tools and exact argument schemas', () => {
    expect(validateAgentToolArguments('list_my_tasks', {})).toEqual({});
    expect(validateAgentToolArguments('list_my_tasks', { internId: 'someone-else' })).toBeNull();
    expect(validateAgentToolArguments('submit_task_proof', { taskId: 'task-1', proofUrl: 'https://example.test/proof', notes: 'Done' })).toEqual({ taskId: 'task-1', proofUrl: 'https://example.test/proof', notes: 'Done' });
    expect(validateAgentToolArguments('submit_task_proof', { taskId: '../other-user', proofUrl: 'https://example.test' })).toBeNull();
    expect(validateAgentToolArguments('submit_task_proof', { taskId: 'task-1', proofUrl: 'javascript:alert(1)' })).toBeNull();
  });

  it('rejects malformed plans and duplicate/unregistered tool names', () => {
    expect(parseAgentPlan('{"summary":"ok","steps":[{"tool":"toString","arguments":{}}]}', 'run-1')).toBeNull();
    expect(parseAgentPlan('{"summary":"ok","steps":[{"tool":"list_my_tasks"},{"tool":"list_my_tasks"}]}', 'run-1')).toBeNull();
    expect(parseAgentPlan('not-json', 'run-1')).toBeNull();
    expect(parseAgentPlan('{"summary":"read task","steps":[{"tool":"list_my_tasks","arguments":{}}]}', 'run-1')?.steps[0]).toMatchObject({ id: 'run-1-1', tool: 'list_my_tasks', status: 'planned' });
  });

  it('binds read-only task queries to the authenticated intern id', async () => {
    const query = vi.fn(async () => []);
    await executeAgentReadTool('list_my_tasks', 'intern-7', query);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('WHERE intern_id = $1'), ['intern-7']);
    await executeAgentReadTool('list_my_requests', '', query);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('hashes approved arguments independent of PostgreSQL JSONB key order', () => {
    expect(agentActionDigest('submit_task_proof', { taskId: 'task-1', proofUrl: 'https://example.test', notes: 'ok' }))
      .toBe(agentActionDigest('submit_task_proof', { notes: 'ok', taskId: 'task-1', proofUrl: 'https://example.test' }));
  });

  it('binds pending action checks to exact args regardless of JSON object key order', () => {
    expect(agentActionDigest('submit_task_proof', { taskId: 'task-1', proofUrl: 'https://example.test', notes: 'ok' }))
      .toBe(agentActionDigest('submit_task_proof', { notes: 'ok', taskId: 'task-1', proofUrl: 'https://example.test' }));
    expect(agentActionDigest('submit_task_proof', { taskId: 'task-1', proofUrl: 'https://example.test', notes: 'ok' }))
      .not.toBe(agentActionDigest('submit_task_proof', { taskId: 'task-2', proofUrl: 'https://example.test', notes: 'ok' }));
  });
});

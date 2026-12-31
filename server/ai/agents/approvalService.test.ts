import { describe, expect, it, vi } from 'vitest';
import type { PostgresService } from '../../db/postgres';
import { decideAgentApproval } from './approvalService';
import { agentActionDigest } from './toolRegistry';

function fakePostgres(row: Record<string, unknown>) {
  const statements: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      statements.push({ sql, params });
      if (sql.includes('SELECT a.id')) return { rows: [row] };
      if (sql.includes('UPDATE tasks')) return { rows: [{ id: 'task-1', status: 'submitted' }] };
      return { rows: [] };
    }),
    release: vi.fn()
  };
  const service = { checkConnection: vi.fn(async () => ({ connected: true })), getPool: vi.fn(() => ({ connect: async () => client })) } as unknown as PostgresService;
  return { service, client, statements };
}

function pendingRow(status = 'pending') {
  const args = { taskId: 'task-1', proofUrl: 'https://example.test/proof', notes: 'Proof submitted' };
  return {
    id: 'approval-1', run_id: 'run-1', owner_id: 'requester-1', tool_name: 'submit_task_proof', arguments: args,
    payload_hash: agentActionDigest('submit_task_proof', args), status, expires_at: new Date(Date.now() + 60_000).toISOString(),
    run_status: 'approval_required', journal: [], intern_id: 'intern-1'
  };
}

describe('approval service (mocked PostgreSQL unit tests)', () => {
  it('executes the exact approved task update and approval state in one transaction', async () => {
    const { service, client, statements } = fakePostgres(pendingRow());
    const result = await decideAgentApproval(service, 'approval-1', 'admin-1', 'approve');
    expect(result).toMatchObject({ ok: true, decision: 'approved', runId: 'run-1', task: { id: 'task-1', status: 'submitted' } });
    expect(statements[0].sql).toBe('BEGIN');
    expect(statements.some(statement => statement.sql.includes('UPDATE tasks'))).toBe(true);
    expect(statements.some(statement => statement.sql.includes('UPDATE agent_approval_requests'))).toBe(true);
    expect(statements.at(-1)?.sql).toBe('COMMIT');
    expect(client.release).toHaveBeenCalledOnce();
  });

  it('refuses a replay without repeating the task mutation', async () => {
    const { service, statements } = fakePostgres(pendingRow('approved'));
    const result = await decideAgentApproval(service, 'approval-1', 'admin-1', 'approve');
    expect(result).toMatchObject({ ok: false, statusCode: 409, code: 'approval_already_decided' });
    expect(statements.some(statement => statement.sql.includes('UPDATE tasks'))).toBe(false);
  });

  it('prevents requester self-approval', async () => {
    const { service, statements } = fakePostgres(pendingRow());
    const result = await decideAgentApproval(service, 'approval-1', 'requester-1', 'approve');
    expect(result).toMatchObject({ ok: false, statusCode: 403, code: 'self_approval_forbidden' });
    expect(statements.some(statement => statement.sql.includes('UPDATE tasks'))).toBe(false);
  });

  it('expires a stale approval and never executes its task mutation', async () => {
    const stale = { ...pendingRow(), expires_at: new Date(Date.now() - 1_000).toISOString() };
    const { service, statements } = fakePostgres(stale);
    const result = await decideAgentApproval(service, 'approval-1', 'admin-1', 'approve');
    expect(result).toMatchObject({ ok: false, statusCode: 410, code: 'approval_expired' });
    expect(statements.some(statement => statement.sql.includes('UPDATE tasks'))).toBe(false);
    expect(statements.at(-1)?.sql).toBe('COMMIT');
  });
});

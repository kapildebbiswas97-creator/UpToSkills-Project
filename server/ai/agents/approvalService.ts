import { timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { PostgresService } from '../../db/postgres';
import { AGENT_TOOL_REGISTRY, agentActionDigest, validateAgentToolArguments } from './toolRegistry';

export interface ApprovalDecisionResult {
  ok: boolean;
  statusCode: number;
  code: string;
  message: string;
  runId?: string;
  decision?: 'approved' | 'rejected';
  task?: Record<string, unknown>;
}

interface ApprovalRow {
  id: string;
  run_id: string;
  owner_id: string;
  tool_name: string;
  arguments: unknown;
  payload_hash: string;
  status: string;
  expires_at: string;
  run_status: string;
  journal: unknown;
  result: unknown;
  intern_id: string | null;
}

export async function decideAgentApproval(
  service: PostgresService,
  approvalId: string,
  approverId: string,
  decision: 'approve' | 'reject'
): Promise<ApprovalDecisionResult> {
  const dbStatus = await service.checkConnection();
  const pool = service.getPool();
  if (!dbStatus.connected || !pool) return { ok: false, statusCode: 503, code: 'agent_storage_unavailable', message: 'Approval decisions require an available PostgreSQL database.' };
  let client: PoolClient | null = null;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const selected = await client.query<ApprovalRow>(
      `SELECT a.id, a.run_id, a.owner_id, a.tool_name, a.arguments, a.payload_hash, a.status, a.expires_at,
              r.status AS run_status, r.journal, r.result, u.intern_id
       FROM agent_approval_requests a
       JOIN agent_runs r ON r.id = a.run_id AND r.owner_id = a.owner_id
       JOIN users u ON u.id = r.owner_id
       WHERE a.id = $1 FOR UPDATE OF a, r`,
      [approvalId]
    );
    const approval = selected.rows[0];
    if (!approval) { await client.query('ROLLBACK'); return { ok: false, statusCode: 404, code: 'approval_not_found', message: 'Approval request not found.' }; }
    if (decision === 'approve' && approval.owner_id === approverId) {
      await client.query('ROLLBACK');
      return { ok: false, statusCode: 403, code: 'self_approval_forbidden', message: 'The requester cannot approve their own action.' };
    }
    if (approval.status !== 'pending' || approval.run_status !== 'approval_required') {
      await client.query('ROLLBACK');
      return { ok: false, statusCode: 409, code: 'approval_already_decided', message: 'This approval is no longer pending and cannot be replayed.' };
    }
    if (Date.parse(approval.expires_at) <= Date.now()) {
      await client.query('UPDATE agent_approval_requests SET status = $1, decided_by = $2, decided_at = NOW() WHERE id = $3 AND status = $4', ['expired', approverId, approvalId, 'pending']);
      await client.query('UPDATE agent_runs SET status = $1, error_code = $2, updated_at = NOW() WHERE id = $3', ['failed', 'approval_expired', approval.run_id]);
      await client.query('COMMIT');
      return { ok: false, statusCode: 410, code: 'approval_expired', message: 'This approval request expired. Create a new run to try again.', runId: approval.run_id };
    }
    const tool = AGENT_TOOL_REGISTRY[approval.tool_name as keyof typeof AGENT_TOOL_REGISTRY];
    const args = validateAgentToolArguments(approval.tool_name as keyof typeof AGENT_TOOL_REGISTRY, approval.arguments);
    if (!tool?.requiresApproval || !args) {
      await client.query('ROLLBACK');
      return { ok: false, statusCode: 409, code: 'invalid_approval_action', message: 'The proposed action is no longer valid.' };
    }
    const currentHash = Buffer.from(agentActionDigest(approval.tool_name, args), 'hex');
    const storedHash = Buffer.from(approval.payload_hash || '', 'hex');
    if (storedHash.length !== currentHash.length || !timingSafeEqual(currentHash, storedHash)) {
      await client.query('ROLLBACK');
      return { ok: false, statusCode: 409, code: 'approval_payload_changed', message: 'The proposed action changed after approval was requested.' };
    }
    if (decision === 'reject') {
      const journal = Array.isArray(approval.journal) ? approval.journal as Array<Record<string, unknown>> : [];
      const updatedJournal = journal.map(entry => entry.approvalId === approvalId ? { ...entry, status: 'cancelled', decidedBy: approverId, finishedAt: new Date().toISOString() } : entry);
      await client.query('UPDATE agent_approval_requests SET status = $1, decided_by = $2, decided_at = NOW() WHERE id = $3 AND status = $4', ['rejected', approverId, approvalId, 'pending']);
      await client.query('UPDATE agent_runs SET status = $1, journal = $2::jsonb, error_code = $3, updated_at = NOW() WHERE id = $4 AND owner_id = $5', ['cancelled', JSON.stringify(updatedJournal), 'approval_rejected', approval.run_id, approval.owner_id]);
      await client.query('COMMIT');
      return { ok: true, statusCode: 200, code: 'approval_rejected', message: 'The proposed action was rejected; it was not executed.', runId: approval.run_id, decision: 'rejected' };
    }

    // The action and single-use approval transition share one transaction.
    if (approval.tool_name !== 'submit_task_proof' || !approval.intern_id) {
      await client.query('ROLLBACK');
      return { ok: false, statusCode: 409, code: 'unsupported_approved_action', message: 'This approved action has no registered execution handler.' };
    }
    const taskResult = await client.query(
      `UPDATE tasks SET status = $1, proof_url = $2, proof_notes = $3, submitted_at = NOW(), updated_at = NOW()
       WHERE id = $4 AND intern_id = $5 AND status IN ('pending', 'in_progress', 'rejected')
       RETURNING id, title, status, proof_url, submitted_at`,
      ['submitted', args.proofUrl, args.notes, args.taskId, approval.intern_id]
    );
    const task = taskResult.rows[0] as Record<string, unknown> | undefined;
    if (!task) {
      await client.query('ROLLBACK');
      return { ok: false, statusCode: 409, code: 'task_not_actionable', message: 'The task is missing, not owned by the requester, or no longer accepts proof.' };
    }
    const journal = Array.isArray(approval.journal) ? approval.journal as Array<Record<string, unknown>> : [];
    const updatedJournal = journal.map(entry => entry.approvalId === approvalId ? { ...entry, status: 'completed', decidedBy: approverId, finishedAt: new Date().toISOString() } : entry);
    await client.query('UPDATE agent_approval_requests SET status = $1, decided_by = $2, decided_at = NOW() WHERE id = $3 AND status = $4', ['approved', approverId, approvalId, 'pending']);
    const priorResult = approval.result && typeof approval.result === 'object' && !Array.isArray(approval.result) ? approval.result as Record<string, unknown> : {};
    await client.query('UPDATE agent_runs SET status = $1, journal = $2::jsonb, result = $3::jsonb, error_code = NULL, updated_at = NOW() WHERE id = $4 AND owner_id = $5', ['completed', JSON.stringify(updatedJournal), JSON.stringify({ ...priorResult, approvedAction: { tool: approval.tool_name, task } }), approval.run_id, approval.owner_id]);
    await client.query('COMMIT');
    return { ok: true, statusCode: 200, code: 'action_completed', message: 'The approved action completed successfully.', runId: approval.run_id, decision: 'approved', task };
  } catch {
    await client?.query('ROLLBACK').catch(() => undefined);
    return { ok: false, statusCode: 500, code: 'approval_execution_failed', message: 'The action could not be completed. No successful execution is recorded.' };
  } finally {
    client?.release();
  }
}

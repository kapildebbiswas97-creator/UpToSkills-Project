import { db } from './databaseService';
import { getApiBaseUrl } from './runtimeConfig';

export interface AssistantAgentRun {
  id: string;
  status: 'planned' | 'running' | 'approval_required' | 'completed' | 'failed' | 'cancelled';
  plan: { summary: string; steps: Array<{ id: string; tool: string; reason: string; status: string }> };
  journal: Array<{ stepId: string; tool: string; status: string; recordCount?: number; error?: string }>;
  result: { summary: string; data: Array<{ tool: string; records: unknown[] }> } | null;
  errorCode: string | null;
  approval?: { id: string; tool: string; arguments: Record<string, unknown>; consequences: string; expiresAt: string } | null;
}

export interface AssistantAgentApproval {
  id: string;
  run_id: string;
  owner_id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  status: 'pending';
  expires_at: string;
  objective: string;
  requester_name: string;
  requester_email: string;
  consequences: string;
}

function requestHeaders(): Record<string, string> {
  const session = db.getActiveSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.token && session.authMode !== 'cookie') headers.Authorization = `Bearer ${session.token}`;
  return headers;
}

export async function runAssistantAgent(objective: string): Promise<AssistantAgentRun> {
  const session = db.getActiveSession();
  if (!session) throw new Error('Sign in to run Interns OS tasks.');
  const response = await fetch(`${getApiBaseUrl()}/api/ai/agent/runs`, {
    method: 'POST', credentials: 'include', headers: requestHeaders(), body: JSON.stringify({ objective })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.run) throw new Error(typeof data?.error === 'string' ? data.error : `Agent returned HTTP ${response.status}.`);
  return data.run as AssistantAgentRun;
}

export async function listAgentApprovals(): Promise<AssistantAgentApproval[]> {
  const response = await fetch(`${getApiBaseUrl()}/api/ai/agent/approvals`, { credentials: 'include', headers: requestHeaders() });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success !== true || !Array.isArray(data.approvals)) throw new Error(typeof data?.error === 'string' ? data.error : `Approvals returned HTTP ${response.status}.`);
  return data.approvals as AssistantAgentApproval[];
}

export async function decideAgentApproval(id: string, decision: 'approve' | 'reject'): Promise<void> {
  const response = await fetch(`${getApiBaseUrl()}/api/ai/agent/approvals/${encodeURIComponent(id)}/decision`, {
    method: 'POST', credentials: 'include', headers: requestHeaders(), body: JSON.stringify({ decision })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success !== true) throw new Error(typeof data?.error === 'string' ? data.error : `Approval returned HTTP ${response.status}.`);
}

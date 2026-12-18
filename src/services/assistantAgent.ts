import { db } from './databaseService';
import { getApiBaseUrl } from './runtimeConfig';

export interface AssistantAgentRun {
  id: string;
  status: 'planned' | 'running' | 'approval_required' | 'completed' | 'failed' | 'cancelled';
  plan: { summary: string; steps: Array<{ id: string; tool: string; reason: string; status: string }> };
  journal: Array<{ stepId: string; tool: string; status: string; recordCount?: number; error?: string }>;
  result: { summary: string; data: Array<{ tool: string; records: unknown[] }> } | null;
  errorCode: string | null;
}

export async function runAssistantAgent(objective: string): Promise<AssistantAgentRun> {
  const session = db.getActiveSession();
  if (!session) throw new Error('Sign in to run Interns OS tasks.');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session.token && session.authMode !== 'cookie') headers.Authorization = `Bearer ${session.token}`;
  const response = await fetch(`${getApiBaseUrl()}/api/ai/agent/runs`, {
    method: 'POST', credentials: 'include', headers, body: JSON.stringify({ objective })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.run) throw new Error(typeof data?.error === 'string' ? data.error : `Agent returned HTTP ${response.status}.`);
  return data.run as AssistantAgentRun;
}

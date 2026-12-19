import { isHttpUrl } from '../../security';
import { createHash } from 'node:crypto';

export type AgentToolName = 'list_my_tasks' | 'list_my_requests' | 'submit_task_proof';
export type AgentToolArguments = Record<string, unknown>;

export interface AgentToolDefinition {
  name: AgentToolName;
  description: string;
  permission: string;
  requiresApproval: boolean;
  consequences: string;
  inputSchema: Record<string, unknown>;
}

export interface AgentPlanStep {
  id: string;
  tool: AgentToolName;
  reason: string;
  arguments: AgentToolArguments;
  status: 'planned';
}

export interface AgentPlan {
  summary: string;
  steps: AgentPlanStep[];
}

export const AGENT_TOOL_REGISTRY: Record<AgentToolName, AgentToolDefinition> = {
  list_my_tasks: {
    name: 'list_my_tasks', description: 'Read the signed-in intern’s own task list.', permission: 'intern:tasks:read:self',
    requiresApproval: false, consequences: 'Reads task records assigned to the requesting intern.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  list_my_requests: {
    name: 'list_my_requests', description: 'Read the signed-in intern’s own requests.', permission: 'intern:requests:read:self',
    requiresApproval: false, consequences: 'Reads requests created by the requesting intern.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  submit_task_proof: {
    name: 'submit_task_proof', description: 'Submit a proof URL and notes for one of the signed-in intern’s tasks.', permission: 'intern:tasks:submit-proof:self',
    requiresApproval: true, consequences: 'Changes the selected task status to submitted and stores the provided proof URL and notes. An administrator must approve the exact task and values first.',
    inputSchema: {
      type: 'object', required: ['taskId', 'proofUrl'], additionalProperties: false,
      properties: { taskId: { type: 'string', minLength: 1, maxLength: 64 }, proofUrl: { type: 'string', format: 'http-url', maxLength: 512 }, notes: { type: 'string', maxLength: 4000 } }
    }
  }
};

export function validateAgentToolArguments(tool: AgentToolName, raw: unknown): AgentToolArguments | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const args = raw as Record<string, unknown>;
  if (tool === 'list_my_tasks' || tool === 'list_my_requests') return Object.keys(args).length === 0 ? {} : null;
  if (Object.keys(args).some(key => !['taskId', 'proofUrl', 'notes'].includes(key))) return null;
  const taskId = args.taskId;
  const proofUrl = args.proofUrl;
  const notes = args.notes ?? '';
  if (typeof taskId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(taskId)) return null;
  if (typeof proofUrl !== 'string' || proofUrl.length > 512 || !isHttpUrl(proofUrl)) return null;
  if (typeof notes !== 'string' || notes.length > 4_000) return null;
  return { taskId, proofUrl, notes };
}

export function parseAgentPlan(rawText: string, runId: string): AgentPlan | null {
  const candidate = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: any;
  try { parsed = JSON.parse(candidate); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.steps) || parsed.steps.length > 2) return null;
  const steps: AgentPlanStep[] = [];
  const seen = new Set<AgentToolName>();
  for (const [index, rawStep] of parsed.steps.entries()) {
    const tool = rawStep?.tool as AgentToolName;
    if (!Object.prototype.hasOwnProperty.call(AGENT_TOOL_REGISTRY, tool) || seen.has(tool)) return null;
    const args = validateAgentToolArguments(tool, rawStep.arguments ?? {});
    if (!args) return null;
    seen.add(tool);
    steps.push({ id: `${runId}-${index + 1}`, tool, reason: typeof rawStep.reason === 'string' ? rawStep.reason.slice(0, 200) : '', arguments: args, status: 'planned' });
  }
  const summary = typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim().slice(0, 300) : '';
  if (!summary) return null;
  return { summary, steps };
}

export const AGENT_TOOL_CATALOGUE_FOR_PROMPT = Object.values(AGENT_TOOL_REGISTRY).map(tool => ({
  name: tool.name,
  description: tool.description,
  inputSchema: tool.inputSchema,
  requiresHumanApproval: tool.requiresApproval,
  consequences: tool.consequences
}));

export async function executeAgentReadTool(
  tool: 'list_my_tasks' | 'list_my_requests',
  internId: string,
  query: <T = any>(sql: string, params: unknown[]) => Promise<T[] | null>
): Promise<unknown[] | null> {
  if (!internId) return null;
  if (tool === 'list_my_tasks') {
    return query('SELECT id, title, description, domain, status, deadline, updated_at FROM tasks WHERE intern_id = $1 ORDER BY deadline ASC LIMIT 50', [internId]);
  }
  return query('SELECT id, type, reason, status, start_date, end_date, submitted_at FROM requests WHERE intern_id = $1 ORDER BY submitted_at DESC LIMIT 50', [internId]);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function agentActionDigest(tool: string, args: AgentToolArguments): string {
  return createHash('sha256').update(canonicalJson({ tool, arguments: args })).digest('hex');
}

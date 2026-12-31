import { db } from './databaseService';
import { getApiBaseUrl } from './runtimeConfig';

export interface AssistantDocumentRef {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  status: 'processing' | 'ready' | 'failed';
  extractedCharacters: number;
  errorCode?: string;
}

function headers(): HeadersInit {
  const session = db.getActiveSession();
  const values: Record<string, string> = {};
  if (session?.token && session.authMode !== 'cookie') values.Authorization = `Bearer ${session.token}`;
  return values;
}

async function readResponse(response: Response): Promise<any> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body?.success !== true) throw new Error(typeof body?.error === 'string' ? body.error : `Document service returned HTTP ${response.status}.`);
  return body;
}

export async function uploadAssistantDocument(file: File, scope: 'public' | 'interns_os'): Promise<AssistantDocumentRef> {
  if (!db.getActiveSession()) throw new Error('Sign in to upload a private assistant document.');
  const form = new FormData();
  form.append('file', file, file.name);
  const response = await fetch(`${getApiBaseUrl()}/api/ai/documents?assistant=${scope}`, {
    method: 'POST',
    credentials: 'include',
    headers: headers(),
    body: form
  });
  const data = await readResponse(response);
  return data.document as AssistantDocumentRef;
}

export async function listAssistantDocuments(scope: 'public' | 'interns_os'): Promise<AssistantDocumentRef[]> {
  if (!db.getActiveSession()) return [];
  const response = await fetch(`${getApiBaseUrl()}/api/ai/documents?assistant=${scope}`, { credentials: 'include', headers: headers() });
  const data = await readResponse(response);
  if (!Array.isArray(data.documents)) return [];
  return data.documents.filter((item: any) => ['processing', 'ready', 'failed'].includes(item?.status) && typeof item.id === 'string').map((item: any) => ({
    id: item.id, name: String(item.original_name || 'Uploaded document'), mimeType: String(item.mime_type || 'application/octet-stream'),
    sizeBytes: Number(item.size_bytes) || 0, status: item.status as 'processing' | 'ready' | 'failed', extractedCharacters: Number(item.extracted_characters) || 0,
    errorCode: typeof item.error_code === 'string' ? item.error_code : undefined
  }));
}

export async function deleteAssistantDocument(id: string): Promise<void> {
  if (!db.getActiveSession()) return;
  const response = await fetch(`${getApiBaseUrl()}/api/ai/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: headers()
  });
  await readResponse(response);
}

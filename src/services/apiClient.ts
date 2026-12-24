/**
 * Unified API Client for UpToSkills & UpToSkills Interns OS.
 *
 * Security & Production Contract:
 * - Uses `credentials: 'include'` on every request so backend-issued HttpOnly, Secure,
 *   SameSite cookies authenticate reloads and cross-tab requests seamlessly.
 * - Never writes tokens or password hashes to browser storage in production builds.
 * - Strictly disables local demo auth fallbacks when compiled for production
 *   (`isProductionBuild() === true`), returning structured actionable errors instead.
 */

import {
  db,
  SessionRecord,
  TaskRecord,
  InternRequestRecord,
  CompetitionRecord,
  UserRole
} from './databaseService';
import { getApiBaseUrl, isProductionBuild } from './runtimeConfig';

export interface BackendHealthInfo {
  isOnline: boolean;
  driver: 'postgres' | 'offline_fallback' | 'client_local';
  connectedToPostgres: boolean;
  databaseUrlConfigured?: boolean;
  latencyMs?: number;
  error?: string;
}

export interface ApiResult<T = unknown> {
  success: boolean;
  status?: number;
  code?:
    | 'offline'
    | 'timeout'
    | 'session_expired'
    | 'forbidden'
    | 'rate_limited'
    | 'endpoint_unavailable'
    | 'validation_error'
    | 'server_error';
  error?: string;
  retryAfterSeconds?: number;
  data?: T;
}

const DEFAULT_TIMEOUT_MS = 12_000;
const HEALTH_TIMEOUT_MS = 5_000;

class ApiClient {
  private lastHealth: BackendHealthInfo = {
    isOnline: false,
    driver: 'client_local',
    connectedToPostgres: false
  };

  private get baseUrl(): string {
    return getApiBaseUrl();
  }

  private getAuthHeaders(extraHeaders: Record<string, string> = {}): Record<string, string> {
    const session = db.getActiveSession();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...extraHeaders
    };
    if (session?.token && session.authMode !== 'cookie') {
      headers.Authorization = `Bearer ${session.token}`;
    }
    return headers;
  }

  private async requestJson<T = Record<string, unknown>>(
    path: string,
    init: RequestInit = {},
    timeoutMs = DEFAULT_TIMEOUT_MS
  ): Promise<{ ok: boolean; status: number; data: T | null; networkError?: 'timeout' | 'offline'; retryAfterSeconds?: number }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        credentials: 'include',
        signal: controller.signal
      });

      const retryHeader = response.headers.get('Retry-After');
      const retryAfterSeconds = retryHeader ? Number(retryHeader) || undefined : undefined;
      const data = await response.json().catch(() => null) as T | null;

      if (response.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/register') {
        // Only flag "session expired" when a real session existed; anonymous 401 probes
        // (e.g. /api/auth/me for guests) must not produce a misleading expiry notice.
        if (db.getActiveSession()) db.logout(undefined, 'expired');
      }

      return {
        ok: response.ok,
        status: response.status,
        data,
        retryAfterSeconds
      };
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        data: null,
        networkError: isTimeout ? 'timeout' : 'offline'
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private extractErrorMessage(data: unknown, fallback: string): string {
    if (data && typeof data === 'object') {
      const obj = data as Record<string, unknown>;
      if (typeof obj.error === 'string' && obj.error.trim()) {
        return obj.error.trim();
      }
      if (obj.error && typeof obj.error === 'object') {
        const nested = obj.error as Record<string, unknown>;
        if (typeof nested.message === 'string' && nested.message.trim()) {
          return nested.message.trim();
        }
      }
      if (typeof obj.message === 'string' && obj.message.trim()) {
        return obj.message.trim();
      }
    }
    return fallback;
  }

  private mapFailure(
    res: { status: number; data: Record<string, any> | null; networkError?: 'timeout' | 'offline'; retryAfterSeconds?: number },
    unavailableMessage: string
  ): ApiResult<never> {
    if (res.networkError === 'timeout') {
      return {
        success: false,
        code: 'timeout',
        error: 'The request timed out. Please check your connection and try again.'
      };
    }
    if (res.networkError === 'offline' || res.status === 0) {
      return {
        success: false,
        code: 'offline',
        error: unavailableMessage
      };
    }
    if (res.status === 401) {
      return {
        success: false,
        status: 401,
        code: 'session_expired',
        error: this.extractErrorMessage(res.data, 'Your session is invalid or has expired. Please sign in again.')
      };
    }
    if (res.status === 403) {
      return {
        success: false,
        status: 403,
        code: 'forbidden',
        error: this.extractErrorMessage(res.data, 'You do not have permission to perform this action.')
      };
    }
    if (res.status === 429) {
      const seconds = res.retryAfterSeconds ?? 60;
      return {
        success: false,
        status: 429,
        code: 'rate_limited',
        retryAfterSeconds: seconds,
        error: this.extractErrorMessage(res.data, `Too many requests. Please wait ${seconds} seconds and try again.`)
      };
    }
    if (res.status === 404 || res.status === 501) {
      return {
        success: false,
        status: res.status,
        code: 'endpoint_unavailable',
        error: unavailableMessage
      };
    }
    return {
      success: false,
      status: res.status,
      code: res.status >= 500 ? 'server_error' : 'validation_error',
      error: this.extractErrorMessage(res.data, `Request failed with status ${res.status}.`)
    };
  }

  // ================= HEALTH =================

  public async checkHealth(): Promise<BackendHealthInfo> {
    const res = await this.requestJson<Record<string, any>>(
      '/api/health',
      { method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } },
      HEALTH_TIMEOUT_MS
    );

    if (res.ok && res.data) {
      this.lastHealth = {
        isOnline: true,
        driver: res.data.database?.driver || 'offline_fallback',
        connectedToPostgres: Boolean(res.data.database?.connectedToPostgres),
        databaseUrlConfigured: res.data.database?.databaseUrlConfigured,
        latencyMs: res.data.database?.latencyMs,
        error: res.data.database?.error
      };
      return this.lastHealth;
    }

    this.lastHealth = {
      isOnline: false,
      driver: 'client_local',
      connectedToPostgres: false,
      error: 'Backend API server is unreachable.'
    };
    return this.lastHealth;
  }

  public getCachedHealth(): BackendHealthInfo {
    return this.lastHealth;
  }

  // ================= AUTH =================

  public async hydrateSession(): Promise<SessionRecord | null> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      return db.getActiveSession();
    }

    const active = db.getActiveSession();
    const res = await this.requestJson<Record<string, any>>('/api/auth/me', {
      method: 'GET',
      cache: 'no-store',
      headers: this.getAuthHeaders()
    });

    if (res.ok && res.data?.success && res.data.user) {
      const u = res.data.user as Record<string, any>;
      const hydrated: SessionRecord = {
        token: typeof u.token === 'string' && u.token ? u.token : (active?.token || ''),
        userId: String(u.userId ?? u.id ?? ''),
        role: (u.role as UserRole) || 'candidate',
        name: String(u.name ?? ''),
        email: String(u.email ?? ''),
        avatar: typeof u.avatar === 'string' ? u.avatar : undefined,
        internId: typeof u.internId === 'string' ? u.internId : undefined,
        coins: Number(u.coins ?? 0),
        xp: Number(u.xp ?? 0),
        profileProgress: Number(u.profileProgress ?? 0),
        createdAt: String(u.createdAt ?? new Date().toISOString()),
        expiresAt: String(u.expiresAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()),
        authMode: typeof u.token === 'string' && u.token ? 'bearer' : 'cookie'
      };
      if (hydrated.userId) {
        db.setActiveSession(hydrated);
        return hydrated;
      }
    }

    if (res.status === 401) {
      return null;
    }

    return active;
  }

  public async register(
    name: string,
    email: string,
    passwordRaw: string,
    role: UserRole = 'candidate'
  ): Promise<{ success: boolean; user?: Partial<SessionRecord> & { id?: string }; error?: string; status?: number; code?: ApiResult['code'] }> {
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2) {
      return { success: false, error: 'Please enter your full name (at least 2 characters).' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address (e.g. user@domain.com).' };
    }
    if (!passwordRaw || passwordRaw.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters long.' };
    }

    const res = await this.requestJson<Record<string, any>>('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name: cleanName, email: cleanEmail, password: passwordRaw, role })
    });

    if (res.ok && res.data?.success && res.data.user) {
      if (!isProductionBuild()) {
        db.registerUser(cleanName, cleanEmail, passwordRaw, role);
      }
      return { success: true, user: res.data.user };
    }

    if (res.status >= 400 && res.status !== 404) {
      return this.mapFailure(res, 'Registration failed.');
    }

    if (isProductionBuild()) {
      return this.mapFailure(
        res,
        'Registration service is currently unavailable. Please confirm the backend API is deployed and reachable.'
      );
    }

    return db.registerUser(cleanName, cleanEmail, passwordRaw, role);
  }

  public async login(
    email: string,
    passwordRaw: string
  ): Promise<{ success: boolean; session?: SessionRecord; error?: string; status?: number; code?: ApiResult['code'] }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !passwordRaw) {
      return { success: false, error: 'Please enter a valid email address and password.' };
    }

    const res = await this.requestJson<Record<string, any>>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password: passwordRaw })
    });

    if (res.ok && res.data?.success && res.data.session) {
      const serverSession = res.data.session as SessionRecord;
      const session: SessionRecord = {
        ...serverSession,
        authMode: serverSession.token ? 'bearer' : 'cookie'
      };
      db.setActiveSession(session);
      return { success: true, session };
    }

    if (res.status >= 400 && res.status !== 404) {
      return this.mapFailure(res, 'Authentication failed.');
    }

    if (isProductionBuild()) {
      return this.mapFailure(
        res,
        'Authentication server is unreachable. Local demo login is disabled in production builds.'
      );
    }

    return db.authenticate(cleanEmail, passwordRaw);
  }

  public async logout() {
    const session = db.getActiveSession();
    const token = session?.token;
    db.logout(token, 'logout');

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token && session?.authMode !== 'cookie') {
      headers.Authorization = `Bearer ${token}`;
    }

    await this.requestJson('/api/auth/logout', {
      method: 'POST',
      headers
    }, HEALTH_TIMEOUT_MS);

    return { success: true };
  }

  public async forgotPassword(email: string): Promise<ApiResult> {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, code: 'validation_error', error: 'Please enter a valid email address.' };
    }

    const res = await this.requestJson<Record<string, any>>('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: cleanEmail })
    });

    if (res.ok && res.data?.success !== false) {
      return { success: true, data: res.data };
    }

    return this.mapFailure(
      res,
      'Password reset is not available because the backend /api/auth/forgot-password endpoint is offline or not yet implemented.'
    );
  }

  public async resetPassword(token: string, password: string): Promise<ApiResult> {
    if (!token.trim()) {
      return { success: false, code: 'validation_error', error: 'Missing password reset token in URL.' };
    }
    if (password.length < 6) {
      return { success: false, code: 'validation_error', error: 'Password must be at least 6 characters long.' };
    }

    const res = await this.requestJson<Record<string, any>>('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ token: token.trim(), password })
    });

    if (res.ok && res.data?.success !== false) {
      return { success: true, data: res.data };
    }

    return this.mapFailure(
      res,
      'Password reset failed because the backend /api/auth/reset-password endpoint is offline or not yet implemented.'
    );
  }

  public async changePassword(currentPassword: string, newPassword: string): Promise<ApiResult> {
    if (!currentPassword || newPassword.length < 6) {
      return { success: false, code: 'validation_error', error: 'Please provide your current password and a new password of at least 6 characters.' };
    }

    const res = await this.requestJson<Record<string, any>>('/api/auth/change-password', {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPassword, newPassword })
    });

    if (res.ok && res.data?.success !== false) {
      return { success: true, data: res.data };
    }

    return this.mapFailure(
      res,
      'Password change is unavailable because the backend /api/auth/change-password endpoint is offline or not yet implemented.'
    );
  }

  public async resendVerification(email?: string): Promise<ApiResult> {
    const cleanEmail = email?.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, code: 'validation_error', error: 'Please enter a valid email address.' };
    }

    const res = await this.requestJson<Record<string, any>>('/api/auth/resend-verification', {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(cleanEmail ? { email: cleanEmail } : {})
    });

    if (res.ok && res.data?.success !== false) {
      return { success: true, data: res.data };
    }

    return this.mapFailure(
      res,
      'Verification resend is unavailable because the backend /api/auth/resend-verification endpoint is offline or not yet implemented.'
    );
  }

  public async verifyEmail(token: string): Promise<ApiResult> {
    if (!token.trim()) {
      return {
        success: false,
        code: 'validation_error',
        error: 'No verification token was found in the link. Open the link from your verification email.'
      };
    }

    const res = await this.requestJson<Record<string, any>>('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ token: token.trim() })
    });

    if (res.ok && res.data?.success !== false) {
      return { success: true, data: res.data };
    }

    return this.mapFailure(
      res,
      'Email verification could not be completed because the backend /api/auth/verify-email endpoint is offline or not yet implemented.'
    );
  }

  public async updateProfile(name: string, email: string): Promise<ApiResult> {
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, code: 'validation_error', error: 'Please provide a valid name and email address.' };
    }

    const res = await this.requestJson<Record<string, any>>('/api/auth/profile', {
      method: 'PATCH',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: cleanName, email: cleanEmail })
    });

    if (res.ok && res.data?.success !== false) {
      const session = db.getActiveSession();
      if (session) {
        db.setActiveSession({ ...session, name: cleanName, email: cleanEmail });
      }
      return { success: true, data: res.data };
    }

    if (!isProductionBuild() && (res.networkError === 'offline' || res.status === 404)) {
      const session = db.getActiveSession();
      if (session && db.updateUserProfile(session.userId, { name: cleanName, email: cleanEmail })) {
        return { success: true };
      }
    }

    return this.mapFailure(
      res,
      'Unable to save profile updates because the backend /api/auth/profile endpoint is unavailable.'
    );
  }

  public getActiveSession(): SessionRecord | null {
    return db.getActiveSession();
  }

  // ================= CERTIFICATES & FORMS =================

  public async verifyCertificate(token: string): Promise<ApiResult<Record<string, any>>> {
    const clean = token.trim();
    if (!clean) {
      return { success: false, code: 'validation_error', error: 'Please enter a certificate verification token.' };
    }

    const res = await this.requestJson<Record<string, any>>(
      `/api/certificates/verify/${encodeURIComponent(clean)}`,
      { method: 'GET', headers: { Accept: 'application/json' } }
    );

    if (res.ok && res.data?.certificate) {
      return { success: true, data: res.data.certificate };
    }

    return this.mapFailure(
      res,
      'Certificate registry backend (/api/certificates/verify) is offline or the credential could not be verified.'
    );
  }

  public async applyToJob(jobId: string, payload: { name: string; email: string; note?: string }): Promise<ApiResult> {
    if (!payload.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email.trim())) {
      return { success: false, code: 'validation_error', error: 'Please enter a valid name and email address.' };
    }

    const res = await this.requestJson<Record<string, any>>(`/api/jobs/${encodeURIComponent(jobId)}/apply`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });

    if (res.ok && res.data?.success !== false) {
      return { success: true, data: res.data };
    }

    return this.mapFailure(
      res,
      'Application submission service (/api/jobs/:id/apply) is offline. Please apply via the official careers link or try again once the backend is connected.'
    );
  }

  public async submitInquiry(endpoint: string, payload: Record<string, unknown>): Promise<ApiResult> {
    const res = await this.requestJson<Record<string, any>>(endpoint, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });

    if (res.ok && res.data?.success !== false) {
      return { success: true, data: res.data };
    }

    return this.mapFailure(
      res,
      'Submission backend endpoint is currently unavailable. Please email info@uptoskills.com / support@uptoskills.in directly.'
    );
  }

  // ================= TASKS =================

  public getTasks(internId?: string): TaskRecord[] {
    const session = db.getActiveSession();
    if (!session) return [];
    if (session.role === 'admin') return internId ? db.getTasksByIntern(internId) : db.getAllTasks();
    if (!session.internId || (internId && internId !== session.internId)) return [];
    return db.getTasksByIntern(session.internId);
  }

  public async getTasksForCurrentUser(): Promise<TaskRecord[]> {
    const session = db.getActiveSession();
    if (!session) return [];

    const res = await this.requestJson<Record<string, any>>('/api/tasks', {
      method: 'GET',
      headers: this.getAuthHeaders()
    });

    if (res.ok && Array.isArray(res.data?.tasks)) {
      return res.data.tasks
        .map((task: Record<string, unknown>): TaskRecord => ({
          id: String(task.id ?? ''),
          internId: String(task.internId ?? task.intern_id ?? ''),
          title: String(task.title ?? ''),
          description: String(task.description ?? ''),
          domain: String(task.domain ?? task.category ?? ''),
          status:
            task.status === 'approved' || task.status === 'submitted' || task.status === 'in_progress'
              ? task.status
              : 'pending',
          deadline: String(task.deadline ?? ''),
          proofUrl: (task.proofUrl ?? task.proof_url) as string | undefined,
          proofNotes: (task.proofNotes ?? task.proof_notes) as string | undefined,
          submittedAt: (task.submittedAt ?? task.submitted_at) as string | undefined,
          rating: typeof task.rating === 'number' ? task.rating : undefined,
          feedback: task.feedback as string | undefined
        }))
        .filter((task: TaskRecord) => session.role === 'admin' || task.internId === session.internId);
    }

    if (!isProductionBuild()) {
      return this.getTasks();
    }

    if (res.status >= 400 || res.networkError) {
      throw new Error(this.mapFailure(res, 'Unable to load assigned tasks from the backend server.').error);
    }

    return [];
  }

  public submitTaskProof(taskId: string, proofUrl: string, notes: string) {
    const session = db.getActiveSession();
    if (!session) return { success: false, error: 'Authentication required.' };
    return db.submitTaskProof(taskId, proofUrl, notes, session.role === 'admin' ? undefined : session.internId);
  }

  public async submitTaskProofForCurrentUser(taskId: string, proofUrl: string, notes: string) {
    const session = db.getActiveSession();
    if (!session) return { success: false, error: 'Authentication required.' };

    const res = await this.requestJson<Record<string, any>>(`/api/tasks/${encodeURIComponent(taskId)}/proof`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ proofUrl, notes })
    });

    if (res.ok && res.data?.task) {
      const rawTask = res.data.task as Record<string, unknown>;
      const task: TaskRecord = {
        id: String(rawTask.id ?? taskId),
        internId: String(rawTask.internId ?? rawTask.intern_id ?? session.internId ?? ''),
        title: String(rawTask.title ?? ''),
        description: String(rawTask.description ?? ''),
        domain: String(rawTask.domain ?? ''),
        status: 'submitted',
        deadline: String(rawTask.deadline ?? ''),
        proofUrl: String(rawTask.proofUrl ?? rawTask.proof_url ?? proofUrl),
        proofNotes: String(rawTask.proofNotes ?? rawTask.proof_notes ?? notes),
        submittedAt: String(rawTask.submittedAt ?? rawTask.submitted_at ?? new Date().toISOString()),
        rating: typeof rawTask.rating === 'number' ? rawTask.rating : undefined,
        feedback: rawTask.feedback as string | undefined
      };
      db.assignTask(task);
      return { success: true, task };
    }

    if (!isProductionBuild() && (res.networkError === 'offline' || res.status === 0)) {
      return this.submitTaskProof(taskId, proofUrl, notes);
    }

    return this.mapFailure(res, 'Could not submit task proof because the backend API is unreachable.');
  }

  // ================= REQUESTS =================

  public getRequests(internId?: string): InternRequestRecord[] {
    const session = db.getActiveSession();
    if (!session) return [];
    if (session.role === 'admin') return internId ? db.getRequestsByIntern(internId) : db.getAllRequests();
    if (!session.internId || (internId && internId !== session.internId)) return [];
    return db.getRequestsByIntern(session.internId);
  }

  public createRequest(internId: string, _internName: string, type: InternRequestRecord['type'], reason: string, startDate?: string, endDate?: string) {
    const session = db.getActiveSession();
    if (!session?.internId || session.internId !== internId || session.role !== 'intern') return null;
    return db.createRequest(session.internId, session.name, type, reason, startDate, endDate);
  }

  // ================= COMPETITIONS =================

  public getCompetitions(): CompetitionRecord[] {
    return db.getCompetitions();
  }

  public toggleCompetition(id: string): boolean {
    const session = db.getActiveSession();
    return session ? db.toggleCompetitionRegistration(id, session.userId) : false;
  }
}

export const apiClient = new ApiClient();

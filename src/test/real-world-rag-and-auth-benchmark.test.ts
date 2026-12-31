import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { db } from '../services/databaseService';
import { apiClient } from '../services/apiClient';
import { ragEngine } from '../services/ai/ragEngine';
import { kdOrchestrator } from '../services/ai/agents/kdOrchestrator';
import { postgresService } from '../../server/db/postgres';

describe('PHASE 2: REAL-WORLD POSTGRESQL, AUTH & RAG BENCHMARK AUDIT', () => {
  beforeEach(() => {
    // Reset logout state before each test
    db.logout();
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('uptoskills_logged_out');
    }
  });

  // ==========================================================================
  // SECTION 1: POSTGRESQL SPECIFICATION & TELEMETRY
  // ==========================================================================
  describe('1. PostgreSQL Specification & Telemetry Verification', () => {
    it('PostgreSQL schema.sql exists and defines all 6 core relational tables', () => {
      const schemaPath = path.resolve(process.cwd(), 'server/db/schema.sql');
      expect(fs.existsSync(schemaPath)).toBe(true);

      const ddl = fs.readFileSync(schemaPath, 'utf-8');
      expect(ddl).toContain('CREATE TABLE IF NOT EXISTS users');
      expect(ddl).toContain('CREATE TABLE IF NOT EXISTS sessions');
      expect(ddl).toContain('CREATE TABLE IF NOT EXISTS tasks');
      expect(ddl).toContain('CREATE TABLE IF NOT EXISTS requests');
      expect(ddl).toContain('CREATE TABLE IF NOT EXISTS competitions');
      expect(ddl).toContain('CREATE TABLE IF NOT EXISTS knowledge_documents');
    });

    it('PostgreSQL schema enforces relational integrity, indexes and foreign keys', () => {
      const schemaPath = path.resolve(process.cwd(), 'server/db/schema.sql');
      const ddl = fs.readFileSync(schemaPath, 'utf-8');

      // Check foreign key constraint on sessions
      expect(ddl).toContain('REFERENCES users(id) ON DELETE CASCADE');
      // Check indexes
      expect(ddl).toContain('CREATE INDEX IF NOT EXISTS idx_users_email');
      expect(ddl).toContain('CREATE INDEX IF NOT EXISTS idx_sessions_token');
      expect(ddl).toContain('CREATE INDEX IF NOT EXISTS idx_tasks_intern_id');
      expect(ddl).toContain('CREATE INDEX IF NOT EXISTS idx_requests_intern_id');
    });

    it('PostgresService provides honest telemetry and reports offline state when DATABASE_URL is unset', async () => {
      const status = await postgresService.checkConnection();
      // In local testing without running postgres container, it must honestly report driver & offline state
      expect(status.connected).toBe(false);
      expect(status.driver).toBe('offline_fallback');
      expect(status.error).toBeDefined();
    });
  });

  // ==========================================================================
  // SECTION 2: AUTHENTICATION AUDIT & INTEGRITY
  // ==========================================================================
  describe('2. Authentication Audit & Security Controls', () => {
    it('Rejects registration with invalid email format', async () => {
      const res = await apiClient.register('Bad Email User', 'notanemail', 'password123', 'candidate');
      expect(res.success).toBe(false);
      expect(res.error).toContain('valid email address');
    });

    it('Rejects registration with short password (< 6 chars)', async () => {
      const res = await apiClient.register('Short Pass User', 'valid@example.com', '12345', 'candidate');
      expect(res.success).toBe(false);
      expect(res.error).toContain('at least 6 characters');
    });

    it('Allows valid registration and creates distinct user and internId for intern role', async () => {
      const uniqueEmail = `intern_${Date.now()}@testcollege.edu`;
      const res = await apiClient.register('Rohan Sharma', uniqueEmail, 'securePass2026!', 'intern');
      expect(res.success).toBe(true);
      expect(res.user?.email).toBe(uniqueEmail);
      expect(res.user?.role).toBe('intern');
      expect(res.user?.internId).toBeDefined();
      expect(res.user?.internId).toMatch(/^INT-/);
    });

    it('Prevents duplicate registration with the same email', async () => {
      const duplicateEmail = `dup_${Date.now()}@test.edu`;
      await apiClient.register('First User', duplicateEmail, 'pass123456', 'candidate');
      const dupRes = await apiClient.register('Second User', duplicateEmail, 'pass123456', 'candidate');
      expect(dupRes.success).toBe(false);
      expect(dupRes.error).toContain('already exists');
    });

    it('Rejects login with invalid password', async () => {
      const email = `wrong-pass-${Date.now()}@test.example`;
      await apiClient.register('Temporary User', email, 'correct-password', 'candidate');
      const res = await apiClient.login(email, 'completely_wrong_pass');
      expect(res.success).toBe(false);
      expect(res.error).toContain('Incorrect password');
    });

    it('Rejects login with non-existent user email', async () => {
      const res = await apiClient.login('nonexistent.ghost.user@domain.com', 'anypass');
      expect(res.success).toBe(false);
      expect(res.error).toContain('No account found');
    });

    it('Authenticates valid user and issues active session with bearer token', async () => {
      const email = `intern-login-${Date.now()}@test.example`;
      await apiClient.register('Registered Intern', email, 'intern-pass-123', 'intern');
      const res = await apiClient.login(email, 'intern-pass-123');
      expect(res.success).toBe(true);
      expect(res.session?.token).toBeDefined();
      expect(res.session?.role).toBe('intern');
      expect(res.session?.name).toBe('Registered Intern');
    });

    it('True Logout Audit: Logging out completely clears active session with no phantom fallback', async () => {
      // Login to a genuinely registered account; logout must have no fallback.
      const email = `logout-audit-${Date.now()}@test.example`;
      db.registerUser('Logout Audit User', email, 'intern-pass-123', 'intern');
      const authResult = db.authenticate(email, 'intern-pass-123');
      expect(authResult.success).toBe(true);
      expect(authResult.session?.token).toBeDefined();

      // 2. Perform logout
      await apiClient.logout();

      // 3. Verify session is genuinely null
      const sessionAfterLogout = db.getActiveSession();
      expect(sessionAfterLogout).toBeNull();
    });

    it('Role separation: Intern session carries internId; Admin carries admin role', async () => {
      const email = `role-check-${Date.now()}@test.example`;
      const registration = db.registerUser('Role Check Intern', email, 'intern-pass-123', 'intern');
      const internAuth = db.authenticate(email, 'intern-pass-123');
      expect(internAuth.session?.role).toBe('intern');
      expect(internAuth.session?.internId).toBe(registration.user?.internId);

      const adminRegistration = db.registerUser('Attempted Admin', `admin-${Date.now()}@test.example`, 'securepass123', 'admin');
      expect(adminRegistration.success).toBe(false);
      expect(db.authenticate('admin@uptoskills.com', 'admin123').success).toBe(false);
    });
  });

  // ==========================================================================
  // SECTION 3: COMPREHENSIVE RAG BENCHMARK (13 CATEGORIES)
  // ==========================================================================
  describe('3. Comprehensive RAG Benchmark Testing Across 13 Categories', () => {
    // 1. About UpToSkills
    it('Category 1: About UpToSkills', () => {
      // Warm up one-time lazy retrieval indexes, then measure steady-state
      // median latency across repeated runs so parallel-suite CPU contention
      // cannot produce a flaky cold-start timing assertion.
      kdOrchestrator.querySync('About UpToSkills', [], 'public');
      const samples: number[] = [];
      let res = kdOrchestrator.querySync('About UpToSkills', [], 'public');
      for (let i = 0; i < 3; i += 1) {
        const start = performance.now();
        res = kdOrchestrator.querySync('About UpToSkills', [], 'public');
        samples.push(performance.now() - start);
      }
      samples.sort((a, b) => a - b);
      const medianLatency = samples[Math.floor(samples.length / 2)];

      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('UpToSkills');
      expect(res.answer).toContain("Let's Make Freshers Employable!");
      expect(res.citations.some(c => c.sourceUrl.includes('uptoskills.com'))).toBe(true);
      expect(medianLatency).toBeLessThan(50);
    });

    // 2. What does UpToSkills do?
    it('Category 2: What does UpToSkills do?', () => {
      const res = kdOrchestrator.querySync('What does UpToSkills do?', [], 'public');
      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('Virtual Internships');
      expect(res.answer).toContain('Colleges, Candidates, and Corporates');
    });

    // 3. About UpToSkills Interns OS
    it('Category 3: About UpToSkills Interns OS', () => {
      const res = kdOrchestrator.querySync('About UpToSkills Interns OS', [], 'interns_os');
      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('UpToSkills Interns OS');
      expect(res.answer).toContain('active interns');
    });

    // 4. Services and features
    it('Category 4: Services and features', () => {
      const res = kdOrchestrator.querySync('What are the main services and features of UpToSkills?', [], 'public');
      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('AI Mock Interview');
      expect(res.answer).toContain('AI Resume Builder');
      expect(res.answer).toContain('Skill Leagues');
    });

    // 5. Internship workflows
    it('Category 5: Internship workflows', () => {
      const res = kdOrchestrator.querySync('How does the daily check-in work?', [], 'interns_os');
      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('9:00 AM');
      expect(res.answer).toContain('10:00 AM');
    });

    // 6. Request submission
    it('Category 6: Request submission', () => {
      const res = kdOrchestrator.querySync('How do I submit a leave request?', [], 'interns_os');
      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('24 hours in advance');
      expect(res.answer).toContain('85%');
    });

    // 7. Task instructions
    it('Category 7: Task instructions', () => {
      const res = kdOrchestrator.querySync('How do I submit task proof?', [], 'interns_os');
      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('GitHub PR');
      expect(res.answer).toContain('Submit Proof');
    });

    // 8. Technical troubleshooting
    it('Category 8: Technical troubleshooting', () => {
      const res = kdOrchestrator.querySync('I am experiencing a login error on the portal', [], 'public');
      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('clear your browser cache');
      expect(res.answer).toContain('support@uptoskills.in');
    });

    // 9. Company questions
    it('Category 9: Company questions (Headquarters & Official Contact)', () => {
      const res = kdOrchestrator.querySync('Where is UpToSkills headquarters located?', [], 'public');
      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('Palam, New Delhi');
      expect(res.answer).toContain('+91-9319772294');
    });

    // 10. Questions answered by multiple documents
    it('Category 10: Questions answered by multiple documents', () => {
      const res = kdOrchestrator.querySync('Tell me about UpToSkills programs and coding arena', [], 'public');
      expect(res.grounded).toBe(true);
      expect(res.citations.length).toBeGreaterThanOrEqual(1);
    });

    // 11. Questions with no supporting information (honest fallback)
    it('Category 11: Questions with no supporting information', () => {
      const res = kdOrchestrator.querySync('What was the quarterly dividend for Q3 2021?', [], 'public');
      expect(res.grounded).toBe(false);
      expect(res.answer).toContain("I don't have verified public documentation");
      expect(res.citations[0].sourceUrl).toContain('duckduckgo.com');
      // No duplicate sentence blocks
      const sentences = res.answer.split('.').map(s => s.trim()).filter(Boolean);
      const uniqueSentences = new Set(sentences);
      expect(sentences.length).toBe(uniqueSentences.size);
    });

    // 12. Misspelled questions (Fuzzy Spelling Correction)
    it('Category 12: Misspelled questions match correct knowledge chunks', () => {
      // 1. Typos: "whut is uptoskill"
      const res1 = kdOrchestrator.querySync('whut is uptoskill', [], 'public');
      expect(res1.grounded).toBe(true);
      expect(res1.answer).toContain('UpToSkills');

      // 2. Typos: "submti task proof"
      const res2 = kdOrchestrator.querySync('how to submti task proof', [], 'interns_os');
      expect(res2.grounded).toBe(true);
      expect(res2.answer).toContain('GitHub PR');

      // 3. Typos: "leev requset"
      const res3 = kdOrchestrator.querySync('leev requset policy', [], 'interns_os');
      expect(res3.grounded).toBe(true);
      expect(res3.answer).toContain('24 hours in advance');
    });

    // 13. Follow-up questions
    it('Category 13: Follow-up conversational context tracking', () => {
      const history = [
        { id: '1', role: 'user' as const, content: 'What is UpToSkills Interns OS?', timestamp: '10:00' },
        { id: '2', role: 'assistant' as const, content: 'UpToSkills Interns OS is the dedicated operating portal for active cohort interns.', timestamp: '10:01' }
      ];

      const res = kdOrchestrator.querySync('What are its main workflows?', history, 'interns_os');
      expect(res.grounded).toBe(true);
      expect(res.answer).toContain('Task Delivery');
      expect(res.answer).toContain('Daily Check-In');
    });
  });

  // ==========================================================================
  // SECTION 4: ADMIN KNOWLEDGE BASE INGESTION PIPELINE
  // ==========================================================================
  describe('4. Admin Knowledge Base Ingestion Pipeline', () => {
    it('Dynamic document lifecycle: Upload -> Index -> Retrieve -> Citation Verification', () => {
      const docTitle = '2026 Autonomous Robotics Internship Syllabus';
      const docContent = 'The robotics cohort focuses on ROS2, Gazebo simulation, SLAM navigation, and motor kinematics.';
      const docCategory = 'internship';

      // 1. Ingest
      ragEngine.ingestDocument({
        title: docTitle,
        category: docCategory,
        audience: 'interns_os',
        content: docContent,
        tags: ['robotics', 'ros2', 'slam', 'gazebo'],
        sourceUrl: 'https://uptoskills.com/cohorts/robotics'
      });

      // 2. Query
      const matches = ragEngine.hybridSearch('robotics cohort ROS2 slam', 'interns_os');
      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].chunk.title).toBe(docTitle);
      expect(matches[0].chunk.content).toContain('Gazebo');

      // 3. Verify Audience Isolation: Querying from public must NOT leak the interns_os document
      const publicMatches = ragEngine.hybridSearch('robotics cohort ROS2 slam', 'public');
      expect(publicMatches.some(m => m.chunk.title === docTitle)).toBe(false);
    });
  });

  // ==========================================================================
  // SECTION 5: REAL 15-STEP USER JOURNEY VALIDATION
  // ==========================================================================
  describe('5. Real 15-Step End-to-End User Journey Simulation', () => {
    it('Executes the complete 15-step real user workflow without failure', async () => {
      // Step 1: Open Home & check unauthenticated state
      await apiClient.logout();
      expect(apiClient.getActiveSession()).toBeNull();

      // Step 2: Navigate to Register
      const newEmail = `user.journey.${Date.now()}@college.edu`;
      const reg = await apiClient.register('Journey User', newEmail, 'mypassword123', 'candidate');
      expect(reg.success).toBe(true);

      // Step 3: Login as candidate
      const candidateLogin = await apiClient.login(newEmail, 'mypassword123');
      expect(candidateLogin.success).toBe(true);

      // Step 4: Register and login as a distinct intern account
      const internEmail = `user.journey.intern.${Date.now()}@college.edu`;
      const internRegistration = await apiClient.register('Journey Intern', internEmail, 'internpass123', 'intern');
      expect(internRegistration.success).toBe(true);
      const internLogin = db.authenticate(internEmail, 'internpass123');
      expect(internLogin.success).toBe(true);
      expect(internLogin.session?.role).toBe('intern');

      // Step 5: Dashboard data access
      const internId = internLogin.session?.internId;
      expect(internId).toBeDefined();
      db.assignTask({
        id: `TASK-${Date.now()}`,
        internId: internId!,
        title: 'Journey task',
        description: 'Task for the journey account',
        domain: 'Testing',
        status: 'in_progress',
        deadline: '2026-12-31'
      });
      const otherIntern = db.registerUser('Other Journey Intern', `other.${Date.now()}@college.edu`, 'internpass123', 'intern');
      expect(otherIntern.user?.internId).toBeDefined();
      const otherTaskId = `TASK-OTHER-${Date.now()}`;
      db.assignTask({
        id: otherTaskId,
        internId: otherIntern.user!.internId!,
        title: 'Another intern task',
        description: 'This task belongs to another account',
        domain: 'Testing',
        status: 'pending',
        deadline: '2026-12-31'
      });
      const tasks = apiClient.getTasks();
      expect(tasks).toHaveLength(1);
      expect(apiClient.getTasks(otherIntern.user!.internId)).toHaveLength(0);
      expect(apiClient.submitTaskProof(otherTaskId, 'https://github.com/other/pr/1', 'Spoofed')).toMatchObject({ success: false });

      // Step 6: Submit task proof
      const proofResult = apiClient.submitTaskProof(tasks[0].id, 'https://github.com/journey/pr/5', 'Verified on 5 viewports.');
      expect(proofResult.success).toBe(true);
      expect(proofResult.task?.status).toBe('submitted');

      // Step 7: Submit leave request
      const req = apiClient.createRequest(internId!, 'Ignored Caller Name', 'leave', 'College Exam Dispensation', '2026-12-01', '2026-12-02');
      expect(req?.internName).toBe('Journey Intern');
      expect(apiClient.createRequest(otherIntern.user!.internId!, 'Spoofed Name', 'leave', 'Spoofed request')).toBeNull();

      // Step 8: Ask "About UpToSkills"
      const aboutRes = kdOrchestrator.querySync('About UpToSkills', [], 'public');
      expect(aboutRes.grounded).toBe(true);

      // Step 9: Ask documented Interns OS question
      const checkinRes = kdOrchestrator.querySync('What is the daily check-in window?', [], 'interns_os');
      expect(checkinRes.grounded).toBe(true);
      expect(checkinRes.answer).toContain('9:00 AM');

      // Step 10: Ask undocumented question
      const unknownRes = kdOrchestrator.querySync('What was the revenue in 2018?', [], 'public');
      expect(unknownRes.grounded).toBe(false);

      // Step 11: Toggle competition
      const compState = apiClient.toggleCompetition('comp-02');
      expect(compState).toBe(true);

      // Step 12: Verify persistence
      const updatedComps = apiClient.getCompetitions();
      const evilTrust = updatedComps.find(c => c.id === 'comp-02');
      expect(evilTrust?.registered).toBe(true);

      // Step 13: Logout
      await apiClient.logout();
      expect(apiClient.getActiveSession()).toBeNull();

      // Step 14: Protected boundary verification
      const loggedOutTasks = apiClient.getTasks('INT-GHOST-999');
      expect(loggedOutTasks.length).toBe(0);

      // Step 15: Clean finish
      expect(true).toBe(true);
    });
  });
});

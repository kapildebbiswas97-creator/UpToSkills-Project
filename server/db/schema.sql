-- ============================================================================
-- UpToSkills & UpToSkills Interns OS PostgreSQL Database Schema
-- Version: 2.4.0 Production Specification
-- Target Engine: PostgreSQL 14+ / Supabase / Neon / CockroachDB
-- ============================================================================

-- Extensions (UUID generation)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'candidate' CHECK (role IN ('candidate', 'intern', 'team_lead', 'admin', 'corporate', 'campus', 'guest')),
    avatar VARCHAR(512),
    coins INTEGER NOT NULL DEFAULT 20,
    xp INTEGER NOT NULL DEFAULT 100,
    profile_progress INTEGER NOT NULL DEFAULT 15,
    intern_id VARCHAR(64),
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    email_verified_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_intern_id ON users(intern_id);

-- 2. User Sessions & Auth Tokens
CREATE TABLE IF NOT EXISTS sessions (
    token VARCHAR(128) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(32) NOT NULL,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    avatar VARCHAR(512),
    intern_id VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- 3. Intern Tasks & Proof Submissions
CREATE TABLE IF NOT EXISTS tasks (
    id VARCHAR(64) PRIMARY KEY,
    intern_id VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    domain VARCHAR(128) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'submitted', 'approved', 'rejected')),
    deadline DATE NOT NULL,
    proof_url VARCHAR(512),
    proof_notes TEXT,
    rating NUMERIC(3, 1),
    feedback TEXT,
    submitted_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tasks_intern_id ON tasks(intern_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);

-- 4. Intern Requests & Leaves
CREATE TABLE IF NOT EXISTS requests (
    id VARCHAR(64) PRIMARY KEY,
    intern_id VARCHAR(64) NOT NULL,
    intern_name VARCHAR(255) NOT NULL,
    type VARCHAR(32) NOT NULL CHECK (type IN ('leave', 'dispensation', 'escalation', 'technical')),
    reason TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    start_date DATE,
    end_date DATE,
    submitted_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    reviewed_at TIMESTAMP WITH TIME ZONE,
    reviewed_by VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_requests_intern_id ON requests(intern_id);
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);

-- 5. Competitions & Hackathons
CREATE TABLE IF NOT EXISTS competitions (
    id VARCHAR(64) PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    type VARCHAR(32) NOT NULL CHECK (type IN ('Hackathon', 'CTF', 'Coding', 'Design')),
    mode VARCHAR(32) NOT NULL CHECK (mode IN ('Online', 'Offline', 'Hybrid')),
    date VARCHAR(64) NOT NULL,
    registered BOOLEAN NOT NULL DEFAULT FALSE,
    banner_url VARCHAR(512),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 6. Knowledge Documents (Admin Dynamic Ingestion)
CREATE TABLE IF NOT EXISTS knowledge_documents (
    id VARCHAR(64) PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    category VARCHAR(64) NOT NULL,
    audience VARCHAR(32) NOT NULL CHECK (audience IN ('public', 'interns_os', 'shared', 'admin')),
    content TEXT NOT NULL,
    tags TEXT[] NOT NULL DEFAULT '{}',
    source_url VARCHAR(512) NOT NULL DEFAULT 'https://uptoskills.com',
    is_custom BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_knowledge_audience ON knowledge_documents(audience);
CREATE INDEX IF NOT EXISTS idx_knowledge_category ON knowledge_documents(category);

-- 7. Password reset and email verification tokens
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token VARCHAR(128) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires_at ON password_reset_tokens(expires_at);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
    token VARCHAR(128) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_user_id ON email_verification_tokens(user_id);

-- 8. Certificates (public verification registry)
CREATE TABLE IF NOT EXISTS certificates (
    token VARCHAR(128) PRIMARY KEY,
    certificate_number VARCHAR(128) NOT NULL,
    student_name VARCHAR(255) NOT NULL,
    domain VARCHAR(255) NOT NULL DEFAULT 'Technology Cohort',
    role VARCHAR(64) NOT NULL DEFAULT 'Intern',
    issue_date VARCHAR(64),
    grade VARCHAR(64) NOT NULL DEFAULT 'Verified',
    cohort VARCHAR(255),
    issuer VARCHAR(255) NOT NULL DEFAULT 'UpToSkills Certification Board',
    status VARCHAR(32) NOT NULL DEFAULT 'VERIFIED',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_certificates_number ON certificates(certificate_number);

-- 9. Job applications and general inquiries
CREATE TABLE IF NOT EXISTS job_applications (
    id VARCHAR(64) PRIMARY KEY,
    job_id VARCHAR(128) NOT NULL,
    user_id VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    note TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'submitted',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_job_applications_job_id ON job_applications(job_id);
CREATE INDEX IF NOT EXISTS idx_job_applications_email ON job_applications(email);

CREATE TABLE IF NOT EXISTS inquiries (
    id VARCHAR(64) PRIMARY KEY,
    kind VARCHAR(64) NOT NULL,
    user_id VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
    name VARCHAR(255),
    email VARCHAR(255),
    organization VARCHAR(255),
    message TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(32) NOT NULL DEFAULT 'received',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_inquiries_kind ON inquiries(kind);
CREATE INDEX IF NOT EXISTS idx_inquiries_created_at ON inquiries(created_at);

-- Assistant documents store extracted text only (not original upload bytes).
-- Every read/delete is scoped by owner_id and the private assistant scope.
CREATE TABLE IF NOT EXISTS assistant_documents (
    id VARCHAR(64) PRIMARY KEY,
    owner_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assistant_scope VARCHAR(16) NOT NULL CHECK (assistant_scope IN ('public', 'interns_os')),
    original_name VARCHAR(180) NOT NULL,
    mime_type VARCHAR(160) NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 8388608),
    extracted_text TEXT NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL CHECK (status IN ('processing', 'ready', 'failed')),
    error_code VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_assistant_documents_owner_scope ON assistant_documents(owner_id, assistant_scope, created_at DESC);

CREATE TABLE IF NOT EXISTS assistant_conversations (
    id VARCHAR(100) PRIMARY KEY,
    owner_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assistant_scope VARCHAR(16) NOT NULL CHECK (assistant_scope IN ('public', 'interns_os')),
    title VARCHAR(200) NOT NULL,
    messages JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_assistant_conversations_owner_scope ON assistant_conversations(owner_id, assistant_scope, updated_at DESC);

CREATE TABLE IF NOT EXISTS agent_runs (
    id VARCHAR(100) PRIMARY KEY,
    owner_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assistant_scope VARCHAR(16) NOT NULL CHECK (assistant_scope IN ('public', 'interns_os')),
    objective TEXT NOT NULL,
    status VARCHAR(24) NOT NULL CHECK (status IN ('planned', 'running', 'approval_required', 'completed', 'failed', 'cancelled')),
    plan JSONB NOT NULL DEFAULT '[]'::jsonb,
    journal JSONB NOT NULL DEFAULT '[]'::jsonb,
    result JSONB,
    error_code VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_agent_runs_owner_scope ON agent_runs(owner_id, assistant_scope, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_approval_requests (
    id VARCHAR(100) PRIMARY KEY,
    run_id VARCHAR(100) NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
    owner_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tool_name VARCHAR(100) NOT NULL,
    arguments JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(16) NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
    payload_hash VARCHAR(64) NOT NULL,
    decided_by VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    decided_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE agent_approval_requests ADD COLUMN IF NOT EXISTS payload_hash VARCHAR(64);
ALTER TABLE agent_approval_requests ADD COLUMN IF NOT EXISTS decided_by VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL;
UPDATE agent_approval_requests SET payload_hash = 'legacy-invalid' WHERE payload_hash IS NULL;
ALTER TABLE agent_approval_requests ALTER COLUMN payload_hash SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_agent_approvals_owner_status ON agent_approval_requests(owner_id, status, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_approvals_run_tool_unique ON agent_approval_requests(run_id, tool_name);

-- Demo/prototype account purge removed from automatic migrations for production safety.
-- If a development database must be reset, use the documented manual procedure in
-- DATABASE_HANDOVER.md instead of running destructive statements automatically.

INSERT INTO competitions (id, title, type, mode, date, registered)
VALUES
    ('comp-01', 'CODEFEST 2026 National Hackathon', 'Hackathon', 'Online', 'Dec 15, 2026', false),
    ('comp-02', 'Evil Trust CTF Security Challenge', 'CTF', 'Online', 'Oct 24, 2026', false),
    ('comp-03', 'Startupthon 2.0 Venture Pitch', 'Coding', 'Hybrid', 'Jan 10, 2027', false)
ON CONFLICT (id) DO NOTHING;

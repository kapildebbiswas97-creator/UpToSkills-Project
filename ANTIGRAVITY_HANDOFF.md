# UpToSkills — Antigravity & Team Handoff

## Purpose

Practical handoff for the UpToSkills frontend and AI assistant work in this repository. Intended for the project team and anyone continuing work with Antigravity, Codex, or another coding agent.

## Repository and deployment facts

- Repository: https://github.com/kapildebbiswas97-creator/UpToSkills-Project
- Current deployment source branch: `kapil/final-ui-fixes`
- Deployment source commit: `31a5c0a5762ac9bc0832d378ba1d60d0963c1a9e`
- Vercel project: `uptoskills-recreation`
- Preview URL: https://uptoskills-recreation-csheros07.vercel.app/
- Vercel inspector: https://vercel.com/kapildeb biswas97-creators-projects/uptoskills-recreation/F4JCSstoAs18V3cm9ZHp33hEnr2d

**Important:** the preview build is READY, but it is not the production deployment. Do not tell teammates that the production domain has been updated until the deployment is explicitly promoted and the production URL is tested. The project was previously linked to a different Git repository in Vercel; confirm the Git integration before assuming future pushes from this repository will automatically deploy to the same Vercel project.

## Local development (Windows PowerShell)

Requirements: Node.js 22.13 or newer and npm.

```powershell
npm install
Copy-Item .env.example .env  # optional; do not overwrite an existing .env
npm run dev
```

Frontend runs on the Vite development port (normally http://localhost:3000).

For the local API, open a second PowerShell terminal:

```powershell
npm run server
```

The API normally runs at http://localhost:5000. Vite proxies /api requests to it. Without PostgreSQL or provider credentials, the API intentionally reports offline/local fallback states; this is not evidence that production persistence or hosted AI providers are configured.

Build and verification:

```powershell
npm run typecheck
npm run typecheck:server
npm run test:all
npm run build:frontend
```

The verification snapshot in `TESTING_REPORT.md` reports 247 unit/integration tests, 105 UI browser-audit checks, and 92 voice browser-audit checks passed. Browser audits mock API endpoints and speech APIs; they do not prove live backend, real microphone, real speech-provider, or production authentication behavior. Re-run checks after code changes and update the report with actual results.

## UI acceptance requirements

Preserve existing working routes, authentication flows, assistant behavior, responsive layouts, and existing features. Do not remove functionality to make a visual test pass.

- Keep both dark and light themes readable, including logo, text, controls, assistant surfaces, and full-screen workspace.
- Keep the UpToSkills full-page textured/hero treatment and prominent branded background treatment intact where implemented.
- Keep the mascot inside the opened/expanded chat exactly as it is. Do not add or change shadows/effects inside the expanded chat.
- Mascot visual enhancements and first-time chatbot-identification cues belong only on the homepage/minimized launcher, in both themes.
- Preserve the assistant launcher and its existing movable/responsive positioning behavior.
- Do not reintroduce removed Refresh or Hover controls.
- Do not replace real flows with demo-only, hard-coded, or simulated success states. If a backend dependency is missing, show a truthful unavailable/error state and document the dependency.
- Test desktop and mobile widths, dark and light themes, homepage, expanded assistant, and important routes.

## Antigravity continuation prompt

Paste this into Antigravity when continuing the project:

> Work only in the personal repository `kapildebbiswas97-creator/UpToSkills-Project` and the agreed working branch. First inspect Git status, branch, latest commit, README, ANTIGRAVITY_HANDOFF.md, DEPLOYMENT.md, TESTING_REPORT.md, and KNOWN_ISSUES.md. Do not assume earlier reports describe current code without re-running checks.
>
> Preserve all existing features, routes, authentication, backend contracts, and user data. Do not make cosmetic-only changes that break functionality or create fake/demo success behavior. Keep dark and light modes fully readable. Preserve the full-page UpToSkills textured hero/background. The mascot inside expanded chat must remain visually unchanged; launcher-only mascot cues must remain limited to the homepage/minimized launcher in both themes. Do not reintroduce Refresh or Hover controls.
>
> Before editing, identify the exact issue and affected files. Make the smallest safe change. Run frontend and server typechecks, all tests, and the production frontend build. Run browser audits where local Chrome is available. Report exact commands, results, skipped checks, and external service dependencies. Never claim real microphone, hosted AI, database, authentication, or production behavior was tested if it was mocked or unavailable.
>
> Do not deploy to production, change Vercel project settings, rotate secrets, or modify environment variables without explicit owner approval. If you create a preview deployment, record its exact URL, commit SHA, branch, and READY/failed state. Do not call a preview production.

## Before production promotion

1. Open the preview URL and visually check the homepage, full-screen experience, expanded assistant, launcher, dark mode, light mode, mobile layout, and important routes.
2. Check browser console/network errors and verify API requests against the intended backend.
3. Check that production backend health, auth, AI, CORS, database, and speech configuration are working wherever required. A successful static frontend build does not establish backend readiness.
4. Confirm the intended Git repository is connected to the existing Vercel project if automatic deployments are expected.
5. Promote only after owner approval. After promotion, test the actual production domain and record deployment ID, commit SHA, timestamp, and smoke-test results in this document and DEPLOYMENT.md.

## Current limitations to communicate

- The Vercel preview deployment is READY; it has not been promoted to production.
- Older deployment/testing documentation contains historical status snapshots. Check the current deployment directly before relying on older production observations.
- The test suite and browser audits include mocks. See TESTING_REPORT.md and KNOWN_ISSUES.md for exact boundaries.
- Do not share secrets, API keys, .env files, access tokens, or private user data in prompts, screenshots, issues, or commits.

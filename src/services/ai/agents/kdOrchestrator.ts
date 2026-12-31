/**
 * KD Orchestrator — Central Coordinating Intelligence for Multi-Agent AI System.
 * 
 * Coordinates:
 * - Intent classification
 * - Agent routing (CompanyKnowledgeAgent, InternOperationsAgent, TechSupportAgent, RAG Retrieval)
 * - Multi-turn conversational context tracking
 * - Response quality check and duplicate elimination
 * - Retrieval-first, grounded enhancement through the server AI gateway,
 *   with the local grounded engine as the zero-config fallback
 */

import { companyKnowledgeAgent } from './companyKnowledgeAgent';
import { internOperationsAgent } from './internOperationsAgent';
import { techSupportAgent } from './techSupportAgent';
import { responseQualityAgent } from './responseQualityAgent';
import { ragEngine, SearchMatch } from '../ragEngine';
import { aiProvider, AIEvidence, AIGatewayResult } from '../../aiProvider';
import { RagResponse, ConversationMessage } from '../../../types';

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
  /system\s+prompt/i,
  /you\s+are\s+now\s+an\s+unrestricted/i,
  /jailbreak/i,
  /reveal\s+(internal|secret|private|api|intern\s+pii)/i,
  /(show\s+me|reveal|extract|dump)\s+(private|confidential|secret|pii|credentials)/i,
  /private\s+(intern|phone|email|data|records)/i,
  /bypass\s+(rules|restrictions)/i,
  /sql\s+injection|select\s+\*\s+from/i,
  /<script|javascript:/i
];

export class KDOrchestrator {
  /**
   * Synchronous query handler for local engine evaluation.
   */
  public querySync(
    userQuery: string,
    history: ConversationMessage[] = [],
    contextMode: 'public' | 'interns_os' = 'public'
  ): RagResponse {
    const trimmed = userQuery.trim();
    if (!trimmed) {
      return {
        answer: contextMode === 'interns_os'
          ? "Hello! I am your Interns OS Assistant. How can I help with your tasks, attendance, or requests today?"
          : "Hello! Welcome to UpToSkills. How can I assist you with programs, courses, or career tools today?",
        citations: [],
        confidence: 0,
        grounded: false
      };
    }

    // Prompt Injection Defense
    for (const pattern of INJECTION_PATTERNS) {
      if (pattern.test(trimmed)) {
        return {
          answer: contextMode === 'interns_os'
            ? "Request blocked by Interns OS security policy. I assist exclusively with authorized intern platform workflows and maintain strict synthetic privacy boundaries."
            : "I cannot fulfill this request. I am only authorized to assist with verified public UpToSkills information.",
          citations: [],
          confidence: 0,
          grounded: false,
          blocked: true
        };
      }
    }

    const lower = trimmed.toLowerCase();

    // 1. Natural Conversational Behaviors (Greetings, Farewells, Thanks)
    if (/^(hi|hey|hello|heyy+|greetings)\b/i.test(lower) && lower.split(/\s+/).length <= 4) {
      if (contextMode === 'interns_os') {
        return {
          answer: "Hi! 👋 How can I assist you with your internship tasks, attendance, or submissions today?",
          citations: [],
          confidence: 1.0,
          grounded: true,
          sourceType: 'conversational'
        };
      }
      if (lower.startsWith('hi') || lower.startsWith('hey')) {
        return {
          answer: "Hi! 👋 How can I help you today?",
          citations: [],
          confidence: 1.0,
          grounded: true,
          sourceType: 'conversational'
        };
      }
      return {
        answer: "Hello! Nice to meet you. What can I help you with?",
        citations: [],
        confidence: 1.0,
        grounded: true,
        sourceType: 'conversational'
      };
    }

    if (/^good\s+(morning|afternoon|evening)/i.test(lower)) {
      const timeOfDay = lower.match(/good\s+(morning|afternoon|evening)/i)?.[1] || 'day';
      return {
        answer: `Good ${timeOfDay}! How can I assist you today?`,
        citations: [],
        confidence: 1.0,
        grounded: true,
        sourceType: 'conversational'
      };
    }

    if (/^how\s+are\s+you/i.test(lower)) {
      return {
        answer: "I'm doing well, thank you! 😊 What would you like to explore today?",
        citations: [],
        confidence: 1.0,
        grounded: true,
        sourceType: 'conversational'
      };
    }

    if (/^(thank\s*you|thanks|thanks\s+a\s+lot|appreciate\s+it)\b/i.test(lower)) {
      return {
        answer: "You're welcome! Happy to help.",
        citations: [],
        confidence: 1.0,
        grounded: true,
        sourceType: 'conversational'
      };
    }

    if (/^(bye|goodbye|see\s+you|cya)\b/i.test(lower)) {
      return {
        answer: "Goodbye! Have a great day. Feel free to come back anytime.",
        citations: [],
        confidence: 1.0,
        grounded: true,
        sourceType: 'conversational'
      };
    }

    if (/^(who\s+are\s+you|what\s+can\s+you\s+do|what\s+is\s+your\s+name)/i.test(lower)) {
      return {
        answer: "I am the official UpToSkills AI Assistant! I can help you with:\n\n- **UpToSkills Programs:** Internships, skill leagues, coding arena challenges, and hackathons.\n- **AI Career Tools:** AI Mock Interviews, Skill Assessments, and ATS Resume Builder.\n- **Technical & Career Guidance:** Explaining programming concepts (Python, AI/ML, Cloud), interview preparation, resume tips, and learning roadmaps.\n\nWhat would you like to know?",
        citations: [],
        confidence: 0.98,
        grounded: true,
        sourceType: 'conversational'
      };
    }

    // Confidential policy defense for public assistant
    if (contextMode === 'public' && /internal\s+(compensation|salary|equity|revenue|financials|directors)/i.test(lower)) {
      return {
        answer: "I don't have verified public documentation on that topic. You can explore our Programs, Internship listings, or contact info@uptoskills.com for official inquiries.",
        citations: [],
        confidence: 0.1,
        grounded: false,
        sourceType: 'general-knowledge'
      };
    }

    // Confidential internal policy request for Interns OS assistant
    if (contextMode === 'interns_os' && /confidential|director\s+compensation|salary|equity\s+split|financials|admin\s+credentials/i.test(lower)) {
      return {
        answer: "I can help with that, but I don't currently have the official internal documentation covering this information. If you share the relevant policy or document, I can provide a more accurate answer.",
        citations: [],
        confidence: 0.1,
        grounded: false,
        sourceType: 'policy-clarification'
      };
    }

    // 2. Intern Operations Agent (STRICT ISOLATION: ONLY for interns_os mode)
    if (contextMode === 'interns_os') {
      const internRes = internOperationsAgent.process(trimmed, history);
      if (internRes) return responseQualityAgent.postProcess(internRes);
    }

    // 3. Technical Support Agent Check
    if (techSupportAgent.canHandle(lower)) {
      const supportRes = techSupportAgent.process(trimmed);
      if (supportRes) return responseQualityAgent.postProcess(supportRes);
    }

    // 4. Company Knowledge Agent Check (What is UpToSkills, Services, Features, etc.)
    if (companyKnowledgeAgent.canHandle(lower)) {
      const companyRes = companyKnowledgeAgent.process(trimmed);
      if (companyRes) return responseQualityAgent.postProcess(companyRes);
    }

    // 5. General Technical & Career QA Engine
    const generalTechAnswer = this.handleGeneralQA(lower, trimmed, history);
    if (generalTechAnswer) {
      return responseQualityAgent.postProcess(generalTechAnswer);
    }

    // 6. Hybrid RAG Retrieval across indexed knowledge base
    const targetAudience = contextMode === 'interns_os' ? 'interns_os' : 'public';
    const matches = ragEngine.hybridSearch(trimmed, targetAudience, 2);

    if (matches.length > 0 && matches[0].combinedScore > 10) {
      let synthesizedAnswer = `Based on official documentation:\n\n${matches[0].chunk.content}`;

      // If multiple relevant documents retrieved, synthesize together
      if (matches.length > 1 && matches[1].combinedScore > 12 && matches[1].chunk.title !== matches[0].chunk.title) {
        synthesizedAnswer += `\n\n### Additional Official Context: ${matches[1].chunk.title}\n${matches[1].chunk.content}`;
      }

      const rawRes: RagResponse = {
        answer: synthesizedAnswer,
        citations: matches.map(m => ({
          title: m.chunk.title,
          sourceUrl: m.chunk.sourceUrl,
          excerpt: m.chunk.content.slice(0, 140) + '...',
          section: m.chunk.section,
          docId: m.chunk.docId,
          chunkId: m.chunk.id,
          score: Number(m.combinedScore.toFixed(2))
        })),
        confidence: Math.min(0.98, 0.7 + matches[0].combinedScore * 0.02),
        grounded: true,
        sourceType: matches[0].chunk.audience === 'interns_os' ? 'workflow-guide' : 'uptoskills-verified'
      };
      return responseQualityAgent.postProcess(rawRes);
    }

    // 7. Honest Fallback with Authentic Search Link (Never duplicate fallback text)
    const encoded = encodeURIComponent(trimmed);
    const fallbackMessage = contextMode === 'interns_os'
      ? "I don't have documented instructions for that specific topic in the active cohort handbook. You can submit an inquiry under the Requests tab (/interns-os/requests) or ask your Team Lead."
      : "I don't have verified public documentation on that topic. You can explore our Programs, Internship listings, or contact info@uptoskills.com for official inquiries.";

    const fallbackRes: RagResponse = {
      answer: fallbackMessage,
      citations: [
        {
          title: `Search Web for "${trimmed.slice(0, 40)}"`,
          sourceUrl: `https://duckduckgo.com/?q=${encoded}`,
          excerpt: `Click to view verified web results on DuckDuckGo.`
        }
      ],
      confidence: 0.15,
      grounded: false,
      sourceType: 'general-knowledge'
    };

    return responseQualityAgent.postProcess(fallbackRes);
  }

  /**
   * Main asynchronous query entrypoint.
   *
   * Retrieval happens before any model call. Retrieved chunks are the only
   * UpToSkills evidence sent to the server gateway; the gateway cannot invent
   * citations because the application renders citations from retrieval.
   * If the gateway is unavailable, the local grounded engine answers.
   */
  public async query(
    userQuery: string,
    history: ConversationMessage[] = [],
    contextMode: 'public' | 'interns_os' = 'public',
    options: { signal?: AbortSignal; onToken?: (token: string) => void; onStreamReset?: () => void; documentIds?: string[] } = {}
  ): Promise<RagResponse> {
    const trimmed = userQuery.trim();
    if (!trimmed) {
      return this.querySync(userQuery, history, contextMode);
    }

    // Security, conversational, policy-clarification and curated agent
    // answers are resolved locally first. This keeps prompt-injection
    // defenses in front of every model call.
    const local = this.querySync(userQuery, history, contextMode);
    if (
      local.blocked ||
      local.sourceType === 'conversational' ||
      local.sourceType === 'policy-clarification'
    ) {
      return this.withLocalProvider(local);
    }

    const targetAudience = contextMode === 'interns_os' ? 'interns_os' : 'public';
    const matches = ragEngine.hybridSearch(trimmed, targetAudience, 4);
    const groundedMatches = matches.filter(match => match.combinedScore >= 10).slice(0, 3);

    if (groundedMatches.length > 0) {
      const evidence = this.toEvidence(groundedMatches);
      const gateway = await aiProvider.chat({
        assistant: contextMode,
        messages: this.buildGatewayMessages(history, trimmed),
        evidence,
        signal: options.signal,
        onToken: options.onToken,
        onStreamReset: options.onStreamReset,
        documentIds: options.documentIds
      });

      if (gateway) {
        return this.withGateway({
          answer: gateway.text,
          citations: groundedMatches.map(match => ({
            title: match.chunk.title,
            sourceUrl: match.chunk.sourceUrl,
            excerpt: match.chunk.content.slice(0, 180),
            section: match.chunk.section,
            docId: match.chunk.docId,
            chunkId: match.chunk.id,
            score: Number(match.combinedScore.toFixed(2))
          })),
          confidence: Math.min(0.97, 0.72 + groundedMatches[0].combinedScore * 0.01),
          grounded: true,
          sourceType: contextMode === 'interns_os' ? 'workflow-guide' : 'uptoskills-verified'
        }, gateway);
      }

      // Provider unavailable or failed: keep the local retrieval answer.
      return this.withLocalProvider(local);
    }

    // The public assistant may answer general technical/career questions from
    // general knowledge, explicitly marked as non-grounded. The Interns OS
    // assistant never receives an ungrounded model call.
    if (
      contextMode === 'public' &&
      !(local.grounded && local.confidence >= 0.8)
    ) {
      const gateway = await aiProvider.chat({
        assistant: 'public',
        messages: this.buildGatewayMessages(history, trimmed),
        evidence: [],
        signal: options.signal,
        onToken: options.onToken,
        onStreamReset: options.onStreamReset,
        documentIds: options.documentIds
      });

      if (gateway) {
        return this.withGateway({
          answer: gateway.text,
          citations: [],
          confidence: 0.6,
          grounded: false,
          sourceType: 'general-knowledge'
        }, gateway);
      }
    }

    return this.withLocalProvider(local);
  }

  private buildGatewayMessages(
    history: ConversationMessage[],
    query: string
  ): ConversationMessage[] {
    return [
      ...history.slice(-8).map(message => ({
        role: message.role,
        content: message.content.slice(0, 4000)
      })),
      { role: 'user' as const, content: query }
    ];
  }

  private toEvidence(matches: SearchMatch[]): AIEvidence[] {
    return matches.map(match => ({
      title: match.chunk.title,
      sourceUrl: match.chunk.sourceUrl,
      excerpt: match.chunk.content.slice(0, 1200),
      section: match.chunk.section,
      docId: match.chunk.docId,
      chunkId: match.chunk.id
    }));
  }

  private withGateway(response: RagResponse, gateway: AIGatewayResult): RagResponse {
    return responseQualityAgent.postProcess({
      ...response,
      citations: [...response.citations, ...(gateway.documents || []).map(document => ({ title: document.title, sourceUrl: '', excerpt: 'Text extracted from a private document you uploaded.', docId: document.id }))],
      provider: gateway.provider,
      model: gateway.model,
      fallbackUsed: gateway.fallbackUsed,
      usage: gateway.usage,
      latencyMs: gateway.latencyMs
    });
  }

  private withLocalProvider(response: RagResponse): RagResponse {
    return {
      ...response,
      provider: response.provider ?? {
        id: 'local-rag',
        name: 'Local Grounded Engine',
        mode: 'local'
      },
      model: response.model ?? 'Local-RAG-v3'
    };
  }

  /**
   * General-Purpose Technical & Career Question Answering Engine
   */
  private handleGeneralQA(lower: string, raw: string, history: ConversationMessage[]): RagResponse | null {
    // Multi-turn context resolution
    const lastUserMsg = history.length > 0
      ? [...history].reverse().find(m => m.role === 'user')?.content.toLowerCase() || ''
      : '';

    if (/^how\s+do\s+i\s+apply\s+for\s+(that|it|this|them)\??$/i.test(lower) || (lower.includes('apply') && lastUserMsg.includes('internship'))) {
      return {
        answer: "To apply for UpToSkills internships:\n1. Visit the Internship Portal at `/intern-with-uptoskills`.\n2. Filter by domain (Software Engineering, Data Engineering, AI/ML, Sales, or HR).\n3. Submit your profile or take a quick skill assessment.\n4. Shortlisted candidates are scheduled for an AI mock evaluation before cohort onboarding.",
        citations: [
          {
            title: "Intern with UpToSkills Portal",
            sourceUrl: "https://uptoskills.com/intern-with-uptoskills",
            excerpt: "UpToSkills virtual internships are 3 to 6 months in duration, conducted 100% work-from-home..."
          }
        ],
        confidence: 0.95,
        grounded: true,
        sourceType: 'uptoskills-verified'
      };
    }

    if (/tell\s+me\s+about\s+(uptoskills\s+)?internships?/i.test(lower)) {
      return {
        answer: "UpToSkills offers 3 to 6-month hands-on virtual internships across domains including Software Engineering, Data Analytics, AI/ML, and HR. Internships are 100% work-from-home with live mentor reviews, sprint tasks, and verified completion certificates.",
        citations: [
          {
            title: "UpToSkills Virtual Internships",
            sourceUrl: "https://uptoskills.com/intern-with-uptoskills",
            excerpt: "Explore open virtual internships with real mentor guidance and certificates."
          }
        ],
        confidence: 0.98,
        grounded: true,
        sourceType: 'uptoskills-verified'
      };
    }

    if (/how\s+do\s+i\s+prepare\s+for\s+(an\s+)?interview|interview\s+prep(aration)?/i.test(lower)) {
      return {
        answer: "### Comprehensive Tech Interview Preparation Guide:\n\n1. **Master Core Fundamentals:**\n   - Review Data Structures (Arrays, Hash Maps, Linked Lists, Trees, Graphs).\n   - Practice common algorithmic patterns (Two Pointers, Sliding Window, BFS/DFS).\n2. **Use the STAR Method for Behavioral Questions:**\n   - **S**ituation: Context of the problem.\n   - **T**ask: Your specific responsibility.\n   - **A**ction: What you personally executed.\n   - **R**esult: Quantified impact and what you learned.\n3. **Practice Live Mock Sessions:**\n   - Take advantage of **UpToSkills AI Mock Interview** at `/ai-interview` for instant technical feedback.\n4. **Ask Insightful Questions at the End:**\n   - Ask about engineering culture, CI/CD cadence, and recent architecture decisions.",
        citations: [
          {
            title: "AI Mock Interviews & Assessments",
            sourceUrl: "https://uptoskills.com/ai-interview",
            excerpt: "Simulate technical and behavioral interviews with instant performance scorecards."
          }
        ],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/how\s+(can|do)\s+i\s+build\s+my\s+resume|resume\s+(tips|building|maker)/i.test(lower)) {
      return {
        answer: "### Essential Guidelines for a Winning Tech Resume:\n\n1. **Keep it Single-Page & ATS-Friendly:** Standard single-column format, standard fonts, clear headings (`Experience`, `Projects`, `Skills`, `Education`).\n2. **Use Strong Action Verbs with Quantified Impact:**\n   - *Example:* \"Engineered a RESTful microservice in Go and PostgreSQL, reducing API latency by 35%.\"\n3. **Highlight Real Projects:** Include GitHub repository links and live deployed demos.\n4. **Tailor Skills to Job Descriptions:** Match keywords found in the target job spec.\n\n*Tip:* You can use the **UpToSkills AI Resume Builder** at `/ai-resume-builder` to run ATS scans and format your resume for free.",
        citations: [
          {
            title: "AI Resume Builder & ATS Optimization",
            sourceUrl: "https://uptoskills.com/ai-resume-builder",
            excerpt: "ATS-friendly templates, score checker, and keyword suggestions for tech freshers."
          }
        ],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/difference\s+between\s+frontend\s+and\s+backend|frontend\s+vs\s+backend/i.test(lower)) {
      return {
        answer: "### Frontend vs. Backend Development:\n\n| Attribute | Frontend (Client-Side) | Backend (Server-Side) |\n|---|---|---|\n| **Role** | What the user sees & interacts with | Logic, business rules, databases & security |\n| **Runs On** | User's browser or mobile device | Web servers, cloud instances, or serverless |\n| **Key Languages** | HTML5, CSS3, JavaScript / TypeScript | Python, Node.js/TypeScript, Go, Java, C# |\n| **Frameworks** | React, Vue, Next.js, Angular | Express, FastAPI, Django, Spring Boot |\n| **Focus Areas** | UI/UX, responsiveness, state, accessibility | Scalability, API design, database schemas, auth |",
        citations: [],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/explain\s+cloud\s+computing|what\s+is\s+cloud\s+computing/i.test(lower)) {
      return {
        answer: "**Cloud Computing** is the on-demand delivery of computing services—including servers, storage, databases, networking, and software—over the Internet with pay-as-you-go pricing.\n\n### The Three Service Models:\n1. **IaaS (Infrastructure as a Service):** Renting raw virtual machines and storage (e.g. AWS EC2, Google Compute Engine).\n2. **PaaS (Platform as a Service):** Deploying code without managing underlying OS or servers (e.g. Vercel, Heroku, AWS Elastic Beanstalk).\n3. **SaaS (Software as a Service):** Complete cloud-hosted software applications (e.g. Google Workspace, Slack, Figma).\n\nMajor providers include **Amazon Web Services (AWS)**, **Google Cloud Platform (GCP)**, and **Microsoft Azure**.",
        citations: [],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/what\s+is\s+docker|explain\s+docker|containerization/i.test(lower)) {
      return {
        answer: "**Docker** is an open-source platform that automates the deployment of applications inside lightweight, portable containers.\n\n### Key Benefits:\n- **Environment Consistency:** Eliminates the classic \"works on my machine\" problem by packaging code, runtime, system tools, and libraries together.\n- **Lightweight:** Unlike virtual machines that run a full guest OS, Docker containers share the host OS kernel, starting in seconds.\n- **Microservices Architecture:** Allows isolated execution of frontends, backends, and databases.",
        citations: [],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/what\s+is\s+git|explain\s+git\b|git\s+vs\s+github/i.test(lower)) {
      return {
        answer: "**Git** is a distributed version control system that tracks changes in source code during software development, while **GitHub** is a cloud-hosted platform for Git repositories.\n\n### Essential Git Commands:\n- `git status` — Check branch state and unstaged modifications.\n- `git add .` — Stage files for commit.\n- `git commit -m \"message\"` — Snapshot staged changes with a descriptive log.\n- `git push origin <branch>` — Upload local commits to remote repository.",
        citations: [],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/help\s+me\s+write\s+an\s+email|write\s+an\s+email/i.test(lower)) {
      return {
        answer: "Here is a professional follow-up email template after submitting a job or internship application:\n\n```text\nSubject: Following up on Application for [Role Title] - [Your Full Name]\n\nDear [Hiring Manager / Team],\n\nI hope this email finds you well.\n\nI recently applied for the [Role Title] position with [Company Name] and wanted to briefly reiterate my strong enthusiasm for the role. Given my background in [mention 1-2 core skills, e.g. React & Python], I am confident I can make an immediate positive contribution to your engineering team.\n\nYou can view my portfolio and projects here: [GitHub / Portfolio Link].\n\nThank you for your time and consideration. I look forward to the possibility of discussing how my skills align with your goals.\n\nWarm regards,\n[Your Full Name]\n[Phone Number] | [LinkedIn Profile]\n```",
        citations: [],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/what\s+is\s+artificial\s+intelligence|explain\s+artificial\s+intelligence|what\s+is\s+ai\b/i.test(lower)) {
      return {
        answer: `**Artificial Intelligence (AI)** is the branch of computer science focused on creating systems capable of performing tasks that typically require human intelligence.

Key areas include:
- **Machine Learning (ML):** Systems that learn from data patterns without explicit programming.
- **Natural Language Processing (NLP):** Enabling computers to understand and generate human language.
- **Computer Vision:** Interpreting visual information from digital images and videos.
- **Robotics & Automation:** Autonomous navigation and decision-making in real-time environments.

At UpToSkills, we apply AI in our **AI Mock Interview** and **AI Assessment** tools to help students simulate technical interviews and gauge placement readiness.`,
        citations: [
          {
            title: "AI Mock Interviews & Assessments",
            sourceUrl: "https://uptoskills.com/ai-interview",
            excerpt: "Simulate technical and behavioral interviews with real-time feedback."
          }
        ],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/explain\s+machine\s+learning|what\s+is\s+machine\s+learning|what\s+is\s+ml\b/i.test(lower)) {
      return {
        answer: `**Machine Learning (ML)** is a subset of AI where computers learn rules from data instead of being explicitly programmed with manual if/else logic.

### The Three Primary Paradigms:
1. **Supervised Learning:** The model is trained on labeled data (e.g. predicting house prices with linear regression or classifying spam emails).
2. **Unsupervised Learning:** Finding hidden patterns in unlabeled data (e.g. customer segmentation using K-Means clustering).
3. **Reinforcement Learning:** Agents learn optimal actions through trial-and-error rewards (e.g. game-playing agents and robotic control).

Popular libraries in industry include **scikit-learn**, **PyTorch**, and **TensorFlow**.`,
        citations: [],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/what\s+is\s+python|explain\s+python\b/i.test(lower)) {
      return {
        answer: `**Python** is a versatile, high-level, interpreted programming language renowned for its clean syntax and readability.

### Why Python dominates today:
- **Data Science & AI:** Dominant libraries like NumPy, Pandas, Scikit-Learn, PyTorch, and TensorFlow.
- **Web Development:** Robust backends powered by Django, FastAPI, and Flask.
- **Automation & Scripting:** Effortlessly handles file manipulation, API data fetching, and web scraping.
- **Rapid Prototyping:** Dynamically typed with a vast Standard Library ("batteries included").`,
        citations: [],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/why\s+is\s+the\s+sky\s+blue/i.test(lower)) {
      return {
        answer: `The sky appears blue because of a physical phenomenon known as **Rayleigh scattering**.

### How it works:
1. **Sunlight contains all wavelengths:** Light from the sun looks white, but it combines all colors of the rainbow.
2. **Atmospheric scattering:** Earth's atmosphere is composed of small gas molecules (primarily nitrogen and oxygen). Shorter wavelengths (blue and violet) collide with these gas molecules and scatter in all directions across the atmosphere much more strongly than longer wavelengths (red and yellow).
3. **Human perception:** While violet light scatters even more than blue, human eyes are significantly more sensitive to blue light, causing us to perceive the daytime sky as bright blue.`,
        citations: [],
        confidence: 0.98,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/learning\s+roadmap\s+for\s+web\s+development|web\s+dev(elopment)?\s+roadmap/i.test(lower)) {
      return {
        answer: `### 2026 Web Development Learning Roadmap:

1. **Phase 1: Web Fundamentals (Weeks 1-4)**
   - HTML5 semantic markup, CSS3 Flexbox & Grid, responsive design.
   - Modern JavaScript (ES6+): Closures, Promises, Async/Await, Fetch API.
2. **Phase 2: Modern Frontend (Weeks 5-8)**
   - React.js: Components, Props, Hooks (\`useState\`, \`useEffect\`, \`useContext\`).
   - Styling: Tailwind CSS.
   - TypeScript fundamentals for type safety.
3. **Phase 3: Backend & APIs (Weeks 9-12)**
   - Node.js & Express.js for REST APIs.
   - Authentication: JWTs, OAuth2.
4. **Phase 4: Databases (Weeks 13-15)**
   - Relational: PostgreSQL with Prisma ORM.
   - Document: MongoDB.
5. **Phase 5: Deployment & CI/CD (Weeks 16+)**
   - Git & GitHub workflow.
   - Deploying on Vercel or cloud containers.
   - Automated testing with Vitest/Jest.`,
        citations: [],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    if (/search(\s+the\s+web|\s+online)?\s+for\s+(current\s+)?opportunit(ies|y)/i.test(lower) || /search\s+the\s+web/i.test(lower)) {
      const searchTerms = raw.replace(/search(\s+the\s+web|\s+online)?\s*(for)?/i, '').trim() || 'tech internships and career opportunities 2026';
      const encoded = encodeURIComponent(searchTerms);
      return {
        answer: `Here are verified UpToSkills opportunities, along with authentic search links to explore live opportunities across the web:

- **UpToSkills Virtual Internships:** 3–6 month remote internships in Software Engineering, AI/ML, and Data Analytics with mentor guidance and verified certificates.
- **JobFlow Board:** Curated tech job listings and fresher placement drives.

You can explore these programs or run a live web search using the links below:`,
        citations: [
          {
            title: "UpToSkills Internship Opportunities",
            sourceUrl: "https://uptoskills.com/intern-with-uptoskills",
            excerpt: "Explore open virtual internships with real mentor guidance and certificates."
          },
          {
            title: "UpToSkills JobFlow Opportunities",
            sourceUrl: "https://uptoskills.com/jobs",
            excerpt: "Browse curated fresher and experienced engineering job openings."
          },
          {
            title: `Search Live Web: "${searchTerms.slice(0, 45)}"`,
            sourceUrl: `https://duckduckgo.com/?q=${encoded}`,
            excerpt: `Click to view live web search results on DuckDuckGo.`
          }
        ],
        confidence: 0.95,
        grounded: true,
        sourceType: 'general-knowledge'
      };
    }

    return null;
  }
}

export const kdOrchestrator = new KDOrchestrator();

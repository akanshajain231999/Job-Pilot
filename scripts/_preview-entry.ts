// Verification harness for resume-template.ts. Bundled by esbuild and run in
// Node; prints the resume HTML to stdout. Not shipped.
import { buildResumeHtml, baselineTailored } from '../src/shared/resume-template';
import { emptyDesignSpec } from '../src/shared/types';
import type { MasterProfile, DesignSpec } from '../src/shared/types';

const profile: MasterProfile = {
  contact: { name: 'Akansha Jain', email: 'akanshajain231999@gmail.com', phone: '+1 (510) 714-9893', city: 'San Francisco', state: 'CA', country: 'USA' },
  links: { linkedin: 'linkedin.com/in/akansha-jain231999', github: 'github.com/akansha', website: 'akanshajain231999.github.io' },
  summary: 'Software engineer **(B.Tech CSE)** with 5+ years shipping production systems — including **3+ years** of backend, data, and analytics platforms before current **agentic AI** work. Build **LLM-powered** automation with retrieval, evaluation, and structured outputs; deep **SQL**, **Python**, and **cloud** grounding. Comfortable owning a feature from design through production and on-call.',
  experience: [
    { company: 'Interactly.ai', title: 'AI Software Engineer', start: 'Nov 2023', end: 'Present', bullets: [
      'Architected and deployed an **agentic voice copilot**: natural language to validated MongoDB aggregation pipelines via Google Gemini — repeatable, auditable data access for non-technical hospital operations users.',
      'Implemented **agentic workflows** end-to-end: MCP-pattern tool registry (query execution, summarization, charts), JSON-schema tool definitions, and a results-rendering layer; reusable prompt/workflow blocks.',
      'Owned production **WebSocket** service from prototype to deploy: route binding, instantiation, read-only enforcement, observability, and safe fallbacks for invalid model output.',
    ] },
    { company: 'DataCorp', title: 'Backend Engineer', start: 'Jul 2019', end: 'Oct 2023', bullets: [
      'Built and maintained **analytics pipelines** processing 200M+ events/day with SQL + Python; cut p95 query latency 40%.',
      'Led migration of a monolith to **AWS ECS** microservices with CI/CD via GitHub Actions.',
    ] },
  ],
  education: [
    { school: 'Indian Institute of Technology', degree: 'B.Tech', field: 'Computer Science & Engineering', start: '2015', end: '2019' },
  ],
  skills: [
    'Languages & Query: Python (LLM backends, services, automation); SQL (CTEs, windows, deduplication); JavaScript/TypeScript (production React); Java (early jobs)',
    'Agentic AI & LLMs: Multi-step tool/function calling; MCP integrations and JSON-schema tool definitions; orchestration patterns (LangChain/LangGraph-style workflows); Gemini and commercial LLM APIs',
    'Cloud, Containers & APIs: Docker; AWS (ECS, EC2, SQS); GCP; Kubernetes basics; CI/CD (GitHub Actions); REST API design',
    'Reliability & Evaluation: Live-traffic debugging; regression awareness; benchmarking mindset via EvalAI; RBAC, auditability, and trusted metrics (200+ users)',
  ],
  projects: [
    { name: 'EvalAI', description: 'Open-source platform for AI challenge evaluation; contributed evaluation pipeline and leaderboard features.', link: 'github.com/Cloud-CV/EvalAI' },
  ],
  certifications: ['AWS Certified Solutions Architect – Associate'],
};

const design: DesignSpec = {
  ...emptyDesignSpec(),
  sectionOrder: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'],
  sizes: { name: 21, heading: 11.5, body: 9.5 },
  accentColor: '#1a4f8a',
  margins: '0.5in',
};

process.stdout.write(buildResumeHtml(profile, baselineTailored(profile), design));

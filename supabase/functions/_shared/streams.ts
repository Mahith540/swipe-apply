// Streams: the kind of work a job is ("Backend", "Data & Analytics", "Sales & Marketing"), read from its title,
// and the streams a student wants: picked in setup, or "Match my resume", worked out from their skills.
// The deck keeps jobs in the student's streams first and leaves out jobs that are clearly in other streams.
// Pure TS, shared by the feed function, the app and the tests.

export interface Stream {
  id: string;
  label: string;
  tech: boolean;
  /** Read from the job title. */
  title: RegExp;
  /** Resume skills (canonical names from skills.ts) that point to this stream. */
  skills?: RegExp;
}

/** "Match my resume": the student's streams come from their skills. */
export const RESUME = 'resume';

export const STREAMS: Stream[] = [
  {
    id: 'backend', label: 'Backend', tech: true,
    title: /\b(back[- ]?end|server[- ]side|api|java developer|python developer|golang|node(\.js)? developer|php developer)\b/i,
    skills: /^(spring boot|spring|django|flask|fastapi|node\.js|express|nestjs|\.net|ruby on rails|graphql|rest apis|grpc|postgresql|mysql|mongodb|redis|kafka|rabbitmq|microservices|prisma orm|dynamodb|cassandra)$/i,
  },
  {
    id: 'frontend', label: 'Frontend', tech: true,
    title: /\b(front[- ]?end|ui (engineer|developer)|web developer|react(\.js)? developer|angular developer)\b/i,
    skills: /^(react|next\.js|vue\.js|angular|svelte|html|css|tailwind css|redux)$/i,
  },
  { id: 'fullstack', label: 'Full-stack', tech: true, title: /\bfull[- ]?stack\b/i },
  {
    id: 'mobile', label: 'Mobile', tech: true,
    title: /\b(mobile|android|ios|flutter|react native)\b/i,
    skills: /^(swift|swiftui|kotlin|flutter|dart|react native)$/i,
  },
  {
    id: 'data', label: 'Data & Analytics', tech: true,
    title: /\b(data (analyst|engineer\w*|scien\w*|analytics)|analytics|business intelligence|bi (analyst|developer)|business analyst|product analyst)\b/i,
    skills: /^(pandas|numpy|tableau|power bi|excel|spark|hadoop|airflow|dbt|snowflake|bigquery|r)$/i,
  },
  {
    id: 'ai_ml', label: 'AI / ML', tech: true,
    title: /\b(machine learning|ml|ai|artificial intelligence|deep learning|nlp|computer vision|llm|gen ?ai|applied scientist|research (engineer|scientist))\b/i,
    skills: /^(machine learning|deep learning|nlp|computer vision|pytorch|tensorflow|keras|scikit-learn|hugging face|langchain|llamaindex|rag|llms|ai agents|opencv|vector databases|pinecone|chromadb)$/i,
  },
  {
    id: 'devops', label: 'DevOps & Cloud', tech: true,
    title: /\b(devops|sre|site reliability|cloud|infra(structure)?|platform engineer\w*|kubernetes)\b/i,
    skills: /^(aws|gcp|azure|docker|kubernetes|terraform|jenkins|github actions|ci\/cd|linux|nginx)$/i,
  },
  {
    id: 'qa', label: 'QA & Testing', tech: true,
    title: /\b(qa|quality assurance|sdet|test(ing)? engineer|automation test\w*|tester)\b/i,
    skills: /^(selenium|playwright|jest|pytest|junit|postman)$/i,
  },
  { id: 'security', label: 'Security', tech: true, title: /\b(security|cyber\w*|soc analyst|threat|penetration|pentest\w*|appsec|offensive)\b/i },
  { id: 'product', label: 'Product', tech: false, title: /\b(product (manager|management|owner|specialist)|apm)\b/i },
  {
    id: 'design', label: 'Design', tech: false,
    title: /\b(designer|design intern|ux|ui\/ux|visual design|product design|brand design|video edit\w*|graphic\w*|motion design|illustrat\w*)\b/i,
    skills: /^(figma)$/i,
  },
  {
    id: 'sales', label: 'Sales & Marketing', tech: false,
    title: /\b(sales|account (executive|development|manager)|business development|bdr|sdr|marketing|growth|brand|content|social media|seo|communications|pr)\b/i,
  },
  {
    id: 'ops', label: 'Operations & Support', tech: false,
    title: /\b(operations?|ops|customer (experience|success|support)|support (specialist|executive)|logistics|business intern|telecaller|field (sales|executive))\b/i,
  },
  { id: 'people', label: 'People & HR', tech: false, title: /\b(recruit\w*|talent|people (team|ops|partner|operations)|hr\b|human resources)\b/i },
  {
    id: 'finance', label: 'Finance & Legal', tech: false,
    title: /\b(finance|accounting|accountant|tax|treasury|legal|counsel|paralegal|compliance|company secretary|chartered accountant|ca articleship|ca industrial|audit)\b/i,
  },
];

const BY_ID = new Map(STREAMS.map((s) => [s.id, s]));
export const streamLabel = (id: string) => (id === RESUME ? 'Match my resume' : (BY_ID.get(id)?.label ?? id));

/** A plain engineering title ("Software Engineer", "SDE I", "Associate SDE"): fits any tech stream. */
const GENERIC_TECH = /\b(software|sde|swe|developer|engineer(ing)?|programmer|technology|tech)\b/i;
export const SOFTWARE = 'software';

/**
 * The streams a job is in, from its title. A plain engineering title gives ["software"], which counts for every
 * tech stream; an unreadable title gives [] and the job is never hidden.
 */
export function jobStreams(job: { title: string }): string[] {
  const title = job.title.replace(/_/g, ' ');
  const found = STREAMS.filter((s) => s.title.test(title)).map((s) => s.id);
  // "Full Stack Developer" is backend and frontend work too.
  if (found.includes('fullstack')) found.push('backend', 'frontend');
  if (found.length) return [...new Set(found)];
  return GENERIC_TECH.test(title) ? [SOFTWARE] : [];
}

/** Streams the student's resume points to: two or more skills of a stream, or one when it's very specific. */
export function resumeStreams(skills: string[]): string[] {
  const out: string[] = [];
  for (const s of STREAMS) {
    if (!s.skills) continue;
    const n = skills.filter((k) => s.skills!.test(k.trim())).length;
    if (n >= 2 || (n === 1 && ['mobile', 'design', 'qa'].includes(s.id))) out.push(s.id);
  }
  if (out.includes('backend') && out.includes('frontend')) out.push('fullstack');
  return out;
}

/** The streams the student wants, with "Match my resume" expanded. Empty = no preference. */
export function wantedStreams(picked: string[] | undefined, skills: string[]): string[] {
  if (!picked?.length) return [];
  const own = picked.filter((p) => p !== RESUME);
  const fromResume = picked.includes(RESUME) ? resumeStreams(skills) : [];
  return [...new Set([...own, ...fromResume])];
}

export type StreamFit =
  /** No preference, or the job's stream can't be read. */
  | { kind: 'any' }
  | { kind: 'in'; stream: string }
  | { kind: 'out'; stream: string };

/** Is this job in the student's streams? `wanted` from wantedStreams(). */
export function streamFit(job: { title: string }, wanted: string[]): StreamFit {
  if (!wanted.length) return { kind: 'any' };
  const mine = jobStreams(job);
  if (!mine.length) return { kind: 'any' };
  const hit = mine.find((s) => wanted.includes(s));
  if (hit) return { kind: 'in', stream: hit };
  if (mine[0] === SOFTWARE) {
    const tech = wanted.find((w) => BY_ID.get(w)?.tech);
    return tech ? { kind: 'in', stream: SOFTWARE } : { kind: 'out', stream: SOFTWARE };
  }
  return { kind: 'out', stream: mine[0] };
}

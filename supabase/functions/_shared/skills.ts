// One skills dictionary for everything: the resume parser, the job matcher, and the app.
// Plain TS with no imports, so Deno, Node and the Expo app can all load it.

// canonical name → extra spellings (lowercase). The canonical name itself is always matched.
export const SKILLS: Record<string, string[]> = {
  Python: [], Java: [], JavaScript: ['js', 'javascript (es6+)', 'es6'], TypeScript: ['ts'], 'C++': ['cpp'], C: [],
  'C#': ['c sharp', 'csharp'], Go: ['golang'], Rust: [], Kotlin: [], Swift: [], Ruby: [], PHP: [], Scala: [], R: [],
  MATLAB: [], Dart: [], Bash: ['shell', 'shell scripting'], SQL: [], HTML: ['html5'], CSS: ['css3'],
  React: ['react.js', 'reactjs'], 'React Native': [], 'Next.js': ['nextjs', 'next.js 14', 'next'], 'Vue.js': ['vue', 'vuejs'],
  Angular: [], Svelte: [], 'Node.js': ['node', 'nodejs'], Express: ['express.js', 'expressjs'], NestJS: [],
  Django: [], Flask: [], FastAPI: [], 'Spring Boot': ['spring boot 3', 'springboot'], Spring: [], '.NET': ['dotnet', 'asp.net'],
  'Ruby on Rails': ['rails'], GraphQL: [], 'REST APIs': ['rest', 'rest api', 'restful apis', 'restful'], gRPC: [],
  'Tailwind CSS': ['tailwind', 'tailwindcss'], Redux: [], Flutter: [], SwiftUI: [],
  PostgreSQL: ['postgres', 'postgresql'], MySQL: [], MongoDB: ['mongo'], Redis: [], SQLite: [], DynamoDB: [],
  Cassandra: [], Elasticsearch: [], Firebase: [], Supabase: [], Snowflake: [], BigQuery: [],
  'Prisma ORM': ['prisma'], Kafka: ['apache kafka'], RabbitMQ: [], Spark: ['apache spark', 'pyspark'], Hadoop: [],
  Airflow: ['apache airflow'], dbt: [], Lucene: ['apache lucene'],
  AWS: ['amazon web services'], GCP: ['google cloud', 'google cloud platform'], Azure: ['microsoft azure'],
  Docker: [], Kubernetes: ['k8s'], Terraform: [], Jenkins: [], 'GitHub Actions': [], 'CI/CD': ['ci', 'cicd'],
  Git: [], GitHub: [], Linux: ['unix'], Nginx: [], Vercel: [], Render: [], Heroku: [],
  'Machine Learning': ['ml'], 'Deep Learning': ['dl'], NLP: ['natural language processing'],
  'Computer Vision': ['cv'], PyTorch: ['torch'], TensorFlow: [], Keras: [], 'scikit-learn': ['sklearn', 'scikit learn'],
  Pandas: [], NumPy: [], 'Hugging Face': ['huggingface', 'transformers'], LangChain: [], LlamaIndex: [],
  RAG: ['retrieval augmented generation', 'retrieval-augmented generation'], LLMs: ['llm', 'large language models'],
  'AI Agents': ['agents', 'llm agents'], OpenCV: [], ChromaDB: ['chroma'], Pinecone: [], 'Vector Databases': ['vector db'],
  Tableau: [], 'Power BI': ['powerbi'], Excel: ['microsoft excel'], Figma: [], Jira: [],
  Selenium: [], Playwright: [], Jest: [], PyTest: ['pytest'], JUnit: [], Postman: [],
  'System Design': [], 'Data Structures': ['dsa', 'data structures & algorithms', 'data structures and algorithms'],
  OOP: ['object-oriented programming', 'object oriented programming'], Microservices: [], 'Unit Testing': [],
  'Integration Testing': [], Agile: ['scrum'], JWT: [], OAuth: [], WebSockets: ['websocket'], SSE: ['server-sent events'],
};

const ALIAS = new Map<string, string>();
for (const [canon, alts] of Object.entries(SKILLS)) {
  ALIAS.set(canon.toLowerCase(), canon);
  for (const a of alts) ALIAS.set(a, canon);
}

/** Maps any known spelling ("postgres", "ReactJS") to its canonical name, or null. */
export const canonicalSkill = (s: string): string | null => ALIAS.get(s.trim().toLowerCase()) ?? null;

// Scanning free prose (job descriptions, resume sentences) needs more care than reading a skills list.
/** Never detected in prose: single letters / everyday words. Only accepted inside a skills list. */
const NEVER_IN_PROSE = new Set(['C', 'R', 'Go', 'Spring']);
/** Everyday English too, so in prose they only count in their exact tech spelling ("React", not "react quickly"). */
const EXACT_CASE_IN_PROSE = new Set(['React', 'Express', 'Swift', 'Rust', 'Dart', 'Excel', 'Agile', 'Render', 'Flutter', 'Spark', 'Snowflake']);
/** Aliases that are ordinary words or too short to trust in prose. */
const UNSAFE_PROSE_ALIASES = new Set([
  'rest', 'next', 'node', 'express', 'agents', 'shell', 'transformers', 'torch', 'unix', 'ci', 'cv', 'ml', 'dl', 'js', 'ts',
  'chroma', 'mongo', 'rails', 'vue', 'es6',
]);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bounded = (form: string, flags: string) => new RegExp(`(?:^|[^A-Za-z0-9+#.])${esc(form)}(?![A-Za-z0-9+#])`, flags);

const PROSE_PATTERNS: [string, RegExp[]][] = Object.entries(SKILLS)
  .map(([canon, alts]): [string, RegExp[]] => {
    // "Go" never counts in prose, but its unambiguous alias "golang" does.
    if (NEVER_IN_PROSE.has(canon)) return [canon, alts.filter((a) => !UNSAFE_PROSE_ALIASES.has(a)).map((a) => bounded(a, 'i'))];
    if (EXACT_CASE_IN_PROSE.has(canon)) {
      return [canon, [bounded(canon, ''), ...alts.filter((a) => !UNSAFE_PROSE_ALIASES.has(a)).map((a) => bounded(a, 'i'))]];
    }
    const forms = [canon.toLowerCase(), ...alts].filter((f) => !UNSAFE_PROSE_ALIASES.has(f) && (f.length >= 3 || /[^a-z]/.test(f)));
    return [canon, forms.map((f) => bounded(f, 'i'))];
  });

/** Canonical skills mentioned anywhere in a piece of prose, in the order they first appear. */
export function findSkills(text: string): string[] {
  const hits: [number, string][] = [];
  for (const [canon, res] of PROSE_PATTERNS) {
    let first = Infinity;
    for (const re of res) {
      const m = re.exec(text);
      if (m && m.index < first) first = m.index;
    }
    if (first !== Infinity) hits.push([first, canon]);
  }
  return hits.sort((a, b) => a[0] - b[0]).map(([, c]) => c);
}

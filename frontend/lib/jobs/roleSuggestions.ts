/**
 * Curated Role Autocomplete & Related Role Synonyms
 * Sprint 12 - Job Search UX Enhancement
 */

export interface RoleSuggestion {
  title: string;
  category: string;
  keywords: string[];
}

export const ROLE_SUGGESTIONS: RoleSuggestion[] = [
  // Software Engineering & General Development
  { title: "Software Engineer", category: "Software Engineering", keywords: ["software", "sde", "se", "swe", "engineer", "coding"] },
  { title: "Software Developer", category: "Software Engineering", keywords: ["software", "developer", "sde", "programmer", "coding"] },
  { title: "Senior Software Engineer", category: "Software Engineering", keywords: ["software", "senior", "sde", "engineer"] },
  { title: "Junior Software Developer", category: "Software Engineering", keywords: ["software", "junior", "fresher", "entry", "developer"] },
  { title: "Associate Software Engineer", category: "Software Engineering", keywords: ["software", "associate", "graduate", "fresher"] },
  { title: "Software Engineer Intern", category: "Software Engineering", keywords: ["software", "intern", "internship", "fresher"] },
  { title: "Full Stack Software Developer", category: "Software Engineering", keywords: ["software", "full stack", "fullstack", "developer"] },

  // Frontend & React
  { title: "Frontend Developer", category: "Frontend & UI", keywords: ["frontend", "front end", "ui", "web", "javascript", "react"] },
  { title: "React Developer", category: "Frontend & UI", keywords: ["react", "reactjs", "frontend", "javascript", "typescript"] },
  { title: "Next.js Developer", category: "Frontend & UI", keywords: ["next", "nextjs", "react", "frontend", "fullstack"] },
  { title: "Senior Frontend Engineer", category: "Frontend & UI", keywords: ["frontend", "senior", "react", "ui", "engineer"] },
  { title: "UI / UX Developer", category: "Frontend & UI", keywords: ["ui", "ux", "frontend", "design", "css"] },

  // Backend & Full Stack
  { title: "Backend Developer", category: "Backend & APIs", keywords: ["backend", "back end", "api", "server", "database"] },
  { title: "Full Stack Developer", category: "Full Stack", keywords: ["full stack", "fullstack", "mern", "web", "developer"] },
  { title: "MERN Stack Developer", category: "Full Stack", keywords: ["mern", "full stack", "react", "node", "mongodb"] },
  { title: "Node.js Developer", category: "Backend & APIs", keywords: ["node", "nodejs", "backend", "express", "typescript"] },
  { title: "Python Developer", category: "Python", keywords: ["python", "django", "flask", "fastapi", "backend"] },
  { title: "Python Backend Engineer", category: "Python", keywords: ["python", "backend", "api", "django", "fastapi"] },
  { title: "Java Developer", category: "Java", keywords: ["java", "spring", "spring boot", "microservices", "backend"] },
  { title: "Java Spring Boot Developer", category: "Java", keywords: ["java", "spring", "microservices", "backend"] },
  { title: ".NET Full Stack Developer", category: ".NET", keywords: ["dotnet", ".net", "c#", "azure", "backend"] },

  // Data, AI & ML
  { title: "Data Analyst", category: "Data & Analytics", keywords: ["data", "analyst", "sql", "excel", "power bi", "tableau"] },
  { title: "Data Scientist", category: "Data & AI", keywords: ["data", "scientist", "python", "ml", "statistics"] },
  { title: "Data Engineer", category: "Data & AI", keywords: ["data", "engineer", "etl", "spark", "sql", "python"] },
  { title: "Machine Learning Engineer", category: "Data & AI", keywords: ["ml", "machine learning", "ai", "python", "pytorch"] },
  { title: "AI Engineer", category: "Data & AI", keywords: ["ai", "llm", "generative", "machine learning", "python"] },

  // Cloud, DevOps & QA
  { title: "DevOps Engineer", category: "Cloud & DevOps", keywords: ["devops", "aws", "docker", "kubernetes", "ci/cd", "cloud"] },
  { title: "Cloud Engineer", category: "Cloud & DevOps", keywords: ["cloud", "aws", "azure", "gcp", "terraform"] },
  { title: "QA Engineer", category: "Quality Assurance", keywords: ["qa", "testing", "selenium", "automation", "quality"] },
  { title: "Automation Test Engineer (SDET)", category: "Quality Assurance", keywords: ["qa", "sdet", "automation", "testing", "playwright"] },

  // Mobile & Product
  { title: "Android Developer", category: "Mobile", keywords: ["android", "kotlin", "java", "mobile"] },
  { title: "React Native Developer", category: "Mobile", keywords: ["react native", "mobile", "react", "ios", "android"] },
  { title: "Product Manager", category: "Product", keywords: ["product", "manager", "pm", "roadmap"] },
];

const RELATED_TOKEN_SYNONYMS: Record<string, string[]> = {
  engineer: ["developer", "sde", "programmer"],
  developer: ["engineer", "sde", "programmer"],
  sde: ["software", "engineer", "developer"],
  software: ["sde", "swe", "application"],
  frontend: ["ui", "react", "web"],
  backend: ["api", "server"],
  fullstack: ["full", "stack", "mern"],
  qa: ["test", "testing", "sdet", "automation"],
  ml: ["machine", "learning", "ai"],
  ai: ["artificial", "intelligence", "ml", "llm"],
};

/**
 * Returns ranked role suggestions matching partial user input (e.g. "software")
 */
export function getRoleSuggestions(query: string, limit: number = 7): RoleSuggestion[] {
  const clean = query.trim().toLowerCase();
  if (!clean) {
    return ROLE_SUGGESTIONS.slice(0, limit);
  }

  const tokens = clean.split(/\s+/).filter(Boolean);
  const scored: { item: RoleSuggestion; score: number }[] = [];

  for (const item of ROLE_SUGGESTIONS) {
    const titleLower = item.title.toLowerCase();
    let score = 0;

    if (titleLower === clean) score += 100;
    else if (titleLower.startsWith(clean)) score += 80;
    else if (titleLower.includes(clean)) score += 60;

    let tokenMatches = 0;
    for (const t of tokens) {
      if (titleLower.includes(t)) {
        tokenMatches++;
        score += 20;
      } else if (item.keywords.some((kw) => kw.includes(t) || t.includes(kw))) {
        tokenMatches++;
        score += 12;
      }
    }

    if (score > 0 && tokenMatches >= Math.min(tokens.length, 1)) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
  return scored.slice(0, limit).map((s) => s.item);
}

/**
 * Expands query tokens with related role synonyms for fairer relevance ranking
 */
export function expandRelatedRoleTokens(tokens: string[]): string[] {
  const expanded = new Set<string>(tokens);
  for (const token of tokens) {
    const syns = RELATED_TOKEN_SYNONYMS[token];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  return Array.from(expanded);
}

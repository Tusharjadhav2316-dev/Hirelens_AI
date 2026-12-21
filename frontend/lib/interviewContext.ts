import crypto from "crypto";
import type { Resume } from "@/types/resume";
import type { CandidateContext } from "@/types/agent";

const MAX_SUMMARY_CHARS = 3000;

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== "string") return "";
  return val.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

/**
 * Deterministic, PII-free candidate context builder from client resume object.
 * Drops fullName, email, phone, location, and personal URLs.
 * Always capped at <= 3,000 characters with stable SHA-256 content_hash.
 */
export function buildCandidateContext(resume?: Partial<Resume> | Record<string, unknown> | null): CandidateContext {
  const builtAt = new Date().toISOString();

  if (!resume || typeof resume !== "object") {
    const hash = crypto.createHash("sha256").update("none").digest("hex");
    return {
      skills: [],
      projects: [],
      experience: [],
      education: [],
      source: "none",
      summary_text: "",
      content_hash: hash,
      built_at: builtAt,
    };
  }

  const rec = resume as Record<string, unknown>;

  const skills: string[] = Array.isArray(rec.skills)
    ? rec.skills
        .map((s: unknown) => {
          if (typeof s === "string") return cleanStr(s, 60);
          if (s && typeof s === "object") return cleanStr((s as Record<string, unknown>).name, 60);
          return "";
        })
        .filter(Boolean)
        .slice(0, 40)
    : [];

  const projects: CandidateContext["projects"] = Array.isArray(rec.projects)
    ? rec.projects
        .map((p: unknown) => {
          const obj = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
          return {
            name: cleanStr(obj.name, 100),
            description: cleanStr(obj.description, 320),
            technologies: Array.isArray(obj.technologies)
              ? obj.technologies.map((t: unknown) => cleanStr(t, 40)).filter(Boolean).slice(0, 10)
              : [],
          };
        })
        .filter((p) => Boolean(p.name || p.description))
        .slice(0, 12)
    : [];

  const experience: CandidateContext["experience"] = Array.isArray(rec.experience)
    ? rec.experience
        .map((e: unknown) => {
          const obj = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
          return {
            position: cleanStr(obj.position, 100),
            company: cleanStr(obj.company, 100),
            description: cleanStr(obj.description, 320),
            current: Boolean(obj.current),
          };
        })
        .filter((e) => Boolean(e.position || e.company || e.description))
        .slice(0, 12)
    : [];

  const education: CandidateContext["education"] = Array.isArray(rec.education)
    ? rec.education
        .map((ed: unknown) => {
          const obj = (ed && typeof ed === "object" ? ed : {}) as Record<string, unknown>;
          return {
            degree: cleanStr(obj.degree, 80),
            fieldOfStudy: cleanStr(obj.fieldOfStudy, 80),
            institution: cleanStr(obj.institution, 100),
          };
        })
        .filter((ed) => Boolean(ed.degree || ed.fieldOfStudy || ed.institution))
        .slice(0, 8)
    : [];

  const hasContent = skills.length > 0 || projects.length > 0 || experience.length > 0 || education.length > 0;
  if (!hasContent) {
    const hash = crypto.createHash("sha256").update("none").digest("hex");
    return {
      skills: [],
      projects: [],
      experience: [],
      education: [],
      source: "none",
      summary_text: "",
      content_hash: hash,
      built_at: builtAt,
    };
  }

  const lines: string[] = [];
  if (skills.length > 0) {
    lines.push(`Skills: ${skills.join(", ")}`);
  }
  if (experience.length > 0) {
    lines.push("Experience:");
    for (const exp of experience) {
      lines.push(`- ${exp.position}${exp.company ? ` at ${exp.company}` : ""}: ${exp.description}`);
    }
  }
  if (projects.length > 0) {
    lines.push("Projects:");
    for (const proj of projects) {
      const tech = proj.technologies.length > 0 ? ` [${proj.technologies.join(", ")}]` : "";
      lines.push(`- ${proj.name}${tech}: ${proj.description}`);
    }
  }
  if (education.length > 0) {
    lines.push("Education:");
    for (const edu of education) {
      lines.push(`- ${edu.degree} ${edu.fieldOfStudy} (${edu.institution})`.trim());
    }
  }

  const summaryText = lines.join("\n").slice(0, MAX_SUMMARY_CHARS);
  const stableCanonical = JSON.stringify({ skills, projects, experience, education });
  const contentHash = crypto.createHash("sha256").update(stableCanonical).digest("hex");

  return {
    skills,
    projects,
    experience,
    education,
    source: "resume",
    summary_text: summaryText,
    content_hash: contentHash,
    built_at: builtAt,
  };
}

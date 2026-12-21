import {
    ATS_SCORING_CONFIG,
    MASTER_STOP_WORDS
} from "./atsConfig";
import { extractCanonicalKeywords } from "./keywordExtractor";

export interface ATSBreakdownItem {
    label: string;
    weight: string;
    score: number;
}

export interface ATSFlags {
    missingKeywords: string[];
    weakVerbs: string[];
    noQuantification: boolean;
    lowWordCount: boolean;
    missingEducation: boolean;
    experienceGap: boolean;
}

export interface ATSSectionScores {
    summary: number;
    experience: number;
    skills: number;
    projects: number;
    education: number;
}

export interface ATSResult {
    mode: "Quality" | "Match";
    finalScore: number;
    breakdown: ATSBreakdownItem[];
    flags: ATSFlags;
    keywordDensityScore?: number;
    impactScore?: number;
    completenessScore?: number;
    sectionScores?: ATSSectionScores;
    warnings?: string[];
    suggestions?: string[];
}

const WEAK_VERBS = [
    "helped", "handled", "worked on", "responsible for", "participated in",
    "assisted", "did", "made", "supported", "contributed to", "tried", "worked"
];

export function normalizeText(text: string): string {
    return text.toLowerCase().replace(/[\r\n\t]+/g, " ").replace(/[^a-z0-9+#.\-/]/g, " ").replace(/\s+/g, " ").trim();
}

// ----------------------------------------------------------------------------
// TECHNICAL KEYWORD EXTRACTION (Canonical, Clean, Human-Readable)
// Filters out recruiting boilerplate, HR words, and generic English stopwords
// ----------------------------------------------------------------------------
export function extractKeywords(text: string): string[] {
    const { canonicalList } = extractCanonicalKeywords(text);
    return canonicalList;
}

// ----------------------------------------------------------------------------
// SECTION TIMELINE & EMPLOYMENT PARSING
// ----------------------------------------------------------------------------
const NON_EMPLOYMENT_SECTION_HEADER_REGEX = /^\s*(?:education|academic\s+background|projects|academic\s+projects|personal\s+projects|skills|technical\s+skills|certifications|languages|awards|hobbies|references)\b/i;
const EMPLOYMENT_SECTION_HEADER_REGEX = /^\s*(?:work\s+experience|professional\s+experience|employment\s+history|work\s+history|experience|career\s+history|internship[s]?|internship\s+experience|freelance\s+experience|contract\s+work|consulting|research\s+experience|research\s+assistantship[s]?)\b/i;

export function extractEmploymentText(resumeText: string): string {
    const lines = resumeText.split(/\r?\n/);
    let inEmploymentSection = false;
    let inNonEmploymentSection = false;
    const employmentLines: string[] = [];

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        if (EMPLOYMENT_SECTION_HEADER_REGEX.test(trimmed)) {
            inEmploymentSection = true;
            inNonEmploymentSection = false;
            employmentLines.push(line);
            continue;
        }

        if (NON_EMPLOYMENT_SECTION_HEADER_REGEX.test(trimmed)) {
            inEmploymentSection = false;
            inNonEmploymentSection = true;
            continue;
        }

        if (inEmploymentSection) {
            employmentLines.push(line);
        } else if (!inNonEmploymentSection) {
            if (/\b(?:intern|internship|co-op|contractor|freelance|consultant|research\s+assistant)\b/i.test(trimmed)) {
                employmentLines.push(line);
            }
        }
    }

    return employmentLines.join("\n");
}

export function extractYearsOfExperience(text: string): number {
    const employmentText = extractEmploymentText(text);
    const targetText = employmentText.trim().length > 0 ? employmentText : text;

    if (employmentText.trim().length === 0 && (NON_EMPLOYMENT_SECTION_HEADER_REGEX.test(text) || !/\b(?:work\s+experience|professional\s+experience|employment|intern|internship|freelance|contractor|consultant|research\s+assistant)\b/i.test(text))) {
        return 0;
    }

    const regex = /(\d+)(?:\+|(?:\s+to\s+|-)\d+)?\s*(?:years?|yrs?)/gi;
    let maxYears = 0;
    let match;

    while ((match = regex.exec(targetText)) !== null) {
        const years = parseInt(match[1], 10);
        if (years > maxYears) {
            maxYears = years;
        }
    }

    const yearRegex = /\b(20\d{2}|19\d{2})\b/g;
    const hasPresent = /\b(?:present|current|now|ongoing)\b/i.test(targetText);
    const yearMatches: number[] = [];
    let yearMatch;

    while ((yearMatch = yearRegex.exec(targetText)) !== null) {
        yearMatches.push(parseInt(yearMatch[1], 10));
    }

    if (hasPresent && yearMatches.length > 0) {
        yearMatches.push(new Date().getFullYear());
    }

    let inferredYears = 0;
    if (yearMatches.length >= 2) {
        const minYear = Math.min(...yearMatches);
        const maxYear = Math.max(...yearMatches);
        const diff = maxYear - minYear;
        inferredYears = Math.min(40, diff);
    }

    return Math.max(maxYears, inferredYears > 0 ? inferredYears : 0);
}

// ----------------------------------------------------------------------------
// RESUME QUALITY: WEIGHTED QUALITY MODEL (Consumes ATS_SCORING_CONFIG)
// ----------------------------------------------------------------------------
export function calculateExperienceClarity(resumeText: string): number {
    const cfg = ATS_SCORING_CONFIG.qualityExperience;
    const employmentText = extractEmploymentText(resumeText);

    const hasInternship = /\b(?:intern|internship|internships|co-op|coop)\b/i.test(resumeText);
    const hasFreelance = /\b(?:freelance|freelancer|contractor|contract\s+work|consulting)\b/i.test(resumeText);
    const hasResearch = /\b(?:research\s+assistant|research\s+assistantship|graduate\s+researcher|lab\s+assistant)\b/i.test(resumeText);
    const hasProjects = /\b(?:projects|academic\s+projects|personal\s+projects|key\s+projects|selected\s+projects)\b/i.test(resumeText);

    const cleanedEmpText = (employmentText || resumeText).replace(/\b[A-Za-z\s]*(?:intern|internship|co-op|coop)\b/gi, "");
    const hasFullTimeRole = /\b(?:software\s+engineer|developer|manager|analyst|consultant|specialist|architect|engineer|administrator)\b/i.test(cleanedEmpText);
    const hasOnlyInternships = hasInternship && !hasFullTimeRole && !hasFreelance && !hasResearch;

    const hasWorkExperience = (/\b(?:work\s+experience|professional\s+experience|employment\s+history|work\s+history|career\s+history)\b/i.test(resumeText) ||
        /\b(?:software\s+engineer|developer|manager|analyst|consultant|specialist|architect|engineer|administrator)\b/i.test(employmentText)) && !hasOnlyInternships;

    const hasLeadership = /\b(?:leadership|president|vice\s+president|lead|head|captain|chair|founder|co-founder)\b/i.test(resumeText);

    // Component 1: Type & Breadth
    let typeScore = 0;
    if (hasWorkExperience) {
        typeScore += cfg.workExperienceBase;
    } else if (hasInternship) {
        typeScore += cfg.internshipBase;
    } else if (hasFreelance) {
        typeScore += cfg.freelanceBase;
    } else if (hasResearch) {
        typeScore += cfg.researchBase;
    }

    if (hasProjects) {
        const projectBoost = hasWorkExperience ? cfg.projectsWithWorkBoost : (hasInternship || hasFreelance || hasResearch ? cfg.projectsWithInternshipBoost : cfg.projectsOnlyBase);
        typeScore += projectBoost;
    }
    if (hasLeadership && !hasWorkExperience) {
        typeScore += 5;
    }
    typeScore = Math.min(cfg.typeMax, typeScore);

    // Component 2: Duration
    const years = extractYearsOfExperience(resumeText);
    let durationScore = 0;
    if (years >= 5) {
        durationScore = cfg.duration5Plus;
    } else if (years >= 3) {
        durationScore = cfg.duration3To5;
    } else if (years >= 1) {
        durationScore = cfg.duration1To3;
    } else if (hasWorkExperience || hasInternship || hasFreelance || hasResearch) {
        durationScore = cfg.durationUnder1;
    } else {
        durationScore = 0;
    }

    // Component 3: Quantification
    let quantScore = 0;
    const hasEmpQuantification = detectQuantification(employmentText);
    const hasAnyQuantification = detectQuantification(resumeText);

    if (hasEmpQuantification && (hasWorkExperience || hasInternship || hasFreelance || hasResearch)) {
        quantScore = cfg.quantificationEmployment;
    } else if (hasAnyQuantification) {
        quantScore = cfg.quantificationProjectsOnly;
    } else {
        quantScore = 0;
    }

    // Component 4: Verbs & Language
    let verbScore = cfg.verbsMax;
    const weakVerbsList = countWeakVerbs(resumeText);
    verbScore -= Math.min(cfg.verbsMax, weakVerbsList.length * cfg.weakVerbPenalty);

    const STRONG_VERBS = /\b(?:engineered|architected|spearheaded|optimized|managed|built|developed|designed|implemented|lead|led|orchestrated|automated|reduced|increased|scaled)\b/i;
    if (STRONG_VERBS.test(resumeText)) {
        verbScore = Math.min(cfg.verbsMax, verbScore + cfg.strongVerbBonus);
    }
    verbScore = Math.max(0, verbScore);

    // Component 5: Description Depth
    let descScore = 0;
    const hasBullets = /•|-|\*/.test(resumeText);
    if (hasBullets) descScore += cfg.bulletsBonus;

    const empWordCount = (employmentText || resumeText).split(/\s+/).filter(Boolean).length;
    if (empWordCount > 80) {
        descScore += cfg.wordCountHighBonus;
    } else if (empWordCount > 30) {
        descScore += cfg.wordCountMediumBonus;
    }

    let finalExpScore = typeScore + durationScore + quantScore + verbScore + descScore;

    if (!hasWorkExperience && !hasInternship && !hasFreelance && !hasResearch) {
        finalExpScore = Math.min(cfg.projectsOnlyCeiling, finalExpScore);
    }

    return Math.min(100, Math.max(0, Math.round(finalExpScore)));
}

// ----------------------------------------------------------------------------
// ATS MATCH: CALIBRATED EXPERIENCE RELEVANCE SCORING
// Calibrated ranges: Education (0-5), Projects (15-25), Strong Projects + Impact (20-35),
// Projects + Leadership (25-40), Internship (40-60), Professional (60-100)
// ----------------------------------------------------------------------------
export function calculateATSExperienceScore(resumeText: string, jobDescription: string): { score: number; gap: boolean } {
    const cfg = ATS_SCORING_CONFIG.matchExperience;
    const employmentText = extractEmploymentText(resumeText);

    const hasWorkExperience = /\b(?:work\s+experience|professional\s+experience|employment\s+history|work\s+history|career\s+history)\b/i.test(resumeText) ||
        (/\b(?:software\s+engineer|developer|manager|analyst|consultant|specialist|architect|engineer|administrator)\b/i.test(employmentText) && !/\b(?:intern|internship|project)\b/i.test(employmentText));

    const hasInternship = /\b(?:intern|internship|internships|co-op|coop)\b/i.test(resumeText);
    const hasFreelance = /\b(?:freelance|freelancer|contractor|contract\s+work|consulting)\b/i.test(resumeText);
    const hasResearch = /\b(?:research\s+assistant|research\s+assistantship|graduate\s+researcher|lab\s+assistant)\b/i.test(resumeText);
    const hasProjects = /\b(?:projects|academic\s+projects|personal\s+projects|key\s+projects|selected\s+projects)\b/i.test(resumeText);
    const hasLeadership = /\b(?:leadership|president|vice\s+president|lead|head|captain|chair|founder|co-founder)\b/i.test(resumeText);
    const hasQuant = detectQuantification(resumeText);

    const resumeYears = extractYearsOfExperience(resumeText);
    const jdYears = extractYearsOfExperience(jobDescription);

    let score = 0;
    let gap = false;

    // 1. Professional Employment Category
    if (hasWorkExperience) {
        let base = cfg.professionalOneToTwoYears.base; // 60
        if (resumeYears >= 3) {
            base = cfg.professionalThreePlusYears.base; // 85
        }
        
        let bonus = 0;
        if (jdYears > 0) {
            if (resumeYears >= jdYears) {
                bonus = 15;
            } else {
                bonus = Math.round((resumeYears / jdYears) * 10);
                gap = true;
            }
        } else {
            bonus = Math.min(15, resumeYears * 3);
        }

        if (hasQuant) bonus += 5;
        score = Math.min(100, base + bonus);
    }
    // 2. Internship Category
    else if (hasInternship || hasFreelance || hasResearch) {
        const base = cfg.internship.base; // 40
        let bonus = 0;
        if (hasProjects) bonus += 10;
        if (hasQuant) bonus += 5;
        if (resumeYears >= 1) bonus += 5;

        score = Math.min(cfg.internship.max, base + bonus); // Max 60
        if (jdYears > 0 && resumeYears < jdYears) gap = true;
    }
    // 3. Projects + Leadership Category
    else if (hasProjects && hasLeadership) {
        const base = cfg.projectsLeadership.base; // 25
        let bonus = 0;
        if (hasQuant) bonus += 10;
        bonus += 5; // Bullet detail

        score = Math.min(cfg.projectsLeadership.max, base + bonus); // Max 40
        if (jdYears > 0) gap = true;
    }
    // 4. Strong Projects + Quantified Impact Category
    else if (hasProjects && hasQuant) {
        const base = cfg.strongProjectsQuantified.base; // 20
        const bonus = 10;
        score = Math.min(cfg.strongProjectsQuantified.max, base + bonus); // Max 35
        if (jdYears > 0) gap = true;
    }
    // 5. Standard Projects Only Category
    else if (hasProjects) {
        const base = cfg.projectsOnly.base; // 15
        const bonus = 5; // Content present
        score = Math.min(cfg.projectsOnly.max, base + bonus); // Max 25
        if (jdYears > 0) gap = true;
    }
    // 6. Education Only Category
    else {
        score = cfg.educationOnly.base; // 0-5
        if (jdYears > 0) gap = true;
    }

    return { score: Math.round(score), gap };
}

// ----------------------------------------------------------------------------
// DETECTION HELPERS
// ----------------------------------------------------------------------------
export function detectEducation(text: string): boolean {
    const educationKeywords = ["bachelor", "master", "phd", "degree", "bs", "ba", "ms", "ma", "mba", "university", "college", "certification", "certified"];
    const normalized = normalizeText(text);
    return educationKeywords.some(kw => normalized.includes(kw));
}

export function detectSkillsSection(text: string): boolean {
    return /\b(?:skills|technologies|tools|competencies)\b/i.test(text);
}

export function extractSkillsText(resumeText: string): string {
    const lines = resumeText.split(/\r?\n/);
    let inSkillsSection = false;
    const skillsLines: string[] = [];

    const SKILLS_HEADER_REGEX = /^\s*(?:technical\s+skills|skills|technologies|tools\s+&\s+technologies|core\s+competencies|competencies)\b/i;
    const OTHER_SECTION_HEADER_REGEX = /^\s*(?:education|academic\s+background|work\s+experience|professional\s+experience|employment\s+history|experience|projects|academic\s+projects|personal\s+projects|certifications|awards|summary|professional\s+summary)\b/i;

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        if (SKILLS_HEADER_REGEX.test(trimmed)) {
            inSkillsSection = true;
            const colonIndex = trimmed.indexOf(":");
            if (colonIndex !== -1 && colonIndex < trimmed.length - 1) {
                skillsLines.push(trimmed.substring(colonIndex + 1));
            }
            continue;
        }

        if (inSkillsSection) {
            if (OTHER_SECTION_HEADER_REGEX.test(trimmed)) {
                break;
            }
            skillsLines.push(line);
        }
    }

    return skillsLines.join("\n");
}

export function countSkillEntries(skillsText: string): number {
    if (!skillsText || !skillsText.trim()) return 0;

    const cleanedText = skillsText.replace(/(?:technical\s+skills|languages|frameworks|tools|technologies|databases|platforms|competencies|libraries|devops|cloud|ai\/ml|other)[:\s]+/gi, ", ");
    const rawEntries = cleanedText.split(/[,|;•·*\n]+/);

    const validEntries = new Set<string>();
    for (const raw of rawEntries) {
        let entry = raw.trim();
        entry = entry.replace(/^[^a-zA-Z0-9+#.]+|[^a-zA-Z0-9+#.]+$ /g, "").trim();

        if (entry.length >= 2 && /[a-zA-Z0-9]/.test(entry)) {
            validEntries.add(entry.toLowerCase());
        }
    }

    if (validEntries.size === 1 && Array.from(validEntries)[0].includes(" ")) {
        const extracted = extractKeywords(skillsText);
        return Math.max(validEntries.size, extracted.length);
    }

    return validEntries.size;
}

export function detectExperienceSection(text: string): boolean {
    return /\b(?:experience|employment|work history)\b/i.test(text);
}

export function detectQuantification(text: string): boolean {
    return /(\d+[xX×]|\d+%|\+\d+%|\$[\d,.]+[KkMmBb]?|\b\d+[\d,.]*\+|\b(?:doubled|tripled|quadrupled)\b|\d+[\d,.]*\s*(?:\w+\s+){0,2}(?:users|clients|customers|revenue|dollars|projects|systems|teams|engineers|features|releases|services|applications|updates|requests|transactions|events|records|downloads|stars|workshops|members|students))/i.test(text);
}

export function countWeakVerbs(text: string): string[] {
    const normalized = normalizeText(text);
    const flags: string[] = [];
    for (const verb of WEAK_VERBS) {
        if (normalized.includes(verb)) {
            flags.push(verb);
        }
    }
    return flags;
}

export function calculateFormattingScore(resumeText: string, includeQuantificationCheck: boolean = false): { score: number; lowWordCount: boolean } {
    const cfg = ATS_SCORING_CONFIG.formatting;
    let formatScore = cfg.baseScore;
    const lowWordCount = resumeText.length < cfg.lowWordCountThreshold;

    if (lowWordCount) formatScore -= cfg.lowWordCountDeduction;
    if (resumeText.length > cfg.highWordCountThreshold) formatScore -= cfg.highWordCountDeduction;

    const specialCharCount = (resumeText.match(/[^\w\s.,-]/g) || []).length;
    if (specialCharCount > resumeText.length * cfg.specialCharThresholdPercent) formatScore -= cfg.specialCharDeduction;

    const upperCaseWords = (resumeText.match(/\b[A-Z]{4,}\b/g) || []).length;
    const totalWords = resumeText.split(/\s+/).length;
    if (totalWords > 0 && upperCaseWords / totalWords > cfg.uppercaseRatioThreshold) formatScore -= cfg.uppercaseDeduction;

    const noBulletPoints = !(/•|-|\*/.test(resumeText));
    if (noBulletPoints) formatScore -= cfg.noBulletsDeduction;

    if (!detectExperienceSection(resumeText)) formatScore -= cfg.noExperienceSectionDeduction;

    if (includeQuantificationCheck && !detectQuantification(resumeText)) formatScore -= cfg.noQuantificationDeduction;

    return { score: Math.min(100, Math.max(0, formatScore)), lowWordCount };
}

function extractSectionBlock(resumeText: string, targetHeaderRegex: RegExp): string {
    const lines = resumeText.split(/\r?\n/);
    const ANY_SECTION_HEADER = /^\s*(?:summary|professional\s+summary|profile|objective|career\s+objective|work\s+experience|professional\s+experience|employment\s+history|work\s+history|experience|projects|academic\s+projects|personal\s+projects|key\s+projects|selected\s+projects|technical\s+skills|skills|technologies|tools|core\s+competencies|education|academic\s+background|certifications|achievements|awards|languages|references)\b[:\s]*$/i;
    const ANY_SECTION_PREFIX = /^\s*(?:summary|professional\s+summary|profile|objective|work\s+experience|professional\s+experience|employment\s+history|experience|projects|academic\s+projects|personal\s+projects|technical\s+skills|skills|education|certifications|achievements|awards)\b\s*[:\-]?/i;

    let collecting = false;
    const collected: string[] = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (targetHeaderRegex.test(trimmed)) {
            collecting = true;
            const colonIdx = trimmed.indexOf(":");
            if (colonIdx !== -1 && colonIdx < trimmed.length - 1) {
                collected.push(trimmed.slice(colonIdx + 1).trim());
            }
            continue;
        }
        if (collecting) {
            if (ANY_SECTION_HEADER.test(trimmed) || (trimmed.length < 40 && ANY_SECTION_PREFIX.test(trimmed) && !/^[•\-*]/.test(trimmed))) {
                break;
            }
            collected.push(line);
        }
    }
    return collected.join("\n");
}

function hasBoundaryToken(haystackLower: string, term: string): boolean {
    const clean = term.trim().toLowerCase();
    if (!clean) return false;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i");
    return regex.test(haystackLower);
}

function computeRichAtsSignals(params: {
    resumeText: string;
    expScore: number;
    skillsScore: number;
    eduScore: number;
    impactScore: number;
    weakVerbsList: string[];
    missingKeywords: string[];
    targetKeywords?: string[];
}): {
    keywordDensityScore: number;
    completenessScore: number;
    sectionScores: ATSSectionScores;
    warnings: string[];
    suggestions: string[];
} {
    const {
        resumeText,
        expScore,
        skillsScore,
        eduScore,
        weakVerbsList,
        missingKeywords,
        targetKeywords,
    } = params;

    const warnings: string[] = [];
    const suggestions: string[] = [];

    // 1. Real ATS Parser Completeness (Email, Phone, Links, Section Headers, Dates)
    const hasEmail = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(resumeText);
    const hasPhone = /(?:\+?\d[\d\s().-]{7,}\d)/.test(resumeText);
    const hasProfileUrl = /(?:linkedin\.com|github\.com|https?:\/\/)/i.test(resumeText);
    const hasDates = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|20\d{2}|19\d{2}|present|current)\b/i.test(resumeText);
    const hasExpOrProjHeader = /\b(?:work\s+experience|professional\s+experience|employment|experience|projects|internship)\b/i.test(resumeText);
    const hasSkillsHeader = detectSkillsSection(resumeText);
    const hasEduHeader = detectEducation(resumeText);

    let completenessScore = 0;
    if (hasEmail) completenessScore += 25;
    else warnings.push("No email address detected for ATS contact field parsing.");

    if (hasPhone) completenessScore += 20;
    else warnings.push("No phone number detected for recruiter contact extraction.");

    if (hasProfileUrl) completenessScore += 15;
    else suggestions.push("Add a LinkedIn, GitHub, or portfolio link to strengthen profile completeness.");

    if (hasExpOrProjHeader) completenessScore += 10;
    else warnings.push("Missing a clear Experience or Projects section header.");

    if (hasSkillsHeader) completenessScore += 8;
    else warnings.push("Missing a dedicated Skills / Technical Skills header.");

    if (hasEduHeader) completenessScore += 7;
    else warnings.push("Missing an Education / Degree section.");

    if (hasDates) completenessScore += 15;
    else warnings.push("Missing standard parseable dates (e.g., Jan 2025 - Present) for timeline extraction.");

    // 2. Contextual Keyword Integration (how many skills/keywords appear inside Experience + Projects)
    const expText = extractEmploymentText(resumeText);
    const projText = extractSectionBlock(
        resumeText,
        /^\s*(?:projects|academic\s+projects|personal\s+projects|key\s+projects|selected\s+projects)\b/i
    );
    const evidenceText = `${expText}\n${projText}`.trim().toLowerCase() || resumeText.toLowerCase();

    let candidateSkills: string[] = [];
    if (targetKeywords && targetKeywords.length > 0) {
        candidateSkills = targetKeywords;
    } else {
        const skillsText = extractSkillsText(resumeText);
        candidateSkills = extractKeywords(skillsText || resumeText);
    }

    const evidenceCanonical = extractCanonicalKeywords(`${expText}\n${projText}`);
    let keywordDensityScore = 0;
    if (candidateSkills.length > 0) {
        const uniqueSkills = Array.from(new Set(candidateSkills)).slice(0, 25);
        const evidenced = uniqueSkills.filter(
            (sk) =>
                evidenceCanonical.normalizedSet.has(sk.toLowerCase()) ||
                hasBoundaryToken(evidenceText, sk)
        );
        const unEvidenced = uniqueSkills.filter(
            (sk) =>
                !evidenceCanonical.normalizedSet.has(sk.toLowerCase()) &&
                !hasBoundaryToken(evidenceText, sk)
        );
        keywordDensityScore = Math.round((evidenced.length / uniqueSkills.length) * 100);
        if (!targetKeywords && unEvidenced.length > 0) {
            suggestions.push(
                `Demonstrate listed skills inside experience/project bullets: ${unEvidenced.slice(0, 5).join(", ")}.`
            );
        }
    }

    // 3. Per-Section Diagnostics
    const summaryText = extractSectionBlock(
        resumeText,
        /^\s*(?:summary|professional\s+summary|career\s+objective|objective|profile)\b/i
    );
    const summaryWords = summaryText.trim() ? summaryText.trim().split(/\s+/).length : 0;
    let summaryScore = 20;
    if (summaryWords > 0) {
        summaryScore = 70;
        if (summaryWords >= 20 && summaryWords <= 75) summaryScore += 20;
        else if (summaryWords < 20) {
            summaryScore -= 10;
            suggestions.push("Expand your Professional Summary to 20-60 words targeting your desired role.");
        } else {
            suggestions.push("Tighten your Professional Summary to under 75 words for fast recruiter scanning.");
        }
        if (detectQuantification(summaryText) || extractKeywords(summaryText).length >= 3) {
            summaryScore = Math.min(100, summaryScore + 10);
        }
    } else {
        suggestions.push("Add a concise 2-3 sentence Professional Summary at the top of your resume.");
    }

    let projectsScore = 25;
    if (projText.trim().length > 0) {
        const projWords = projText.trim().split(/\s+/).length;
        const projBullets = (projText.match(/(?:^|\n)\s*[•\-*]/g) || []).length;
        const projQuant = detectQuantification(projText);
        projectsScore = 55;
        if (projBullets >= 2) projectsScore += 15;
        else suggestions.push("Use bullet points under Projects describing architecture, stack, and outcomes.");
        if (projWords >= 40) projectsScore += 15;
        if (projQuant) projectsScore += 15;
        else suggestions.push("Add measurable outcomes (users, latency, accuracy %, scale) inside your Project bullets.");
        projectsScore = Math.min(100, projectsScore);
    } else {
        suggestions.push("Add a Projects section highlighting practical builds and technologies used.");
    }

    const totalWords = resumeText.trim().split(/\s+/).filter(Boolean).length;
    if (totalWords < 220) {
        warnings.push(`Resume word count is low (${totalWords} words); aim for 350-800 words of concrete detail.`);
    } else if (totalWords > 1100) {
        suggestions.push(`Resume is wordy (${totalWords} words); tighten bullet phrasing for 1-2 page readability.`);
    }

    if (resumeText.includes("|") && (resumeText.match(/\|/g) || []).length > 8) {
        suggestions.push("Avoid excessive pipe/table column separators that can scramble Workday/Greenhouse parsers.");
    }

    if (weakVerbsList.length > 0) {
        suggestions.push(`Replace passive verbs (${weakVerbsList.slice(0, 4).join(", ")}) with action verbs like Engineered, Architected, Automated.`);
    }
    if (!detectQuantification(resumeText)) {
        warnings.push("No quantified metrics detected (%, x speedup, user/request counts, revenue, latency).");
    }
    if (missingKeywords.length > 0) {
        warnings.push(`Missing target JD keywords: ${missingKeywords.slice(0, 6).join(", ")}`);
    }

    return {
        keywordDensityScore: Math.min(100, Math.max(0, keywordDensityScore)),
        completenessScore: Math.min(100, Math.max(0, completenessScore)),
        sectionScores: {
            summary: Math.round(summaryScore),
            experience: Math.round(expScore),
            skills: Math.round(skillsScore),
            projects: Math.round(projectsScore),
            education: Math.round(eduScore),
        },
        warnings: Array.from(new Set(warnings)),
        suggestions: Array.from(new Set(suggestions)),
    };
}

// ----------------------------------------------------------------------------
// MODE 1: RESUME QUALITY SCORE (NO JD REQUIRED)
// ----------------------------------------------------------------------------
export function analyzeResumeQuality(resumeText: string): ATSResult {
    if (!resumeText || resumeText.trim().length === 0) {
        return {
            mode: "Quality",
            finalScore: 0,
            breakdown: [],
            flags: { missingKeywords: [], weakVerbs: [], noQuantification: false, lowWordCount: false, missingEducation: false, experienceGap: false }
        };
    }

    const weights = ATS_SCORING_CONFIG.qualityWeights;

    // 1. Formatting & Structure
    const { score: formatScore, lowWordCount } = calculateFormattingScore(resumeText, false);

    // 2. Experience Clarity
    const expScore = calculateExperienceClarity(resumeText);
    const weakVerbsList = countWeakVerbs(resumeText);

    // 3. Impact & Metrics
    const noQuantification = !detectQuantification(resumeText);
    const quantMatches = (resumeText.match(/(\d+[xX×]|\d+%|\+\d+%|\$[\d,.]+[KkMmBb]?|\b(?:doubled|tripled|quadrupled)\b|\d+\s*(?:users|clients|customers|revenue|dollars|projects|systems|teams|engineers|features|releases|services|applications|updates|requests|transactions|events|records|downloads|stars|workshops|members|students))/gi) || []).length;
    let impactScore: number;
    if (quantMatches === 0) impactScore = 20;
    else if (quantMatches <= 2) impactScore = 55;
    else if (quantMatches <= 5) impactScore = 80;
    else impactScore = 100;

    // 4. Skills Coverage
    let skillsScore: number;
    if (!detectSkillsSection(resumeText)) {
        skillsScore = 20;
    } else {
        const skillsText = extractSkillsText(resumeText);
        const skillCount = countSkillEntries(skillsText);
        if (skillCount < 5) skillsScore = 60;
        else if (skillCount < 10) skillsScore = 80;
        else skillsScore = 100;
    }

    // 5. Education Presence
    let eduScore = 100;
    if (!detectEducation(resumeText)) eduScore = 20;

    const finalScore =
        (formatScore * weights.formatting) +
        (expScore * weights.experience) +
        (impactScore * weights.impact) +
        (skillsScore * weights.skills) +
        (eduScore * weights.education);

    const rich = computeRichAtsSignals({
        resumeText,
        expScore,
        skillsScore,
        eduScore,
        impactScore,
        weakVerbsList,
        missingKeywords: [],
    });

    return {
        mode: "Quality",
        finalScore: Math.round(finalScore),
        breakdown: [
            { label: "Formatting & Structure", weight: "35%", score: Math.round(formatScore) },
            { label: "Experience Clarity", weight: "25%", score: Math.round(expScore) },
            { label: "Impact & Metrics", weight: "20%", score: Math.round(impactScore) },
            { label: "Skills Coverage", weight: "10%", score: Math.round(skillsScore) },
            { label: "Education Presence", weight: "10%", score: Math.round(eduScore) }
        ],
        flags: {
            missingKeywords: [],
            weakVerbs: weakVerbsList,
            noQuantification,
            lowWordCount,
            missingEducation: eduScore < 50,
            experienceGap: false
        },
        keywordDensityScore: rich.keywordDensityScore,
        impactScore: Math.round(impactScore),
        completenessScore: rich.completenessScore,
        sectionScores: rich.sectionScores,
        warnings: rich.warnings,
        suggestions: rich.suggestions,
    };
}

// ----------------------------------------------------------------------------
// MODE 2: ATS MATCH SCORE (JD REQUIRED) - WITH REQUIRED VS PREFERRED WEIGHTING
// ----------------------------------------------------------------------------
export function analyzeResumeMatch(resumeText: string, jobDescription: string): ATSResult {
    if (!jobDescription || jobDescription.trim().length === 0) {
        return {
            mode: "Match",
            finalScore: 0,
            breakdown: [],
            flags: { missingKeywords: [], weakVerbs: [], noQuantification: false, lowWordCount: false, missingEducation: false, experienceGap: false }
        };
    }

    const weights = ATS_SCORING_CONFIG.matchWeights;

    // 1. Technical Keyword Extraction & Required vs Preferred Weighting
    const jdKeywords = extractKeywords(jobDescription);
    const resumeNorm = normalizeText(resumeText);
    const resumeCanonical = extractCanonicalKeywords(resumeText);

    // Identify required section keywords (if JD contains "Required" or "Requirements")
    const reqSectionMatch = jobDescription.match(/(?:required\s+skills|requirements|basic\s+qualifications|core\s+tech)([\s\S]*?)(?:preferred|nice\s+to\s+have|responsibilities|$)/i);
    const reqSectionText = reqSectionMatch ? reqSectionMatch[1] : "";
    const reqKeywordsSet = new Set(extractKeywords(reqSectionText).map((k) => k.toLowerCase()));

    let matchedWeightedScore = 0;
    let maxWeightedScore = 0;
    const missingKeywords: string[] = [];

    for (const keyword of jdKeywords) {
        const lowerKw = keyword.toLowerCase();
        const isRequired = reqKeywordsSet.has(lowerKw);
        const weight = isRequired ? weights.requiredSkillMultiplier : weights.preferredSkillMultiplier;
        maxWeightedScore += weight;

        if (resumeCanonical.normalizedSet.has(lowerKw) || hasBoundaryToken(resumeNorm, lowerKw)) {
            matchedWeightedScore += weight;
        } else {
            // Only add technical non-boilerplate keywords to missing list
            if (!MASTER_STOP_WORDS.has(lowerKw)) {
                missingKeywords.push(keyword);
            }
        }
    }

    let keywordScore = maxWeightedScore > 0 ? (matchedWeightedScore / maxWeightedScore) * 100 : 0;
    keywordScore = Math.min(100, Math.max(0, keywordScore));

    // 2. Formatting & Parseability
    const { score: formatScore, lowWordCount } = calculateFormattingScore(resumeText, true);
    const noQuantification = !detectQuantification(resumeText);
    const quantMatches = (resumeText.match(/(\d+[xX×]|\d+%|\+\d+%|\$[\d,.]+[KkMmBb]?|\b(?:doubled|tripled|quadrupled)\b|\d+\s*(?:users|clients|customers|revenue|dollars|projects|systems|teams|engineers|features|releases|services|applications|updates|requests|transactions|events|records|downloads|stars|workshops|members|students))/gi) || []).length;
    const impactScore =
        quantMatches === 0 ? 20 : quantMatches <= 2 ? 55 : quantMatches <= 5 ? 80 : 100;

    // 3. Calibrated Experience Relevance
    const { score: experienceScore, gap: experienceGap } = calculateATSExperienceScore(resumeText, jobDescription);

    // 4. Education & Certifications
    let educationScore = 10;
    let missingEducation = false;

    const jdNeedsEdu = detectEducation(jobDescription);
    const resumeHasEdu = detectEducation(resumeText);

    if (jdNeedsEdu) {
        if (resumeHasEdu) {
            educationScore = 100;
        } else {
            educationScore = 0;
            missingEducation = true;
        }
    } else if (resumeHasEdu) {
        educationScore = 100;
    }

    const weakVerbsList = countWeakVerbs(resumeText);

    let finalScore =
        (keywordScore * weights.keywords) +
        (formatScore * weights.formatting) +
        (experienceScore * weights.experience) +
        (educationScore * weights.education);

    if (finalScore > 95 && (missingKeywords.length > 0 || missingEducation || experienceGap)) {
        finalScore = Math.min(finalScore, 95);
    }

    const rich = computeRichAtsSignals({
        resumeText,
        expScore: experienceScore,
        skillsScore: keywordScore,
        eduScore: educationScore,
        impactScore,
        weakVerbsList,
        missingKeywords: missingKeywords.slice(0, 15),
        targetKeywords: jdKeywords,
    });

    return {
        mode: "Match",
        finalScore: Math.round(finalScore),
        breakdown: [
            { label: "Keyword Match", weight: "40%", score: Math.round(keywordScore) },
            { label: "Formatting", weight: "25%", score: Math.round(formatScore) },
            { label: "Experience", weight: "20%", score: Math.round(experienceScore) },
            { label: "Education", weight: "15%", score: Math.round(educationScore) }
        ],
        flags: {
            missingKeywords: missingKeywords.slice(0, 15),
            weakVerbs: weakVerbsList,
            noQuantification,
            lowWordCount,
            missingEducation,
            experienceGap
        },
        keywordDensityScore: rich.keywordDensityScore,
        impactScore: Math.round(impactScore),
        completenessScore: rich.completenessScore,
        sectionScores: rich.sectionScores,
        warnings: rich.warnings,
        suggestions: rich.suggestions,
    };
}

import { NextResponse } from "next/server";
import { verifyAuthOrInternalJwt } from "@/lib/verifyInternalJwt";
import { callUnifiedLlm, hasAnyLlmProviderConfigured } from "@/lib/llmClient";
import { checkEndpointRateLimit, rateLimitExceededResponse } from "@/lib/apiRateLimit";
import { checkAndConsumePlanQuota, planLimitExceededResponse } from "@/lib/entitlements";
import {
    RESUME_OPTIMIZER_PERSONA,
    HALLUCINATION_GUARDRAIL,
    OUTPUT_FORMAT_PLAIN,
    AI_IMPROVE_MODEL_PARAMS,
    OptimizerMode,
    buildOptimizerPrompt
} from "@/lib/promptTemplates";

export async function POST(req: Request) {
    let uid = "";
    try {
        const decoded = await verifyAuthOrInternalJwt(req);
        uid = decoded.uid;
    } catch (authError: unknown) {
        const msg = authError instanceof Error ? authError.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: 401 });
    }

    const rate = checkEndpointRateLimit(uid, "ai_improve", 20);
    if (!rate.allowed) {
        return rateLimitExceededResponse(rate.retryAfterSeconds);
    }

    if (!req.headers.get("x-internal-auth")) {
        const quota = await checkAndConsumePlanQuota(uid, "ai_combined");
        if (!quota.allowed) {
            return planLimitExceededResponse(quota);
        }
    }

    if (!hasAnyLlmProviderConfigured()) {
        return NextResponse.json({ error: "No AI provider key is configured." }, { status: 500 });
    }

    try {
        const body = await req.json();
        const { section, content, jobDescription, mode } = body;

        // 1. Validate Input
        if (!content || typeof content !== "string" || content.trim() === "") {
            return NextResponse.json({ error: "Content cannot be empty." }, { status: 400 });
        }

        if (content.length > 2000) {
            return NextResponse.json({ error: "Content exceeds the 2000 character limit." }, { status: 400 });
        }

        if (jobDescription !== undefined && (typeof jobDescription !== "string" || jobDescription.length > 5000)) {
            return NextResponse.json({ error: "Job description must be a string under 5000 characters." }, { status: 400 });
        }

        const validSections = ["summary", "experience", "projects", "achievements", "certifications"];
        if (!section || !validSections.includes(section)) {
            return NextResponse.json({ error: "Invalid section specified." }, { status: 400 });
        }

        const validModes: OptimizerMode[] = ["ats", "impact", "concise", "action-verbs", "jd-align"];
        if (mode !== undefined && !validModes.includes(mode as OptimizerMode)) {
            return NextResponse.json({ error: "Invalid optimization mode specified." }, { status: 400 });
        }

        if (mode === "jd-align" && (!jobDescription || jobDescription.trim().length < 20)) {
            return NextResponse.json(
                { error: "A job description is required for JD Align optimization mode." },
                { status: 400 }
            );
        }

        // 2. Construct Prompt dynamically
        const userPrompt = buildOptimizerPrompt(section, content, mode as OptimizerMode | undefined, jobDescription);


        // 3. Call LLM across Groq -> Gemini -> OpenRouter backup
        const improvedContent = await callUnifiedLlm({
            temperature: AI_IMPROVE_MODEL_PARAMS.temperature,
            maxTokens: AI_IMPROVE_MODEL_PARAMS.max_tokens,
            messages: [
                {
                    role: "system",
                    content: `${RESUME_OPTIMIZER_PERSONA} ${OUTPUT_FORMAT_PLAIN} ${HALLUCINATION_GUARDRAIL}`
                },
                {
                    role: "user",
                    content: userPrompt
                }
            ]
        });

        if (!improvedContent) {
            return NextResponse.json({ error: "Failed to communicate with AI provider." }, { status: 502 });
        }

        return NextResponse.json({ improvedContent });

    } catch (error) {
        console.error("AI Improvement Error:", error);
        return NextResponse.json({ error: "An unexpected error occurred processing your request." }, { status: 500 });
    }
}

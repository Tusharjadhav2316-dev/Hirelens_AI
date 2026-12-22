import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verifyAuth";
import { callUnifiedLlm, hasAnyLlmProviderConfigured } from "@/lib/llmClient";
import { checkEndpointRateLimit, rateLimitExceededResponse } from "@/lib/apiRateLimit";
import { checkAndConsumePlanQuota, planLimitExceededResponse } from "@/lib/entitlements";
import { ATS_EXPERT_PERSONA, HALLUCINATION_GUARDRAIL, OUTPUT_FORMAT_PLAIN, AI_JD_REFINE_MODEL_PARAMS } from "@/lib/promptTemplates";

export async function POST(req: Request) {
    let uid = "";
    try {
        const decoded = await verifyAuth(req);
        uid = decoded.uid;
    } catch {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rate = checkEndpointRateLimit(uid, "jd_refine", 20);
    if (!rate.allowed) {
        return rateLimitExceededResponse(rate.retryAfterSeconds);
    }

    const quota = await checkAndConsumePlanQuota(uid, "ai_combined");
    if (!quota.allowed) {
        return planLimitExceededResponse(quota);
    }

    if (!hasAnyLlmProviderConfigured()) {
        return NextResponse.json({ error: "No AI provider key is configured." }, { status: 500 });
    }

    try {
        const body = await req.json();
        const { resumeText, jobDescription } = body;

        // 1. Validate Input
        if (!resumeText || typeof resumeText !== "string" || resumeText.trim() === "") {
            return NextResponse.json({ error: "Resume content is missing or invalid." }, { status: 400 });
        }

        if (!jobDescription || typeof jobDescription !== "string" || jobDescription.trim() === "") {
            return NextResponse.json({ error: "Job description is missing or invalid." }, { status: 400 });
        }

        if (resumeText.length > 10000 || jobDescription.length > 10000) {
            return NextResponse.json({ error: "Input exceeds the character limit." }, { status: 400 });
        }

        // 2. Call LLM across Groq -> Gemini -> OpenRouter backup
        const refinedInsights = await callUnifiedLlm({
            temperature: AI_JD_REFINE_MODEL_PARAMS.temperature,
            maxTokens: AI_JD_REFINE_MODEL_PARAMS.max_tokens,
            messages: [
                {
                    role: "system",
                    content: `${ATS_EXPERT_PERSONA} ${HALLUCINATION_GUARDRAIL} ${OUTPUT_FORMAT_PLAIN} Provide actionable but factual suggestions. Respond in structured paragraphs.`
                },
                {
                    role: "user",
                    content: `--- RESUME TEXT ---\n${resumeText}\n\n--- JOB DESCRIPTION ---\n${jobDescription}`
                }
            ]
        });

        if (!refinedInsights) {
            return NextResponse.json({ error: "Failed to communicate with AI provider." }, { status: 502 });
        }

        return NextResponse.json({ refinedInsights });

    } catch (error) {
        console.error("JD Refine Error:", error);
        return NextResponse.json({ error: "An unexpected error occurred processing your request." }, { status: 500 });
    }
}

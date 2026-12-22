import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verifyAuth";
import { callUnifiedLlm, hasAnyLlmProviderConfigured } from "@/lib/llmClient";
import { checkEndpointRateLimit, rateLimitExceededResponse } from "@/lib/apiRateLimit";
import { checkAndConsumePlanQuota, planLimitExceededResponse } from "@/lib/entitlements";
import { AI_INSIGHTS_SYSTEM_PROMPT, AI_INSIGHTS_MODEL_PARAMS } from "@/lib/promptTemplates";

export async function POST(req: Request) {
    let uid = "";
    try {
        const decoded = await verifyAuth(req);
        uid = decoded.uid;
    } catch {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rate = checkEndpointRateLimit(uid, "ai_insights", 20);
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
        const { resumeText, jobDescription, atsBreakdown, mode } = body;

        if (!resumeText || typeof resumeText !== "string" || resumeText.trim() === "") {
            return NextResponse.json({ error: "Resume text is required." }, { status: 400 });
        }

        const isMatchMode = mode === "Match" && jobDescription;

        const prompt = `
        Analyze the following resume and ATS breakdown. Provide 3-5 concise, highly actionable improvement suggestions targeting the weakest areas shown in the ATS scoring breakdown.
        
        Resume:
        ${resumeText.substring(0, 3000)}...
        
        ${isMatchMode ? `Job Description:\n${jobDescription.substring(0, 3000)}` : ""}
        
        ATS Score Breakdown (Mode: ${mode}):
        ${JSON.stringify(atsBreakdown)}
        
        Provide 3-5 concise, highly actionable bullet points on how to improve this resume's ATS score, tone, and ${isMatchMode ? "keyword optimization for this specific job" : "overall formatting quality"}. Focus on the weakest areas identified in the breakdown. Do not use generic advice, be highly specific to the text provided. Only return the bullet points. No markdown formatting other than bullet points (* or -).
        `;

        const insights = await callUnifiedLlm({
            temperature: AI_INSIGHTS_MODEL_PARAMS.temperature,
            maxTokens: AI_INSIGHTS_MODEL_PARAMS.max_tokens,
            timeoutMs: 20000,
            messages: [
                { role: "system", content: AI_INSIGHTS_SYSTEM_PROMPT },
                { role: "user", content: prompt }
            ]
        });

        if (!insights) {
            console.error("AI Insights failed across all configured providers.");
            return NextResponse.json({ error: "Unable to generate AI Insights at this moment. Please try again shortly." }, { status: 502 });
        }

        return NextResponse.json({ insights });

    } catch (error) {
        console.error("AI Insights Fatal Error:", error);
        return NextResponse.json({ error: "An unexpected error occurred processing your request." }, { status: 500 });
    }
}

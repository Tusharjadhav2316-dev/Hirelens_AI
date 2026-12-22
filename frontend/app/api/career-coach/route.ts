import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verifyAuth";
import { hasAnyLlmProviderConfigured, streamUnifiedLlm, LlmChatMessage } from "@/lib/llmClient";
import { checkEndpointRateLimit, rateLimitExceededResponse } from "@/lib/apiRateLimit";
import { checkAndConsumePlanQuota, planLimitExceededResponse } from "@/lib/entitlements";
import { CAREER_COACH_SYSTEM_PROMPT, CAREER_COACH_MODEL_PARAMS } from "@/lib/promptTemplates";
import { ChatMessage, trimConversationHistory, buildJDContextBlock } from "@/lib/careerCoachService";

// Explicitly restrict client message roles to user and assistant (no client system messages)
const CLIENT_MESSAGE_ROLES = ["user", "assistant"];

export async function POST(req: Request) {
    // 1. Authentication check via Firebase Admin SDK
    let uid = "";
    try {
        const decoded = await verifyAuth(req);
        uid = decoded.uid;
    } catch {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rate = checkEndpointRateLimit(uid, "career_coach", 25);
    if (!rate.allowed) {
        return rateLimitExceededResponse(rate.retryAfterSeconds);
    }

    const quota = await checkAndConsumePlanQuota(uid, "ai_combined");
    if (!quota.allowed) {
        return planLimitExceededResponse(quota);
    }

    // 2. Check configured LLM providers
    if (!hasAnyLlmProviderConfigured()) {
        return NextResponse.json({ error: "No AI provider key is configured." }, { status: 500 });
    }

    // 3. Parse and validate request body
    let body: {
        messages?: Array<{ role?: string; content?: string }>;
        resumeContext?: unknown;
        atsContext?: unknown;
        jobDescription?: unknown;
    };
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: "Invalid JSON in request body." }, { status: 400 });
    }

    const { messages, resumeContext, atsContext, jobDescription } = body;

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
        return NextResponse.json({ error: "Messages array is required and cannot be empty." }, { status: 400 });
    }

    for (const msg of messages) {
        if (
            !msg ||
            typeof msg !== "object" ||
            typeof msg.role !== "string" ||
            !CLIENT_MESSAGE_ROLES.includes(msg.role) ||
            typeof msg.content !== "string"
        ) {
            return NextResponse.json(
                { error: "Each message must have a valid role ('user' or 'assistant') and string content." },
                { status: 400 }
            );
        }
        if (msg.content.length > 4000) {
            return NextResponse.json({ error: "Message content exceeds the 4000 character limit." }, { status: 400 });
        }
    }

    if (resumeContext !== undefined && typeof resumeContext !== "string") {
        return NextResponse.json({ error: "Resume context must be a string." }, { status: 400 });
    }

    if (atsContext !== undefined && typeof atsContext !== "string") {
        return NextResponse.json({ error: "ATS context must be a string." }, { status: 400 });
    }

    if (jobDescription !== undefined && (typeof jobDescription !== "string" || jobDescription.length > 5000)) {
        return NextResponse.json({ error: "Job description must be a string under 5000 characters." }, { status: 400 });
    }

    // 4. Build system context string
    let systemContent = CAREER_COACH_SYSTEM_PROMPT;
    if (resumeContext && resumeContext.trim().length > 0) {
        systemContent += "\n\n" + resumeContext.trim();
    }
    if (atsContext && atsContext.trim().length > 0) {
        systemContent += "\n\n" + atsContext.trim();
    }
    if (jobDescription && typeof jobDescription === "string" && jobDescription.trim().length >= 20) {
        const jdBlock = buildJDContextBlock(jobDescription);
        if (jdBlock) {
            systemContent += "\n\n" + jdBlock;
        }
    }

    // 5. Trim conversation history (server-side enforcement: 8 turns max)
    const trimmedMessages = trimConversationHistory(messages as ChatMessage[], 8);

    // 6. Build OpenRouter messages array
    const llmMessages: LlmChatMessage[] = [
        { role: "system", content: systemContent },
        ...trimmedMessages.map((msg) => ({
            role: (msg.role === "assistant" ? "assistant" : "user") as "user" | "assistant",
            content: msg.content,
        })),
    ];

    // 7. Stream tokens via Groq -> Gemini -> OpenRouter backup
    const readable = await streamUnifiedLlm({
        messages: llmMessages,
        temperature: CAREER_COACH_MODEL_PARAMS.temperature,
        maxTokens: CAREER_COACH_MODEL_PARAMS.max_tokens,
    });

    if (!readable) {
        return NextResponse.json({ error: "Failed to communicate with AI provider." }, { status: 502 });
    }

    // 8. Return streaming text response
    return new Response(readable, {
        headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Transfer-Encoding": "chunked",
            "Cache-Control": "no-cache",
            "X-Content-Type-Options": "nosniff"
        }
    });
}

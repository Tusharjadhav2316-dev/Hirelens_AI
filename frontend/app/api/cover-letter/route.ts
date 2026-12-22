import { NextResponse } from "next/server";
import { verifyAuthOrInternalJwt } from "@/lib/verifyInternalJwt";
import { callUnifiedLlm, hasAnyLlmProviderConfigured } from "@/lib/llmClient";
import { checkEndpointRateLimit, rateLimitExceededResponse } from "@/lib/apiRateLimit";
import { checkAndConsumePlanQuota, planLimitExceededResponse } from "@/lib/entitlements";
import { HALLUCINATION_GUARDRAIL, OUTPUT_FORMAT_PLAIN } from "@/lib/promptTemplates";

export async function POST(req: Request) {
    let uid = "";
    try {
        const decoded = await verifyAuthOrInternalJwt(req);
        uid = decoded.uid;
    } catch (authError: unknown) {
        const msg = authError instanceof Error ? authError.message : "Unauthorized";
        return NextResponse.json({ error: msg }, { status: 401 });
    }

    const rate = checkEndpointRateLimit(uid, "cover_letter", 20);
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
        const { action } = body;

        let prompt = "";

        if (action === "generate") {
            const { resumeText, customInput, jobTitle, companyName, jobDescription, tone } = body;

            const cleanJobTitle = (jobTitle || "").trim() || "Software Engineer";
            const cleanCompany = (companyName || "").trim() || "Target Company";
            const cleanInput = (resumeText || customInput || "").trim() || "Experienced Software Engineering Candidate";

            prompt = `
You are an expert executive career coach and cover letter writer.
Write a highly professional, engaging, and customized cover letter for a candidate applying to the position of "${cleanJobTitle}" at "${cleanCompany}".

Tone: ${tone || "Professional and Confident"}

Source Material:
Candidate Details:
${cleanInput.substring(0, 3000)}

${jobDescription ? `Job Description:\n${jobDescription.substring(0, 3000)}` : ""}

Instructions:
1. Always follow this structured format:
   - Greeting (e.g., Dear Hiring Manager,)
   - Opening paragraph (hook the reader, express enthusiasm for the role and company)
   - Skills alignment paragraph (connect the candidate's core strengths to the role's requirements)
   - Impact paragraph (highlight 1-2 major achievements that prove value, use quantification if available)
   - Company alignment paragraph (explain why they want to work specifically at this company)
   - Closing paragraph (call to action, express eagerness to discuss further)
   - Signature (Sincerely, [Candidate Name])
2. Maintain a strict 300–450 word limit.
3. ${jobDescription ? "Extract key technical terms from the Job Description and ensure at least 3 are referenced naturally." : ""}
4. The tone must affect sentence strength, formality, and confidence level.
5. Avoid repetition. Avoid generic fluff phrases. Do NOT use fake placeholders like [Insert Insert] or [Your Name] when the candidate name is present in Candidate Details. If candidate name is present (e.g., Tushar Jadhav), sign with that exact name: "Sincerely,\nTushar Jadhav".
6. ${OUTPUT_FORMAT_PLAIN}
7. ${HALLUCINATION_GUARDRAIL}
            `.trim();
        } else if (action === "improve" || action === "shorten" || action === "impactful") {
            const { currentText } = body;

            if (!currentText) {
                return NextResponse.json({ error: "Current text is required to improve." }, { status: 400 });
            }

            let modificationInstruction = "";
            if (action === "improve") {
                modificationInstruction = "Enhance the text with stronger verbs, better quantification, improved clarity, and sentence tightening. Do NOT rewrite completely; enhance and polish the existing structure.";
            } else if (action === "shorten") {
                modificationInstruction = "Shorten the text. Remove redundant words, fluff, and overly wordy sentences while maintaining the core message and professional tone.";
            } else if (action === "impactful") {
                modificationInstruction = "Make the text highly impactful. Use strong action verbs, emphasize results and metrics, and ensure the tone is confident and authoritative. Do not add fake facts, just elevate the presentation of existing ones.";
            }

            prompt = `
You are an expert editor and career coach.
Review and edit the following cover letter content based on the instruction below.

Instruction: ${modificationInstruction}

Current Text:
${currentText.substring(0, 4000)}

Output ONLY the edited cover letter text. Keep the same exact paragraph structure if possible. No markdown, no preambles, no conversational filler.
            `.trim();
        } else {
            return NextResponse.json({ error: "Invalid action specified." }, { status: 400 });
        }

        const content = await callUnifiedLlm({
            temperature: 0.4,
            maxTokens: 1500,
            messages: [{ role: "user", content: prompt }],
        });

        if (!content) {
            console.error("Cover Letter AI failed across all configured providers.");
            return NextResponse.json({ error: "Failed to communicate with AI provider." }, { status: 502 });
        }

        return NextResponse.json({ content, coverLetter: content });

    } catch (error: unknown) {
        console.error("Cover Letter AI Error:", error);
        return NextResponse.json({ error: "An unexpected error occurred processing your request." }, { status: 500 });
    }
}

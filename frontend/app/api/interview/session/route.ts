import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verifyAuth";
import { checkEndpointRateLimit, rateLimitExceededResponse } from "@/lib/apiRateLimit";
import { checkAndConsumePlanQuota, planLimitExceededResponse } from "@/lib/entitlements";
import {
  containsForbiddenMedia,
  createFirestoreSessionStore,
  createHttpPythonClient,
  executeCreateSession,
  executeDeleteSession,
  executeGetSession,
  executeListSessions,
  getAdminDb,
} from "@/lib/interviewServerEngine";
import {
  InterviewTrainerSession,
  TrainerAnswerRecord,
  QuestionAskedRecord,
} from "@/types/agent";

const store = createFirestoreSessionStore();
const python = createHttpPythonClient();

function isAuthErr(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || "");
  return msg.includes("Authorization") || msg.includes("token");
}

function getErrMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

// -----------------------------------------------------------------------------
// GET: List recent sessions or retrieve a single session by sessionId
// -----------------------------------------------------------------------------
export async function GET(req: NextRequest) {
  try {
    const decodedToken = await verifyAuth(req);
    const uid = decodedToken.uid;

    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get("sessionId");

    if (sessionId) {
      const res = await executeGetSession(uid, sessionId, { store });
      return NextResponse.json(res.body, { status: res.status });
    }

    const limit = parseInt(searchParams.get("limit") || "20", 10);
    const res = await executeListSessions(uid, limit, { store });
    return NextResponse.json(res.body, { status: res.status });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrMessage(error, "Unauthorized") },
      { status: isAuthErr(error) ? 401 : 500 }
    );
  }
}

// -----------------------------------------------------------------------------
// POST: Canonical server-authoritative session creation via /interview/plan
// -----------------------------------------------------------------------------
export async function POST(req: NextRequest) {
  try {
    const decodedToken = await verifyAuth(req);
    const uid = decodedToken.uid;
    const rate = checkEndpointRateLimit(uid, "interview_session_create", 15);
    if (!rate.allowed) {
      return rateLimitExceededResponse(rate.retryAfterSeconds);
    }
    const body = await req.json();

    const requestedMode = String(
      body?.interviewMode ||
      body?.interview_mode ||
      body?.mode ||
      body?.interviewType ||
      body?.interview_type ||
      ""
    ).toLowerCase();

    if (
      requestedMode === "company_specific" ||
      requestedMode === "custom" ||
      requestedMode === "role_specific"
    ) {
      const modeQuota = await checkAndConsumePlanQuota(uid, "interview_company");
      if (!modeQuota.allowed) {
        return planLimitExceededResponse(modeQuota);
      }
    }

    const sessionQuota = await checkAndConsumePlanQuota(uid, "interview_session");
    if (!sessionQuota.allowed) {
      return planLimitExceededResponse(sessionQuota);
    }

    const res = await executeCreateSession(uid, body, { store, python });
    return NextResponse.json(res.body, { status: res.status });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrMessage(error, "Failed to create session") },
      { status: isAuthErr(error) ? 401 : 500 }
    );
  }
}

// -----------------------------------------------------------------------------
// PATCH: Backward-compatible lifecycle endpoint (new Room uses /session/{id}/answer & /complete)
// -----------------------------------------------------------------------------
export async function PATCH(req: NextRequest) {
  try {
    const decodedToken = await verifyAuth(req);
    const uid = decodedToken.uid;
    const db = getAdminDb();

    const { searchParams } = new URL(req.url);
    let sessionId = searchParams.get("sessionId");
    const body = await req.json();
    if (!sessionId && (body.sessionId || body.session_id)) {
      sessionId = body.sessionId || body.session_id;
    }

    if (!sessionId) {
      return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
    }

    if (containsForbiddenMedia(body)) {
      return NextResponse.json(
        { error: "Forbidden media keys detected. Audio and video raw streams cannot be persisted in database." },
        { status: 400 }
      );
    }

    const action = body.action as string;
    if (!action || !["append_turn", "update_status", "save_report"].includes(action)) {
      return NextResponse.json(
        { error: "Invalid or missing patch action. Permitted actions: 'append_turn', 'update_status', 'save_report'." },
        { status: 400 }
      );
    }

    const docRef = db.doc(`users/${uid}/interviewTrainerSessions/${sessionId}`);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const session = snap.data() as InterviewTrainerSession;
    const nowIso = new Date().toISOString();

    if (action === "append_turn") {
      const question = body.question as QuestionAskedRecord;
      const answerRecord = body.answer_record as TrainerAnswerRecord;

      if (!question || !answerRecord || !answerRecord.question_id) {
        return NextResponse.json({ error: "Invalid turn payload." }, { status: 400 });
      }

      const existingQIndex = session.questions_asked.findIndex((q) => q.id === question.id);
      if (existingQIndex === -1) {
        session.questions_asked.push(question);
      } else {
        session.questions_asked[existingQIndex] = question;
      }

      const existingAnsIndex = session.answers_given.findIndex((a) => a.question_id === answerRecord.question_id);
      if (existingAnsIndex >= 0) {
        session.answers_given[existingAnsIndex] = { ...answerRecord, submitted_at: nowIso };
      } else {
        session.answers_given.push({ ...answerRecord, submitted_at: nowIso });
        session.question_index += 1;
      }

      session.status = "in_progress";
      session.updated_at = nowIso;

      await docRef.update({
        questions_asked: session.questions_asked,
        answers_given: session.answers_given,
        question_index: session.question_index,
        status: session.status,
        updated_at: nowIso,
      });

      return NextResponse.json({ session });
    } else if (action === "update_status") {
      const newStatus = body.status;
      if (!["setup", "in_progress", "paused", "completed", "abandoned"].includes(newStatus)) {
        return NextResponse.json({ error: `Invalid status: ${newStatus}` }, { status: 400 });
      }
      session.status = newStatus;
      session.updated_at = nowIso;
      if (newStatus === "completed") session.completed_at = nowIso;

      await docRef.update({
        status: newStatus,
        updated_at: nowIso,
        ...(newStatus === "completed" ? { completed_at: nowIso } : {}),
      });
      return NextResponse.json({ session });
    } else if (action === "save_report") {
      const finalReport = body.final_report;
      if (!finalReport || typeof finalReport !== "object") {
        return NextResponse.json({ error: "final_report object is required" }, { status: 400 });
      }
      session.final_report = finalReport;
      session.status = "completed";
      session.completed_at = nowIso;
      session.updated_at = nowIso;

      await docRef.update({
        final_report: finalReport,
        status: "completed",
        completed_at: nowIso,
        updated_at: nowIso,
      });
      return NextResponse.json({ session });
    }

    return NextResponse.json({ error: "Unhandled action" }, { status: 400 });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrMessage(error, "Failed to update session") },
      { status: isAuthErr(error) ? 401 : 500 }
    );
  }
}

// -----------------------------------------------------------------------------
// DELETE: Delete a session document and private answerKeys sub-document
// -----------------------------------------------------------------------------
export async function DELETE(req: NextRequest) {
  try {
    const decodedToken = await verifyAuth(req);
    const uid = decodedToken.uid;
    const { searchParams } = new URL(req.url);
    const sessionId = searchParams.get("sessionId") || "";

    const res = await executeDeleteSession(uid, sessionId, { store });
    return NextResponse.json(res.body, { status: res.status });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrMessage(error, "Failed to delete session") },
      { status: isAuthErr(error) ? 401 : 500 }
    );
  }
}

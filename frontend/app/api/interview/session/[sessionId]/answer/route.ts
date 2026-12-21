import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verifyAuth";
import {
  createFirestoreSessionStore,
  createHttpPythonClient,
  executeSubmitAnswer,
} from "@/lib/interviewServerEngine";

const store = createFirestoreSessionStore();
const python = createHttpPythonClient();

function isAuthErr(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || "");
  return msg.includes("Authorization") || msg.includes("token");
}

function getErrMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const decodedToken = await verifyAuth(req);
    const { sessionId } = await context.params;
    const body = await req.json();
    const res = await executeSubmitAnswer(decodedToken.uid, sessionId, body, { store, python });
    return NextResponse.json(res.body, { status: res.status });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrMessage(error, "Failed to submit answer") },
      { status: isAuthErr(error) ? 401 : 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verifyAuth";
import {
  createFirestoreSessionStore,
  executeDeleteSession,
  executeGetSession,
  executePatchSessionStatus,
} from "@/lib/interviewServerEngine";

const store = createFirestoreSessionStore();

function isAuthErr(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || "");
  return msg.includes("Authorization") || msg.includes("token");
}

function getErrMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const decodedToken = await verifyAuth(req);
    const { sessionId } = await context.params;
    const res = await executeGetSession(decodedToken.uid, sessionId, { store });
    return NextResponse.json(res.body, { status: res.status });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrMessage(error, "Unauthorized") },
      { status: isAuthErr(error) ? 401 : 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const decodedToken = await verifyAuth(req);
    const { sessionId } = await context.params;
    const body = await req.json();
    const res = await executePatchSessionStatus(decodedToken.uid, sessionId, body, { store });
    return NextResponse.json(res.body, { status: res.status });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrMessage(error, "Failed to update session") },
      { status: isAuthErr(error) ? 401 : 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  try {
    const decodedToken = await verifyAuth(req);
    const { sessionId } = await context.params;
    const res = await executeDeleteSession(decodedToken.uid, sessionId, { store });
    return NextResponse.json(res.body, { status: res.status });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrMessage(error, "Failed to delete session") },
      { status: isAuthErr(error) ? 401 : 500 }
    );
  }
}

import { getAdminAuth } from "@/lib/firebaseAdmin";

export interface VerifyAuthOptions {
    checkRevoked?: boolean;
}

export async function verifyAuth(req: Request, options: VerifyAuthOptions = {}) {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        throw new Error("Missing or invalid Authorization header");
    }

    const token = authHeader.substring(7); // Remove "Bearer " prefix
    if (!token) {
        throw new Error("Token missing from Authorization header");
    }

    const auth = getAdminAuth();
    // verifyIdToken rejects expired/forged tokens; checkRevoked additionally enforces refresh-token revocation
    const decodedToken = await auth.verifyIdToken(token, Boolean(options.checkRevoked));
    return decodedToken;
}

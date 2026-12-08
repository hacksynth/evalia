import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth";
import { applyClientCorsHeaders, handleClientCorsPreflight } from "@/server/client-cors";

export async function OPTIONS(request: Request) {
  return handleClientCorsPreflight(request, "GET, POST, OPTIONS");
}

export async function GET(request: Request) {
  const authInstance = await getAuth();
  const response = await toNextJsHandler(authInstance).GET(request);
  return applyClientCorsHeaders(request, response, "GET, POST, OPTIONS");
}

export async function POST(request: Request) {
  const authInstance = await getAuth();
  const response = await toNextJsHandler(authInstance).POST(request);
  return applyClientCorsHeaders(request, response, "GET, POST, OPTIONS");
}

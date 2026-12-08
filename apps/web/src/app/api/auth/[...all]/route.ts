import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth";

export async function GET(request: Request) {
  const authInstance = await getAuth();
  return toNextJsHandler(authInstance).GET(request);
}

export async function POST(request: Request) {
  const authInstance = await getAuth();
  return toNextJsHandler(authInstance).POST(request);
}

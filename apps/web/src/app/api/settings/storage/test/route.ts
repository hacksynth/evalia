import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { getStorageRuntimeInfo, testStorageConnection } from "@/server/storage";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "admin") {
    return NextResponse.json({ error: "Admin permission required" }, { status: 403 });
  }

  const result = await testStorageConnection();
  return NextResponse.json({
    ...result,
    info: getStorageRuntimeInfo(),
  });
}

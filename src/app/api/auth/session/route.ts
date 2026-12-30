import { connection, NextResponse } from "next/server";
import { getSessionUser, isAuthEnabled, isGraphMockMode } from "@/lib/auth";

export async function GET() {
  await connection();
  const authEnabled = isAuthEnabled();
  const isMockMode = isGraphMockMode();

  if (!authEnabled) {
    return NextResponse.json({
      success: true,
      authEnabled: false,
      isMockMode,
      user: null,
    });
  }

  try {
    const user = await getSessionUser();
    return NextResponse.json({
      success: true,
      authEnabled: true,
      isMockMode,
      user,
    });
  } catch {
    return NextResponse.json({
      success: true,
      authEnabled: true,
      isMockMode,
      user: null,
    });
  }
}

import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { calendarService } from "@/lib/microsoft-graph";
import { getErrorMessage } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") || "").trim();

    if (q.length < 2) {
      return NextResponse.json({ success: true, users: [] });
    }

    const users = await calendarService.searchDirectoryUsers(q);

    return NextResponse.json({
      success: true,
      users,
    });
  } catch (error: unknown) {
    console.error("[GET /api/panelists/directory] Error searching directory:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to search employee directory") },
      { status: 500 }
    );
  }
}


import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getErrorMessage } from "@/lib/types";

// Host-TZ-independent helper to compute timezone offset (UTC - Local) in minutes using Intl.DateTimeFormat
function getTimezoneOffsetMinutes(timeZone: string, referenceDate: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(referenceDate);

  const partMap: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      partMap[part.type] = Number(part.value);
    }
  }

  const localAsUtcMs = Date.UTC(
    partMap.year,
    partMap.month - 1,
    partMap.day,
    partMap.hour,
    partMap.minute,
    partMap.second
  );
  return Math.round((referenceDate.getTime() - localAsUtcMs) / 60000);
}

// Helper to convert local working hours into UTC hours based on IANA timezone
function getUtcTimeForLocalTime(localHour: number, localMinute: number, timeZone: string) {
  try {
    const offsetMinutes = getTimezoneOffsetMinutes(timeZone);
    const localStartMinutes = localHour * 60 + localMinute;
    let utcMinutes = (localStartMinutes + offsetMinutes) % (24 * 60);
    if (utcMinutes < 0) utcMinutes += 24 * 60;

    return {
      hour: Math.floor(utcMinutes / 60),
      minute: utcMinutes % 60,
    };
  } catch {
    // Fallback if timezone string is invalid
    return { hour: localHour, minute: localMinute };
  }
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

function generateDefaultWeeklyTemplateJson(timeZone: string) {
  const startUtc = getUtcTimeForLocalTime(9, 0, timeZone);
  const endUtc = getUtcTimeForLocalTime(17, 0, timeZone);

  // Monday through Friday (1 to 5)
  const template = [1, 2, 3, 4, 5].map((dayOfWeek) => ({
    dayOfWeek,
    startHour: startUtc.hour,
    startMinute: startUtc.minute,
    endHour: endUtc.hour,
    endMinute: endUtc.minute,
  }));

  return JSON.stringify(template);
}

export async function GET() {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const panelists = await prisma.user.findMany({
      where: {
        OR: [
          { role: "PANELIST" },
          { isPanelist: true },
          { weeklyTemplateJson: { not: null } },
          { assignedStages: { some: {} } },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        title: true,
        department: true,
        timezone: true,
        avatarUrl: true,
        customMaxInterviewsPerDay: true,
        customMaxInterviewsPerWeek: true,
        customBufferMinutes: true,
        treatTentativeAsBusy: true,
        weeklyTemplateJson: true,
        assignedStages: {
          select: {
            id: true,
            stageId: true,
            stage: {
              select: {
                id: true,
                title: true,
                status: true,
                loop: {
                  select: {
                    id: true,
                    candidateName: true,
                    title: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    });

    return NextResponse.json({ success: true, panelists });
  } catch (error: unknown) {
    console.error("[GET /api/panelists] Error listing panelists:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to fetch panelists") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const {
      name,
      email,
      title,
      department,
      timezone = "Asia/Kolkata",
      avatarUrl,
      customMaxInterviewsPerDay,
      customMaxInterviewsPerWeek,
      customBufferMinutes,
      treatTentativeAsBusy = false,
      enableDefaultTemplate = true,
    } = body;

    if (!name || !name.trim()) {
      return NextResponse.json(
        { success: false, error: "Panelist full name is required." },
        { status: 400 }
      );
    }

    if (!email || !email.trim()) {
      return NextResponse.json(
        { success: false, error: "Panelist corporate email is required." },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Workload limit sanity bounds (guards against NaN and out-of-range inputs)
    const maxDay = clampInt(customMaxInterviewsPerDay, 2, 1, 10);
    const maxWeek = Math.max(maxDay, clampInt(customMaxInterviewsPerWeek, 8, 1, 40));
    const bufferMins = clampInt(customBufferMinutes, 15, 0, 60);

    // Default template calculation
    const weeklyTemplateJson = enableDefaultTemplate
      ? generateDefaultWeeklyTemplateJson(timezone)
      : null;

    const finalAvatar =
      avatarUrl ||
      `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name.trim())}`;

    // Check for existing user
    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existing) {
      if (existing.role === "PANELIST") {
        return NextResponse.json(
          {
            success: false,
            error: `Panelist with email "${normalizedEmail}" is already registered in the pool.`,
          },
          { status: 409 }
        );
      }

      // If user exists as a RECRUITER or ADMIN, update their panelist attributes without wiping role
      const updated = await prisma.user.update({
        where: { id: existing.id },
        data: {
          isPanelist: true,
          title: title || existing.title,
          department: department || existing.department,
          timezone: timezone || existing.timezone,
          customMaxInterviewsPerDay: maxDay,
          customMaxInterviewsPerWeek: maxWeek,
          customBufferMinutes: bufferMins,
          treatTentativeAsBusy: Boolean(treatTentativeAsBusy),
          weeklyTemplateJson: existing.weeklyTemplateJson || weeklyTemplateJson,
        },
        select: {
          id: true,
          name: true,
          email: true,
          title: true,
          department: true,
          timezone: true,
          avatarUrl: true,
          customMaxInterviewsPerDay: true,
          customMaxInterviewsPerWeek: true,
          customBufferMinutes: true,
          treatTentativeAsBusy: true,
          weeklyTemplateJson: true,
        },
      });

      return NextResponse.json({
        success: true,
        message: `${updated.name} has been updated with panelist scheduling privileges.`,
        panelist: updated,
      });
    }

    // Create new panelist record
    const newPanelist = await prisma.user.create({
      data: {
        name: name.trim(),
        email: normalizedEmail,
        role: "PANELIST",
        isPanelist: true,
        title: title ? title.trim() : null,
        department: department ? department.trim() : null,
        timezone,
        avatarUrl: finalAvatar,
        customMaxInterviewsPerDay: maxDay,
        customMaxInterviewsPerWeek: maxWeek,
        customBufferMinutes: bufferMins,
        treatTentativeAsBusy: Boolean(treatTentativeAsBusy),
        weeklyTemplateJson,
      },
      select: {
        id: true,
        name: true,
        email: true,
        title: true,
        department: true,
        timezone: true,
        avatarUrl: true,
        customMaxInterviewsPerDay: true,
        customMaxInterviewsPerWeek: true,
        customBufferMinutes: true,
        treatTentativeAsBusy: true,
        weeklyTemplateJson: true,
      },
    });

    return NextResponse.json({
      success: true,
      message: `Added ${newPanelist.name} to interviewers.`,
      panelist: newPanelist,
    });
  } catch (error: unknown) {
    console.error("[POST /api/panelists] Error onboarding panelist:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to add interviewer.") },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const auth = await requireRole(["RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Panelist ID is required." },
        { status: 400 }
      );
    }

    const panelist = await prisma.user.findUnique({
      where: { id },
      include: { assignedStages: true },
    });

    if (!panelist) {
      return NextResponse.json(
        { success: false, error: "Panelist not found." },
        { status: 404 }
      );
    }

    // Guard: Prevent deleting recruiter/admin accounts from panelist pool
    if (panelist.role !== "PANELIST") {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete ${panelist.name}: Account has primary role "${panelist.role}".`,
        },
        { status: 400 }
      );
    }

    // Guard: Prevent cascade deletion of panelists currently assigned to stages
    if (panelist.assignedStages.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete ${panelist.name}: Panelist is actively assigned to ${panelist.assignedStages.length} stage(s). Reassign or remove them from active stages first.`,
        },
        { status: 400 }
      );
    }

    await prisma.user.delete({ where: { id } });

    return NextResponse.json({
      success: true,
      message: `Panelist ${panelist.name} removed from pool.`,
    });
  } catch (error: unknown) {
    console.error("[DELETE /api/panelists] Error deleting panelist:", error);
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to remove panelist.") },
      { status: 500 }
    );
  }
}


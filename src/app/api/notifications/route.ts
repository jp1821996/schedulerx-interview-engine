import { NextResponse } from "next/server";
import { connection } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getErrorMessage } from "@/lib/types";

export async function GET() {
  await connection();
  const auth = await requireRole(["PANELIST", "RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const scopeToSelf = !auth.bypassed && auth.user.role === "PANELIST";
    const whereClause = scopeToSelf ? { recipientId: auth.user.id } : {};

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: whereClause,
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          recipient: {
            select: { id: true, name: true, role: true },
          },
        },
      }),
      prisma.notification.count({
        where: { ...whereClause, readAt: null },
      }),
    ]);

    return NextResponse.json({
      success: true,
      unreadCount,
      notifications,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to load notifications.") },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const auth = await requireRole(["PANELIST", "RECRUITER", "ADMIN"]);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json().catch(() => ({}));
    const { id, markAllRead } = body as { id?: string; markAllRead?: boolean };
    const scopeToSelf = !auth.bypassed && auth.user.role === "PANELIST";

    if (markAllRead) {
      await prisma.notification.updateMany({
        where: {
          ...(scopeToSelf ? { recipientId: auth.user.id } : {}),
          readAt: null,
        },
        data: { readAt: new Date() },
      });
      return NextResponse.json({ success: true, message: "All notifications marked as read." });
    }

    if (!id) {
      return NextResponse.json({ success: false, error: "Notification id is required." }, { status: 400 });
    }

    const existing = await prisma.notification.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Notification not found." }, { status: 404 });
    }

    if (scopeToSelf && existing.recipientId !== auth.user.id) {
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }

    await prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: getErrorMessage(error, "Failed to update notification.") },
      { status: 500 }
    );
  }
}

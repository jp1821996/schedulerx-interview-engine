import { ClientSecretCredential } from "@azure/identity";
import { Client } from "@microsoft/microsoft-graph-client";
import { prisma } from "@/lib/prisma";
import { isGraphMockMode } from "@/lib/auth";

export type NotificationType =
  | "STAGE_ASSIGNED"
  | "STAGE_UNLOCKED"
  | "PANELIST_SWAPPED"
  | "REMINDER"
  | "SLA_OVERDUE"
  | "AUTO_FALLBACK_APPLIED";

export interface SendNotificationInput {
  recipientId: string;
  type: NotificationType;
  title: string;
  body: string;
  href?: string;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function trySendGraphEmail(params: {
  toEmail: string;
  subject: string;
  bodyText: string;
  ctaUrl?: string;
}): Promise<boolean> {
  const sender = process.env.GRAPH_SENDER_EMAIL;
  const tenantId = process.env.AZURE_TENANT_ID;
  const clientId = process.env.AZURE_CLIENT_ID;
  const clientSecret = process.env.AZURE_CLIENT_SECRET;

  if (isGraphMockMode() || !sender || !tenantId || !clientId || !clientSecret) {
    return false;
  }

  try {
    const credential = new ClientSecretCredential(tenantId, clientId, clientSecret);
    const client = Client.initWithMiddleware({
      authProvider: {
        getAccessToken: async () => {
          const token = await credential.getToken("https://graph.microsoft.com/.default");
          return token.token;
        },
      },
    });

    const safeBody = escapeHtml(params.bodyText);
    const safeCta = params.ctaUrl
      ? `<p style="margin-top:16px;"><a href="${escapeHtml(params.ctaUrl)}" style="background:#2563eb;color:#ffffff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600;">Open in SchedulerX</a></p>`
      : "";

    await client.api(`/users/${encodeURIComponent(sender)}/sendMail`).post({
      message: {
        subject: params.subject,
        body: {
          contentType: "HTML",
          content: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a;"><p>${safeBody}</p>${safeCta}</div>`,
        },
        toRecipients: [{ emailAddress: { address: params.toEmail } }],
      },
      saveToSentItems: false,
    });

    return true;
  } catch (err) {
    console.warn("[Notifications] Graph email delivery skipped/failed; kept in-app:", err);
    return false;
  }
}

/**
 * Dual-mode notification dispatcher:
 * - Always persists an in-app Notification row (powers the Bell Inbox in demo & live modes).
 * - In live Microsoft 365 mode with GRAPH_SENDER_EMAIL configured, also sends an email via Graph Mail.Send.
 */
export async function sendNotification(input: SendNotificationInput) {
  const recipient = await prisma.user.findUnique({
    where: { id: input.recipientId },
    select: { id: true, email: true, name: true },
  });

  if (!recipient) return null;

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "");
  const ctaUrl = input.href && baseUrl ? `${baseUrl}${input.href}` : undefined;

  const emailSent = await trySendGraphEmail({
    toEmail: recipient.email,
    subject: input.title,
    bodyText: input.body,
    ctaUrl,
  });

  return prisma.notification.create({
    data: {
      recipientId: recipient.id,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href || null,
      channel: emailSent ? "EMAIL" : "IN_APP",
    },
  });
}

export async function notifyPanelistToSubmitSlots(params: {
  panelistId: string;
  stageId: string;
  stageTitle: string;
  candidateName: string;
  slaHours?: number;
  type?: NotificationType;
}) {
  const kind = params.type ?? "STAGE_ASSIGNED";
  const deadlineText = params.slaHours ? ` within ${params.slaHours} hours` : "";
  const titleMap: Record<string, string> = {
    STAGE_ASSIGNED: `Availability requested: ${params.candidateName}`,
    STAGE_UNLOCKED: `Round unlocked: ${params.candidateName}`,
    PANELIST_SWAPPED: `Added to interview: ${params.candidateName}`,
    REMINDER: `Reminder: submit slots for ${params.candidateName}`,
  };

  return sendNotification({
    recipientId: params.panelistId,
    type: kind,
    title: titleMap[kind] || `Action needed: ${params.candidateName}`,
    body: `Please select your available times for "${params.stageTitle}"${deadlineText}.`,
    href: `/panelist?panelistId=${encodeURIComponent(params.panelistId)}&stageId=${encodeURIComponent(params.stageId)}`,
  });
}

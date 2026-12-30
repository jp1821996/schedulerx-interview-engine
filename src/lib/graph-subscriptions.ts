import { ClientSecretCredential } from "@azure/identity";
import { Client } from "@microsoft/microsoft-graph-client";
import { TokenCredentialAuthenticationProvider } from "@microsoft/microsoft-graph-client/authProviders/azureTokenCredentials";
import { isGraphMockMode } from "./auth";
import { getErrorMessage } from "./types";

interface GraphSubscriptionRecord {
  id: string;
  resource: string;
  expirationDateTime: string;
  clientState?: string;
  notificationUrl?: string;
}

export interface SubscriptionSyncResult {
  mode: "mock" | "live";
  checked: number;
  created: number;
  renewed: number;
  errors: string[];
}

const SUBSCRIPTION_LIFETIME_MINUTES = 4200; // ~2.9 days (within Graph's 4230-min max for calendar events)
const RENEW_THRESHOLD_MS = 24 * 60 * 60 * 1000; // Renew if expiring within 24 hours

function getGraphClient(): Client {
  const tenantId = process.env.AZURE_TENANT_ID || "";
  const clientId = process.env.AZURE_CLIENT_ID || "";
  const clientSecret = process.env.AZURE_CLIENT_SECRET || "";

  const credential = new ClientSecretCredential(tenantId, clientId, clientSecret);
  const authProvider = new TokenCredentialAuthenticationProvider(credential, {
    scopes: ["https://graph.microsoft.com/.default"],
  });

  return Client.initWithMiddleware({ authProvider });
}

function getNotificationUrl(): string {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "");
  if (!appUrl.startsWith("https://")) {
    throw new Error("NEXT_PUBLIC_APP_URL must be a public https:// URL to register Microsoft Graph webhooks.");
  }
  return `${appUrl}/api/webhooks/microsoft-graph`;
}

function getWebhookSecret(): string {
  const secret = process.env.GRAPH_WEBHOOK_SECRET || "";
  if (secret.length < 16) {
    throw new Error("GRAPH_WEBHOOK_SECRET must be at least 16 characters in live mode.");
  }
  return secret;
}

function nextExpirationIso(): string {
  return new Date(Date.now() + SUBSCRIPTION_LIFETIME_MINUTES * 60 * 1000).toISOString();
}

/**
 * Ensures an active Microsoft Graph calendar event subscription exists for the given mailbox.
 * Uses Graph itself (GET /subscriptions) as the source of truth — zero extra database tables required.
 */
export async function ensureEventSubscription(userEmail: string): Promise<SubscriptionSyncResult> {
  if (isGraphMockMode()) {
    return { mode: "mock", checked: 0, created: 0, renewed: 0, errors: [] };
  }

  const normalizedEmail = userEmail.trim().toLowerCase();
  const targetResource = `users/${encodeURIComponent(normalizedEmail)}/events`;
  const notificationUrl = getNotificationUrl();
  const clientState = getWebhookSecret();
  const client = getGraphClient();

  try {
    const existingRes = await client.api("/subscriptions").get();
    const existingList: GraphSubscriptionRecord[] = existingRes.value || [];

    const match = existingList.find(
      (sub) =>
        sub.resource.toLowerCase().includes(normalizedEmail) &&
        sub.resource.toLowerCase().endsWith("/events") &&
        sub.notificationUrl === notificationUrl
    );

    if (match) {
      const expiresAt = new Date(match.expirationDateTime).getTime();
      if (expiresAt - Date.now() < RENEW_THRESHOLD_MS) {
        await client.api(`/subscriptions/${match.id}`).patch({
          expirationDateTime: nextExpirationIso(),
        });
        return { mode: "live", checked: 1, created: 0, renewed: 1, errors: [] };
      }
      return { mode: "live", checked: 1, created: 0, renewed: 0, errors: [] };
    }

    await client.api("/subscriptions").post({
      changeType: "updated,deleted",
      notificationUrl,
      resource: targetResource,
      expirationDateTime: nextExpirationIso(),
      clientState,
    });

    return { mode: "live", checked: 1, created: 1, renewed: 0, errors: [] };
  } catch (error: unknown) {
    return {
      mode: "live",
      checked: 1,
      created: 0,
      renewed: 0,
      errors: [`${normalizedEmail}: ${getErrorMessage(error)}`],
    };
  }
}

/**
 * Lists all Microsoft Graph subscriptions owned by this app and renews any expiring within 24 hours.
 * Intended to be called daily by any scheduler (Vercel Cron, GitHub Actions, Azure Timer, OS cron).
 */
export async function renewExpiringSubscriptions(): Promise<SubscriptionSyncResult> {
  if (isGraphMockMode()) {
    return { mode: "mock", checked: 0, created: 0, renewed: 0, errors: [] };
  }

  const client = getGraphClient();
  const errors: string[] = [];
  let renewed = 0;

  const existingRes = await client.api("/subscriptions").get();
  const existingList: GraphSubscriptionRecord[] = existingRes.value || [];

  for (const sub of existingList) {
    const expiresAt = new Date(sub.expirationDateTime).getTime();
    if (Number.isNaN(expiresAt) || expiresAt - Date.now() < RENEW_THRESHOLD_MS) {
      try {
        await client.api(`/subscriptions/${sub.id}`).patch({
          expirationDateTime: nextExpirationIso(),
        });
        renewed += 1;
      } catch (error: unknown) {
        errors.push(`Subscription ${sub.id}: ${getErrorMessage(error)}`);
      }
    }
  }

  return {
    mode: "live",
    checked: existingList.length,
    created: 0,
    renewed,
    errors,
  };
}

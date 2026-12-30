import { ClientSecretCredential } from "@azure/identity";
import { Client } from "@microsoft/microsoft-graph-client";
import { TokenCredentialAuthenticationProvider } from "@microsoft/microsoft-graph-client/authProviders/azureTokenCredentials";
import { DirectoryUser, OutlookScheduleItem, ResolvedConfig } from "./types";

/**
 * Interface defining operations for calendar & online meeting provider.
 * Allows seamless switching between Live Microsoft Graph and Deterministic Mock.
 */
export interface ICalendarService {
  getUserSchedule(
    userEmail: string,
    startTimeUTC: string,
    endTimeUTC: string,
    config: ResolvedConfig
  ): Promise<OutlookScheduleItem[]>;

  createTeamsMeetingEvent(params: {
    organizerEmail: string;
    attendeeEmails: string[];
    subject: string;
    startTimeUTC: string;
    endTimeUTC: string;
    descriptionHtml?: string;
  }): Promise<{ eventId: string; joinWebUrl: string }>;

  cancelMeetingEvent(
    organizerEmail: string,
    eventId: string,
    cancellationReason?: string
  ): Promise<boolean>;

  searchDirectoryUsers(query: string): Promise<DirectoryUser[]>;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeGraphDateTime(raw: string): string {
  const trimmed = raw.trim();
  if (/(Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}Z`;
}

// -------------------------------------------------------------
// LIVE MICROSOFT GRAPH IMPLEMENTATION (Azure Entra ID App-level)
// -------------------------------------------------------------
class LiveMicrosoftGraphService implements ICalendarService {
  private client: Client;

  constructor() {
    const tenantId = process.env.AZURE_TENANT_ID || "";
    const clientId = process.env.AZURE_CLIENT_ID || "";
    const clientSecret = process.env.AZURE_CLIENT_SECRET || "";

    const credential = new ClientSecretCredential(tenantId, clientId, clientSecret);
    const authProvider = new TokenCredentialAuthenticationProvider(credential, {
      scopes: ["https://graph.microsoft.com/.default"],
    });

    this.client = Client.initWithMiddleware({ authProvider });
  }

  async getUserSchedule(
    userEmail: string,
    startTimeUTC: string,
    endTimeUTC: string,
    config: ResolvedConfig
  ): Promise<OutlookScheduleItem[]> {
    try {
      const response = await this.client
        .api(`/users/${encodeURIComponent(userEmail)}/calendar/getSchedule`)
        .post({
          schedules: [userEmail],
          startTime: {
            dateTime: startTimeUTC,
            timeZone: "UTC",
          },
          endTime: {
            dateTime: endTimeUTC,
            timeZone: "UTC",
          },
          availabilityViewInterval: 15,
        });

      const scheduleData = response.value?.[0]?.scheduleItems || [];
      const items: OutlookScheduleItem[] = [];

      for (const item of scheduleData) {
        const status = (item.status || "busy").toLowerCase() as OutlookScheduleItem["status"];
        const startStr = item.start?.dateTime ? normalizeGraphDateTime(item.start.dateTime) : startTimeUTC;
        const endStr = item.end?.dateTime ? normalizeGraphDateTime(item.end.dateTime) : endTimeUTC;

        const startDate = new Date(startStr);
        const endDate = new Date(endStr);
        if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
          continue;
        }
        const durationHours = (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60);
        const isAllDay = durationHours >= 23.5;

        // Edge Case 11: All-Day Banner & Tentative Filtering
        if (isAllDay && config.ignoreAllDayBusyBanners && status !== "oof") {
          continue; // Ignore 24h all-day banners unless it is Out Of Office
        }

        if (status === "tentative" && !config.treatTentativeAsBusy) {
          continue; // Ignore tentative holds if toggle is false
        }

        if (status === "free") {
          continue;
        }

        items.push({
          status,
          start: startDate.toISOString(),
          end: endDate.toISOString(),
          isAllDay,
          subject: item.subject || "Busy",
        });
      }

      return items;
    } catch (error) {
      console.error(`[LiveGraph] Error fetching getSchedule for ${userEmail}:`, error);
      throw error;
    }
  }

  async createTeamsMeetingEvent(params: {
    organizerEmail: string;
    attendeeEmails: string[];
    subject: string;
    startTimeUTC: string;
    endTimeUTC: string;
    descriptionHtml?: string;
  }): Promise<{ eventId: string; joinWebUrl: string }> {
    const attendees = params.attendeeEmails.map((email) => ({
      emailAddress: { address: email },
      type: "required",
    }));

    const eventPayload = {
      subject: params.subject,
      body: {
        contentType: "HTML",
        content: params.descriptionHtml || `<p>Internal Technical Interview: ${escapeHtml(params.subject)}</p>`,
      },
      start: {
        dateTime: params.startTimeUTC,
        timeZone: "UTC",
      },
      end: {
        dateTime: params.endTimeUTC,
        timeZone: "UTC",
      },
      attendees,
      isOnlineMeeting: true,
      onlineMeetingProvider: "teamsForBusiness",
    };

    const createdEvent = await this.client
      .api(`/users/${encodeURIComponent(params.organizerEmail)}/events`)
      .post(eventPayload);

    return {
      eventId: createdEvent.id,
      joinWebUrl:
        createdEvent.onlineMeeting?.joinUrl ||
        `https://teams.microsoft.com/l/meetup-join/${createdEvent.id}`,
    };
  }

  async cancelMeetingEvent(
    organizerEmail: string,
    eventId: string,
    _cancellationReason?: string
  ): Promise<boolean> {
    void _cancellationReason;
    try {
      await this.client
        .api(`/users/${encodeURIComponent(organizerEmail)}/events/${eventId}`)
        .delete();
      return true;
    } catch (error) {
      console.error(`[LiveGraph] Error deleting event ${eventId}:`, error);
      return false;
    }
  }

  async searchDirectoryUsers(query: string): Promise<DirectoryUser[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const mapUsers = (
      raw: {
        id: string;
        displayName?: string | null;
        mail?: string | null;
        userPrincipalName: string;
        jobTitle?: string | null;
        department?: string | null;
      }[]
    ): DirectoryUser[] =>
      raw.map((u) => ({
        id: u.id,
        displayName: u.displayName || u.userPrincipalName,
        mail: u.mail || null,
        userPrincipalName: u.userPrincipalName,
        jobTitle: u.jobTitle || null,
        department: u.department || null,
        timezone: "Asia/Kolkata",
        avatarUrl: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(u.displayName || u.userPrincipalName)}`,
      }));

    // Attempt Entra ID $search first (matches surnames / substrings via ConsistencyLevel: eventual)
    try {
      const searchSanitized = trimmed.replace(/"/g, "");
      const searchClause = `"displayName:${searchSanitized}" OR "mail:${searchSanitized}" OR "userPrincipalName:${searchSanitized}"`;
      const response = await this.client
        .api("/users")
        .header("ConsistencyLevel", "eventual")
        .query({ $search: searchClause, $count: "true" })
        .top(8)
        .select("id,displayName,mail,userPrincipalName,jobTitle,department")
        .get();

      return mapUsers(response.value || []);
    } catch {
      // Fallback to OData startswith filter if tenant disables $search
      try {
        const sanitized = trimmed.replace(/'/g, "''");
        const filter = `startswith(displayName, '${sanitized}') or startswith(mail, '${sanitized}') or startswith(userPrincipalName, '${sanitized}')`;
        const response = await this.client
          .api("/users")
          .filter(filter)
          .top(8)
          .select("id,displayName,mail,userPrincipalName,jobTitle,department")
          .get();

        return mapUsers(response.value || []);
      } catch (error) {
        console.warn("[LiveGraph] searchDirectoryUsers failed, falling back gracefully:", error);
        return [];
      }
    }
  }
}

// -------------------------------------------------------------
// DETERMINISTIC MOCK GRAPH IMPLEMENTATION (Zero-Creds Dev Mode)
// -------------------------------------------------------------
interface DynamicMockEvent {
  id: string;
  organizerEmail: string;
  attendees: string[];
  subject: string;
  startTime: string; // ISO UTC
  endTime: string;   // ISO UTC
  joinUrl: string;
}

class MockMicrosoftGraphService implements ICalendarService {
  // Ephemeral in-memory store for events created during testing sessions
  private dynamicEvents: DynamicMockEvent[] = [];

  // Deterministic baseline recurring/fixed schedule per panelist
  private getBaselineEventsForUser(email: string, windowStart: Date, windowEnd: Date): OutlookScheduleItem[] {
    const items: OutlookScheduleItem[] = [];
    const normalizedEmail = email.toLowerCase().trim();

    // Iterate day-by-day across the requested window
    const current = new Date(windowStart);
    current.setUTCHours(0, 0, 0, 0);

    const endBoundary = new Date(windowEnd);

    while (current <= endBoundary) {
      const dayOfWeek = current.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
      const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;

      const dateStr = current.toISOString().split("T")[0];

      if (isWeekday) {
        // Universal recurring company standup: 04:00 - 04:30 UTC (9:30 - 10:00 AM IST)
        items.push({
          status: "busy",
          start: `${dateStr}T04:00:00.000Z`,
          end: `${dateStr}T04:30:00.000Z`,
          subject: "Daily Engineering Sync",
        });

        // Panelist Specific Schedules
        if (normalizedEmail.includes("alex")) {
          // Alex Chen:
          // Mon & Wed: Core Platform Sprint Architecture (05:00 - 07:00 UTC)
          if (dayOfWeek === 1 || dayOfWeek === 3) {
            items.push({
              status: "busy",
              start: `${dateStr}T05:00:00.000Z`,
              end: `${dateStr}T07:00:00.000Z`,
              subject: "Platform Sprint Architecture",
            });
          }
          // Thursday: Tentative 1-on-1 with Staff Mentor (10:00 - 10:30 UTC)
          if (dayOfWeek === 4) {
            items.push({
              status: "tentative",
              start: `${dateStr}T10:00:00.000Z`,
              end: `${dateStr}T10:30:00.000Z`,
              subject: "Mentorship Chat (Tentative)",
            });
          }
          // Friday: All-Day Company Hackathon Banner (24-hour busy, but NOT OOF)
          if (dayOfWeek === 5) {
            items.push({
              status: "busy",
              start: `${dateStr}T00:00:00.000Z`,
              end: `${dateStr}T23:59:59.000Z`,
              isAllDay: true,
              subject: "Company Internal Hackathon Day",
            });
          }
        } else if (normalizedEmail.includes("elena")) {
          // Elena Rostova:
          // Tue & Thu: Cloud Infrastructure RFC Review (07:00 - 08:30 UTC)
          if (dayOfWeek === 2 || dayOfWeek === 4) {
            items.push({
              status: "busy",
              start: `${dateStr}T07:00:00.000Z`,
              end: `${dateStr}T08:30:00.000Z`,
              subject: "Distributed Systems RFC Review",
            });
          }
          // Monday: Out of Office (OOF All Day)
          if (dayOfWeek === 1) {
            items.push({
              status: "oof",
              start: `${dateStr}T00:00:00.000Z`,
              end: `${dateStr}T23:59:59.000Z`,
              isAllDay: true,
              subject: "Out of Office - Research & Focus Day",
            });
          }
        } else if (normalizedEmail.includes("marcus")) {
          // Marcus Vance (EM):
          // Daily People Management Block (06:00 - 07:30 UTC)
          items.push({
            status: "busy",
            start: `${dateStr}T06:00:00.000Z`,
            end: `${dateStr}T07:30:00.000Z`,
            subject: "Team 1:1s & Performance Reviews",
          });
        } else if (normalizedEmail.includes("priya")) {
          // Priya Sharma:
          // Tuesday & Thursday: Frontend Design Systems Sync (08:00 - 09:30 UTC)
          if (dayOfWeek === 2 || dayOfWeek === 4) {
            items.push({
              status: "busy",
              start: `${dateStr}T08:00:00.000Z`,
              end: `${dateStr}T09:30:00.000Z`,
              subject: "Design System Governance",
            });
          }
        } else {
          // Dynamic realistic schedule for any other user in the directory
          let hash = 0;
          for (let i = 0; i < normalizedEmail.length; i++) {
            hash = (hash << 5) - hash + normalizedEmail.charCodeAt(i);
            hash |= 0;
          }
          const absHash = Math.abs(hash);
          const startHour = (absHash % 4) + 6; // 6, 7, 8, or 9 UTC
          const startHH = String(startHour).padStart(2, "0");
          const endHH = String(startHour + 1).padStart(2, "0");
          if (dayOfWeek === 2 || dayOfWeek === 4) {
            items.push({
              status: "busy",
              start: `${dateStr}T${startHH}:00:00.000Z`,
              end: `${dateStr}T${endHH}:30:00.000Z`,
              subject: "Architecture & Design Review",
            });
          }
        }
      }

      // Advance by 1 day
      current.setUTCDate(current.getUTCDate() + 1);
    }

    return items;
  }

  async getUserSchedule(
    userEmail: string,
    startTimeUTC: string,
    endTimeUTC: string,
    config: ResolvedConfig
  ): Promise<OutlookScheduleItem[]> {
    const windowStart = new Date(startTimeUTC);
    const windowEnd = new Date(endTimeUTC);
    const normalizedEmail = userEmail.toLowerCase().trim();

    // 1. Get baseline mock calendar items
    const rawItems = this.getBaselineEventsForUser(normalizedEmail, windowStart, windowEnd);

    // 2. Add dynamically booked events that involve this user
    for (const event of this.dynamicEvents) {
      const isParticipant =
        event.organizerEmail.toLowerCase() === normalizedEmail ||
        event.attendees.some((a) => a.toLowerCase() === normalizedEmail);

      if (isParticipant) {
        rawItems.push({
          status: "busy",
          start: event.startTime,
          end: event.endTime,
          subject: event.subject,
        });
      }
    }

    // 3. Filter using Enterprise Edge Case Rules
    const filtered: OutlookScheduleItem[] = [];

    for (const item of rawItems) {
      const itemStart = new Date(item.start);
      const itemEnd = new Date(item.end);

      // Overlap with requested window
      if (itemEnd <= windowStart || itemStart >= windowEnd) {
        continue;
      }

      // Edge Case 11: All-Day Banner vs OOF
      if (item.isAllDay && config.ignoreAllDayBusyBanners && item.status !== "oof") {
        continue; // Filter out 24h company banners
      }

      // Edge Case 11: Tentative filtering
      if (item.status === "tentative" && !config.treatTentativeAsBusy) {
        continue;
      }

      if (item.status === "free") {
        continue;
      }

      filtered.push(item);
    }

    return filtered;
  }

  async createTeamsMeetingEvent(params: {
    organizerEmail: string;
    attendeeEmails: string[];
    subject: string;
    startTimeUTC: string;
    endTimeUTC: string;
    descriptionHtml?: string;
  }): Promise<{ eventId: string; joinWebUrl: string }> {
    const eventId = `mock-teams-evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const joinWebUrl = `https://teams.microsoft.com/l/meetup-join/mock-${eventId}`;

    this.dynamicEvents.push({
      id: eventId,
      organizerEmail: params.organizerEmail,
      attendees: params.attendeeEmails,
      subject: params.subject,
      startTime: params.startTimeUTC,
      endTime: params.endTimeUTC,
      joinUrl: joinWebUrl,
    });

    return {
      eventId,
      joinWebUrl,
    };
  }

  async cancelMeetingEvent(
    organizerEmail: string,
    eventId: string,
    _cancellationReason?: string
  ): Promise<boolean> {
    void _cancellationReason;
    this.dynamicEvents = this.dynamicEvents.filter((e) => e.id !== eventId);
    return true;
  }

  async searchDirectoryUsers(query: string): Promise<DirectoryUser[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return MOCK_DIRECTORY_USERS.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        (u.mail && u.mail.toLowerCase().includes(q)) ||
        u.userPrincipalName.toLowerCase().includes(q) ||
        (u.jobTitle && u.jobTitle.toLowerCase().includes(q)) ||
        (u.department && u.department.toLowerCase().includes(q))
    ).slice(0, 8);
  }
}

const MOCK_DIRECTORY_USERS: DirectoryUser[] = [
  {
    id: "dir-usr-maya",
    displayName: "Maya Lin",
    mail: "maya.lin@acme-corp.internal",
    userPrincipalName: "maya.lin@acme-corp.internal",
    jobTitle: "Staff Security Engineer",
    department: "Information Security",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150",
  },
  {
    id: "dir-usr-liam",
    displayName: "Liam O'Connor",
    mail: "liam.oconnor@acme-corp.internal",
    userPrincipalName: "liam.oconnor@acme-corp.internal",
    jobTitle: "Principal Site Reliability Engineer",
    department: "Core Platform",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150",
  },
  {
    id: "dir-usr-carlos",
    displayName: "Carlos Rodriguez",
    mail: "carlos.rodriguez@acme-corp.internal",
    userPrincipalName: "carlos.rodriguez@acme-corp.internal",
    jobTitle: "Director of Engineering",
    department: "Core Services",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150",
  },
  {
    id: "dir-usr-aisha",
    displayName: "Aisha Patel",
    mail: "aisha.patel@acme-corp.internal",
    userPrincipalName: "aisha.patel@acme-corp.internal",
    jobTitle: "Senior Machine Learning Engineer",
    department: "AI Research",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1580489944761-15a19d654956?w=150",
  },
  {
    id: "dir-usr-kenji",
    displayName: "Kenji Sato",
    mail: "kenji.sato@acme-corp.internal",
    userPrincipalName: "kenji.sato@acme-corp.internal",
    jobTitle: "Lead Product Designer",
    department: "Design Experience",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150",
  },
  {
    id: "dir-usr-rachel",
    displayName: "Rachel Green",
    mail: "rachel.green@acme-corp.internal",
    userPrincipalName: "rachel.green@acme-corp.internal",
    jobTitle: "Staff Backend Engineer",
    department: "Payments & Billing",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
  },
  {
    id: "dir-usr-david-chen",
    displayName: "David Chen",
    mail: "david.chen@acme-corp.internal",
    userPrincipalName: "david.chen@acme-corp.internal",
    jobTitle: "Staff Frontend Architect",
    department: "Web Experience",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=150",
  },
  {
    id: "dir-usr-emily",
    displayName: "Emily Zhang",
    mail: "emily.zhang@acme-corp.internal",
    userPrincipalName: "emily.zhang@acme-corp.internal",
    jobTitle: "Engineering Manager",
    department: "Data Platform",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?w=150",
  },
  {
    id: "dir-usr-vikram",
    displayName: "Vikram Malhotra",
    mail: "vikram.malhotra@acme-corp.internal",
    userPrincipalName: "vikram.malhotra@acme-corp.internal",
    jobTitle: "Senior Cloud Architect",
    department: "Infrastructure",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=150",
  },
  {
    id: "dir-usr-sarah",
    displayName: "Sarah Jenkins",
    mail: "sarah.jenkins@acme-corp.internal",
    userPrincipalName: "sarah.jenkins@acme-corp.internal",
    jobTitle: "Principal Talent Partner",
    department: "Talent Acquisition",
    timezone: "Asia/Kolkata",
    avatarUrl: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150",
  },
];

// -------------------------------------------------------------
// FACTORY INSTANCE
// -------------------------------------------------------------
const isMockMode = process.env.GRAPH_MOCK_MODE === "true" || !process.env.AZURE_CLIENT_ID;

export const calendarService: ICalendarService = isMockMode
  ? new MockMicrosoftGraphService()
  : new LiveMicrosoftGraphService();

export const isGraphMockActive = isMockMode;

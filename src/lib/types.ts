// Core Shared Types for Enterprise Interview Scheduling Engine

export interface ResolvedConfig {
  durationMins: number;
  bufferMinutes: number;
  maxInterviewsPerDay: number;
  maxInterviewsPerWeek: number;
  minBookingLeadTimeHours: number;
  candidateRescheduleCutoffHours: number;
  maxCandidateSelfReschedules: number;
  panelistSlotResponseSlaHours: number;
  urgentRescheduleSlaHours: number;
  treatTentativeAsBusy: boolean;
  ignoreAllDayBusyBanners: boolean;
  autoFallbackToOutlookOnSlaExpiry: boolean;
  maxSequentialGapMinutes: number;
  enforceStrictStageOrder: boolean;
  allowOutlookFallback: boolean;
}

export interface TimeInterval {
  start: Date;
  end: Date;
}

export interface TimeSlot {
  startTime: string; // ISO 8601 UTC
  endTime: string;   // ISO 8601 UTC
  stageId?: string;
  panelistIds: string[];
  panelistNames?: string[];
  isBackToBackChain?: boolean;
  rounds?: ContiguousRound[];
}

export interface ContiguousRound {
  stageId: string;
  stageTitle: string;
  stageOrder: number;
  startTime: string; // ISO UTC
  endTime: string;   // ISO UTC
  durationMins: number;
  panelistIds: string[];
  panelistNames: string[];
}

export interface OutlookScheduleItem {
  status: "busy" | "oof" | "tentative" | "free" | "workingElsewhere";
  start: string; // ISO 8601 UTC
  end: string;   // ISO 8601 UTC
  isAllDay?: boolean;
  subject?: string;
}

export interface PanelistFeasibilityStatus {
  panelistId: string;
  name: string;
  email: string;
  markedHours: number;
  outlookFreeHours: number;
  hasSubmitted: boolean;
  slaDeadline: string | null;
  slaExpired: boolean;
}

export interface PreFlightFeasibilityResult {
  stageId: string;
  stageTitle: string;
  stageOrder: number;
  panelistsMarkedSlotCount: number;
  rawOutlookFreeHours: number;
  candidateVisibleSlotCount: number;
  hasZeroOverlapWarning: boolean;
  hasTimelineCollision: boolean;
  collisionReason?: string;
  panelistStatuses: PanelistFeasibilityStatus[];
}

export interface BookingCreationResult {
  success: boolean;
  bookingIds: string[];
  teamsMeetingUrls: string[];
  error?: string;
}

export interface DirectoryUser {
  id: string;
  displayName: string;
  mail: string | null;
  userPrincipalName: string;
  jobTitle?: string | null;
  department?: string | null;
  timezone?: string;
  avatarUrl?: string | null;
}

export interface PanelistSummary {
  id: string;
  name: string;
  email: string;
  title: string | null;
  department: string | null;
  timezone: string;
  avatarUrl: string | null;
  customMaxInterviewsPerDay: number | null;
  customMaxInterviewsPerWeek: number | null;
  customBufferMinutes: number | null;
  treatTentativeAsBusy: boolean | null;
  weeklyTemplateJson: string | null;
}

export interface SystemConfigData {
  id: string;
  defaultInterviewDurationMins: number;
  defaultBufferMinutes: number;
  defaultMaxInterviewsPerDay: number;
  defaultMaxInterviewsPerWeek: number;
  minBookingLeadTimeHours: number;
  candidateRescheduleCutoffHours: number;
  maxCandidateSelfReschedules: number;
  panelistSlotResponseSlaHours: number;
  urgentRescheduleSlaHours: number;
  treatTentativeAsBusy: boolean;
  ignoreAllDayBusyBanners: boolean;
  autoFallbackToOutlookOnSlaExpiry: boolean;
  maxSequentialGapMinutes: number;
  enforceStrictStageOrder: boolean;
}

export function getErrorMessage(error: unknown, fallback = "An unexpected error occurred."): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}



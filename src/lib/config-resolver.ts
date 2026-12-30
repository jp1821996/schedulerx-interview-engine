import { prisma } from "./prisma";
import { ResolvedConfig } from "./types";
import { SystemConfig, User, InterviewStage, InterviewLoop } from "@prisma/client";

/**
 * Fallback values in the ultra-rare case that DB config is missing during bootstrap.
 */
export const DEFAULT_FALLBACK_CONFIG: Omit<SystemConfig, "id" | "createdAt" | "updatedAt"> = {
  defaultInterviewDurationMins: 60,
  defaultBufferMinutes: 15,
  defaultMaxInterviewsPerDay: 2,
  defaultMaxInterviewsPerWeek: 8,
  minBookingLeadTimeHours: 4,
  candidateRescheduleCutoffHours: 12,
  maxCandidateSelfReschedules: 1,
  panelistSlotResponseSlaHours: 24,
  urgentRescheduleSlaHours: 4,
  treatTentativeAsBusy: false,
  ignoreAllDayBusyBanners: true,
  autoFallbackToOutlookOnSlaExpiry: false,
  maxSequentialGapMinutes: 15,
  enforceStrictStageOrder: true,
};

/**
 * Retrieve Tier 1 Global SystemConfig from DB, or upsert defaults if missing.
 */
export async function getGlobalConfig(): Promise<SystemConfig> {
  let config = await prisma.systemConfig.findUnique({
    where: { id: "global_default" },
  });

  if (!config) {
    config = await prisma.systemConfig.upsert({
      where: { id: "global_default" },
      update: {},
      create: {
        id: "global_default",
        ...DEFAULT_FALLBACK_CONFIG,
      },
    });
  }

  return config;
}

/**
 * 3-TIER CASCADING RESOLVER ENGINE:
 * Effective Value = Tier 3 (Stage/Loop Override) ?? Tier 2 (Panelist Preference) ?? Tier 1 (Global SystemConfig)
 */
export async function resolveConfig(options?: {
  stageId?: string;
  loopId?: string;
  panelistId?: string;
  panelistIds?: string[];
}): Promise<ResolvedConfig> {
  const global = await getGlobalConfig();

  let stage: (InterviewStage & { loop?: InterviewLoop }) | null = null;
  let loop: InterviewLoop | null = null;

  if (options?.stageId) {
    stage = await prisma.interviewStage.findUnique({
      where: { id: options.stageId },
      include: { loop: true },
    });
    if (stage?.loop) {
      loop = stage.loop;
    }
  } else if (options?.loopId) {
    loop = await prisma.interviewLoop.findUnique({
      where: { id: options.loopId },
    });
  }

  // Fetch relevant panelists for Tier 2 preferences
  const targetPanelistIds = new Set<string>();
  if (options?.panelistId) targetPanelistIds.add(options.panelistId);
  if (options?.panelistIds) {
    for (const id of options.panelistIds) targetPanelistIds.add(id);
  }

  let panelists: User[] = [];
  if (targetPanelistIds.size > 0) {
    panelists = await prisma.user.findMany({
      where: { id: { in: Array.from(targetPanelistIds) } },
    });
  }

  // --- Parameter 1: Interview Duration ---
  // Tier 3: stage.durationMins -> Tier 1: global.defaultInterviewDurationMins
  const durationMins = stage?.durationMins ?? global.defaultInterviewDurationMins;

  // --- Parameter 2: Buffer Minutes ---
  // Tier 3: stage.bufferMinutes ?? loop.overrideBufferMinutes
  // Tier 2: Max buffer required among panelists
  // Tier 1: global.defaultBufferMinutes
  let bufferMinutes = stage?.bufferMinutes ?? loop?.overrideBufferMinutes;
  if (bufferMinutes === undefined || bufferMinutes === null) {
    if (panelists.length > 0) {
      const panelistBuffers = panelists
        .map((p) => p.customBufferMinutes)
        .filter((b): b is number => b !== null && b !== undefined);
      if (panelistBuffers.length > 0) {
        bufferMinutes = Math.max(...panelistBuffers);
      }
    }
  }
  bufferMinutes = bufferMinutes ?? global.defaultBufferMinutes;

  // --- Parameter 3 & 4: Max Interviews Per Day / Week ---
  // Tier 2: panelist custom preference -> Tier 1: global
  let maxInterviewsPerDay = global.defaultMaxInterviewsPerDay;
  let maxInterviewsPerWeek = global.defaultMaxInterviewsPerWeek;
  if (panelists.length === 1) {
    maxInterviewsPerDay = panelists[0].customMaxInterviewsPerDay ?? global.defaultMaxInterviewsPerDay;
    maxInterviewsPerWeek = panelists[0].customMaxInterviewsPerWeek ?? global.defaultMaxInterviewsPerWeek;
  } else if (panelists.length > 1) {
    // In a panel, the strictest limit applies to avoid burning out any panelist
    const dayLimits = panelists
      .map((p) => p.customMaxInterviewsPerDay ?? global.defaultMaxInterviewsPerDay);
    const weekLimits = panelists
      .map((p) => p.customMaxInterviewsPerWeek ?? global.defaultMaxInterviewsPerWeek);
    maxInterviewsPerDay = Math.min(...dayLimits);
    maxInterviewsPerWeek = Math.min(...weekLimits);
  }

  // --- Parameter 5: Treat Tentative as Busy ---
  // Tier 2: If any panelist has treatTentativeAsBusy === true -> true, else global
  let treatTentativeAsBusy = global.treatTentativeAsBusy;
  for (const p of panelists) {
    if (p.treatTentativeAsBusy === true) {
      treatTentativeAsBusy = true;
      break;
    }
  }

  // --- Parameter 6: Max Sequential Gap Minutes (Contiguous Back-to-Back) ---
  // Tier 3: stage.maxSequentialGapMins ?? loop.overrideMaxSequentialGapMins -> Tier 1: global
  const maxSequentialGapMinutes =
    stage?.maxSequentialGapMins ??
    loop?.overrideMaxSequentialGapMins ??
    global.maxSequentialGapMinutes;

  // --- Parameter 7: Strict Stage Order ---
  // Tier 3: stage.isStrictOrder -> Tier 1: global.enforceStrictStageOrder
  const enforceStrictStageOrder = stage?.isStrictOrder ?? global.enforceStrictStageOrder;

  // --- Parameter 8: Allow Outlook Fallback ---
  // Tier 3: stage.allowOutlookFallback || loop.allowOutlookFallback
  const allowOutlookFallback = stage?.allowOutlookFallback || loop?.allowOutlookFallback || false;

  return {
    durationMins,
    bufferMinutes,
    maxInterviewsPerDay,
    maxInterviewsPerWeek,
    minBookingLeadTimeHours: global.minBookingLeadTimeHours,
    candidateRescheduleCutoffHours: global.candidateRescheduleCutoffHours,
    maxCandidateSelfReschedules: global.maxCandidateSelfReschedules,
    panelistSlotResponseSlaHours: global.panelistSlotResponseSlaHours,
    urgentRescheduleSlaHours: global.urgentRescheduleSlaHours,
    treatTentativeAsBusy,
    ignoreAllDayBusyBanners: global.ignoreAllDayBusyBanners,
    autoFallbackToOutlookOnSlaExpiry: global.autoFallbackToOutlookOnSlaExpiry,
    maxSequentialGapMinutes,
    enforceStrictStageOrder,
    allowOutlookFallback,
  };
}

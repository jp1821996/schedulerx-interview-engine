"use client";

import { useEffect, useState, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  Users,
  Calendar,
  Clock,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Save,
  Trash2,
  Sliders,
  Lock,
  Plane,
  ChevronDown,
  Check,
  CalendarRange,
  X,
} from "lucide-react";
import { getErrorMessage } from "@/lib/types";

function normalizeSlotsKey(slots: { start: string; end: string }[]): string {
  return [...slots]
    .map((s) => `${new Date(s.start).toISOString()}|${new Date(s.end).toISOString()}`)
    .sort()
    .join(",");
}

interface MarkedWindow {
  id: string;
  panelistId: string;
  startTime: string;
  endTime: string;
}

interface PanelistUser {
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

interface StageDetail {
  id: string;
  title: string;
  stageOrder: number;
  durationMins: number;
  status: string;
  loopId: string;
  loop: {
    id: string;
    title: string;
    candidateName: string;
    candidateEmail: string;
    format: string;
    targetTimezone?: string;
    dateRangeStart: string;
    dateRangeEnd: string;
  };
  panelists: {
    panelistId: string;
    isLead: boolean;
    hasSubmittedSlots: boolean;
    panelist: PanelistUser;
  }[];
  markedWindows: {
    id: string;
    panelistId: string;
    startTime: string;
    endTime: string;
  }[];
}

interface OutlookEvent {
  status: "busy" | "oof" | "tentative" | "free";
  start: string;
  end: string;
  isAllDay?: boolean;
  subject?: string;
}

function PanelistPageContent() {
  const searchParams = useSearchParams();
  const queryPanelistId = searchParams.get("panelistId");

  const [panelists, setPanelists] = useState<PanelistUser[]>([]);
  const [selectedPanelistId, setSelectedPanelistId] = useState<string>("");
  const [isLockedToSelf, setIsLockedToSelf] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notification, setNotification] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!notification) return;
    const timer = setTimeout(() => {
      setNotification(null);
    }, notification.type === "error" ? 5000 : 4500);
    return () => clearTimeout(timer);
  }, [notification]);

  function showToast(type: "success" | "error", text: string) {
    setNotification({ type, text });
  }

  // Active Stage Assignment Data
  const [assignedStages, setAssignedStages] = useState<StageDetail[]>([]);
  const [selectedStageId, setSelectedStageId] = useState<string>("");
  const [outlookSchedule, setOutlookSchedule] = useState<OutlookEvent[]>([]);
  const [coPanelistWindows, setCoPanelistWindows] = useState<MarkedWindow[]>([]);

  // Local state for manually painted/curated slot intervals [startISO, endISO]
  const [curatedSlots, setCuratedSlots] = useState<{ start: string; end: string }[]>([]);
  const [savedSlotsKey, setSavedSlotsKey] = useState<string>("");
  const [justSaved, setJustSaved] = useState<boolean>(false);

  // Tier 2 Preference Modal State
  const [showPrefModal, setShowPrefModal] = useState(false);
  const [prefForm, setPrefForm] = useState({
    customMaxInterviewsPerDay: 2,
    customMaxInterviewsPerWeek: 8,
    customBufferMinutes: 15,
    treatTentativeAsBusy: false,
  });

  // 1. Initial Load: Fetch session & available panelists
  useEffect(() => {
    async function loadPanelists() {
      try {
        setLoading(true);
        const [sessionRes, res] = await Promise.all([
          fetch("/api/auth/session").catch(() => null),
          fetch("/api/panelist/availability"),
        ]);
        const sessionData = sessionRes ? await sessionRes.json().catch(() => null) : null;
        const locked = Boolean(sessionData?.success && sessionData.authEnabled && sessionData.user?.role === "PANELIST");
        setIsLockedToSelf(locked);

        const data = await res.json();
        if (data.success && data.panelists.length > 0) {
          setPanelists(data.panelists);
          const matched = locked
            ? data.panelists.find((p: PanelistUser) => p.id === sessionData.user.id)
            : queryPanelistId
              ? data.panelists.find((p: PanelistUser) => p.id === queryPanelistId)
              : null;
          const initial: PanelistUser = matched || data.panelists[0];
          setSelectedPanelistId(initial.id);
          setPrefForm({
            customMaxInterviewsPerDay: initial.customMaxInterviewsPerDay ?? 2,
            customMaxInterviewsPerWeek: initial.customMaxInterviewsPerWeek ?? 8,
            customBufferMinutes: initial.customBufferMinutes ?? 15,
            treatTentativeAsBusy: initial.treatTentativeAsBusy ?? false,
          });
        }
      } catch (err) {
        console.error("Failed to fetch panelists:", err);
      } finally {
        setLoading(false);
      }
    }
    loadPanelists();
  }, [queryPanelistId]);

  // 2. When selected panelist or target stage changes, load assigned stages & calendar
  useEffect(() => {
    if (!selectedPanelistId) return;

    async function loadPanelistStageData() {
      try {
        const url = `/api/panelist/availability?panelistId=${selectedPanelistId}${
          selectedStageId ? `&stageId=${selectedStageId}` : ""
        }`;
        const res = await fetch(url);
        const data = await res.json();

        if (data.success) {
          const stages: StageDetail[] = data.panelist.assignedStages.map(
            (as: { stage: StageDetail }) => as.stage
          );
          setAssignedStages(stages);

          const activeStage = data.targetStage || stages[0];
          if (activeStage) {
            setSelectedStageId(activeStage.id);
            setOutlookSchedule(data.outlookSchedule || []);
            setCoPanelistWindows(data.coPanelistWindows || []);

            // Populate currently marked windows for this stage & panelist
            const myMarked = (activeStage.markedWindows || [])
              .filter((w: MarkedWindow) => w.panelistId === selectedPanelistId)
              .map((w: MarkedWindow) => ({
                start: new Date(w.startTime).toISOString(),
                end: new Date(w.endTime).toISOString(),
              }));
            setCuratedSlots(myMarked);
            setSavedSlotsKey(normalizeSlotsKey(myMarked));
            setJustSaved(false);
          } else {
            setSelectedStageId("");
            setOutlookSchedule(data.outlookSchedule || []);
            setCoPanelistWindows([]);
            setCuratedSlots([]);
            setSavedSlotsKey("");
            setJustSaved(false);
          }
        }
      } catch (err) {
        console.error("Failed to load stage data for panelist:", err);
      }
    }

    loadPanelistStageData();
  }, [selectedPanelistId, selectedStageId]);

  const activeStage = assignedStages.find((s) => s.id === selectedStageId);
  const activePanelist = panelists.find((p) => p.id === selectedPanelistId);
  const currentSlotsKey = useMemo(() => normalizeSlotsKey(curatedSlots), [curatedSlots]);
  const isDirty = currentSlotsKey !== savedSlotsKey;
  const activeStageHasSubmitted = Boolean(
    activeStage?.panelists.find((p) => p.panelistId === selectedPanelistId)?.hasSubmittedSlots
  );
  const isSavedState = !isDirty && (justSaved || (activeStageHasSubmitted && curatedSlots.length > 0));

  // Generate 1-hour calendar blocks across the stage's date range using the loop/panelist timezone
  const displayTimezone = activeStage?.loop?.targetTimezone || activePanelist?.timezone || "Asia/Kolkata";

  const calendarDays = useMemo(() => {
    if (!activeStage?.loop) return [];
    const days: { dateStr: string; label: string; date: Date; slots: { startISO: string; endISO: string; label: string }[] }[] = [];

    const start = new Date(activeStage.loop.dateRangeStart);
    const end = new Date(activeStage.loop.dateRangeEnd);
    const current = new Date(start);
    current.setUTCHours(0, 0, 0, 0);

    const timeFmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: displayTimezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    while (current <= end) {
      const dateStr = current.toISOString().split("T")[0];
      const dayLabel = current.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });

      const slots: { startISO: string; endISO: string; label: string }[] = [];
      for (let hour = 8; hour < 17; hour++) {
        const slotStart = new Date(current);
        slotStart.setUTCHours(hour, 0, 0, 0);

        const slotEnd = new Date(current);
        slotEnd.setUTCHours(hour + 1, 0, 0, 0);

        const localStart = timeFmt.format(slotStart);
        const localEnd = timeFmt.format(slotEnd);
        const utcStartHH = String(hour).padStart(2, "0");
        const utcEndHH = String(hour + 1).padStart(2, "0");

        slots.push({
          startISO: slotStart.toISOString(),
          endISO: slotEnd.toISOString(),
          label: `${localStart} - ${localEnd} (${utcStartHH}:00-${utcEndHH}:00 UTC)`,
        });
      }

      days.push({
        dateStr,
        label: dayLabel,
        date: new Date(current),
        slots,
      });

      current.setUTCDate(current.getUTCDate() + 1);
    }

    return days;
  }, [activeStage, displayTimezone]);

  // Helper to determine slot state
  function getSlotStatus(startISO: string, endISO: string) {
    const sTime = new Date(startISO).getTime();
    const eTime = new Date(endISO).getTime();

    // 1. Curated by Current Panelist
    const isCurated = curatedSlots.some((slot) => {
      const cs = new Date(slot.start).getTime();
      const ce = new Date(slot.end).getTime();
      return Math.max(sTime, cs) < Math.min(eTime, ce);
    });

    if (isCurated) {
      return "CURATED";
    }

    // 2. Outlook Busy / OOF / Tentative
    const outlookConflict = outlookSchedule.find((item) => {
      const os = new Date(item.start).getTime();
      const oe = new Date(item.end).getTime();
      return Math.max(sTime, os) < Math.min(eTime, oe);
    });

    if (outlookConflict) {
      if (outlookConflict.status === "oof") return "OUTLOOK_OOF";
      if (outlookConflict.status === "tentative") return "OUTLOOK_TENTATIVE";
      return "OUTLOOK_BUSY";
    }

    // 3. Co-Panelist Marked (Overlap Guide Highlight)
    const coPanelistMarked = coPanelistWindows.some((cw: MarkedWindow) => {
      const cws = new Date(cw.startTime).getTime();
      const cwe = new Date(cw.endTime).getTime();
      return Math.max(sTime, cws) < Math.min(eTime, cwe);
    });

    if (coPanelistMarked) {
      return "CO_PANELIST_OVERLAP";
    }

    return "FREE";
  }

  // Toggle slot selection
  function toggleSlot(startISO: string, endISO: string, status: string) {
    if (status === "OUTLOOK_BUSY" || status === "OUTLOOK_OOF") {
      showToast(
        "error",
        "Cannot select this block: You have a conflicting event scheduled on your Microsoft Outlook calendar."
      );
      return;
    }

    setJustSaved(false);

    const sTime = new Date(startISO).getTime();
    const eTime = new Date(endISO).getTime();

    if (status === "CURATED") {
      // Remove
      setCuratedSlots((prev) =>
        prev.filter((slot) => {
          const cs = new Date(slot.start).getTime();
          const ce = new Date(slot.end).getTime();
          return !(Math.max(sTime, cs) < Math.min(eTime, ce));
        })
      );
    } else {
      // Add
      setCuratedSlots((prev) => [...prev, { start: startISO, end: endISO }]);
    }
  }

  // Save manual slots to DB
  async function handleSaveAvailability() {
    if (!activeStage || !selectedPanelistId) return;

    try {
      setSubmitting(true);
      const count = curatedSlots.length;
      const submittedKey = normalizeSlotsKey(curatedSlots);
      const res = await fetch("/api/panelist/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_manual",
          stageId: activeStage.id,
          panelistId: selectedPanelistId,
          windows: curatedSlots.map((s) => ({ startTime: s.start, endTime: s.end })),
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSavedSlotsKey(submittedKey);
        setJustSaved(true);
        showToast(
          "success",
          count > 0
            ? `Saved ${count} available slot${count === 1 ? "" : "s"} for ${activeStage.loop.candidateName}!`
            : `Cleared offered slots for ${activeStage.loop.candidateName}.`
        );

        // Reload stage data so the stage card pill updates immediately (e.g. Slots Pending -> Slots Offered)
        const reloadRes = await fetch(
          `/api/panelist/availability?panelistId=${selectedPanelistId}&stageId=${activeStage.id}`
        );
        const reloadData = await reloadRes.json();
        if (reloadData.success) {
          const stages: StageDetail[] = reloadData.panelist.assignedStages.map(
            (as: { stage: StageDetail }) => as.stage
          );
          setAssignedStages(stages);
          if (reloadData.coPanelistWindows) {
            setCoPanelistWindows(reloadData.coPanelistWindows);
          }
        }
      } else {
        showToast("error", data.error || "Failed to save slots.");
      }
    } catch (err: unknown) {
      showToast("error", getErrorMessage(err, "Error saving availability."));
    } finally {
      setSubmitting(false);
    }
  }

  // 1-Click Apply Weekly Template
  async function handleApplyTemplate() {
    if (!activeStage || !selectedPanelistId) return;

    try {
      setSubmitting(true);
      const res = await fetch("/api/panelist/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply_template",
          stageId: activeStage.id,
          panelistId: selectedPanelistId,
        }),
      });

      const data = await res.json();
      if (data.success) {
        showToast("success", data.message || "Weekly template applied successfully!");

        // Reload data to see template slots and updated stage pill status
        const reloadRes = await fetch(
          `/api/panelist/availability?panelistId=${selectedPanelistId}&stageId=${activeStage.id}`
        );
        const reloadData = await reloadRes.json();
        if (reloadData.success) {
          const stages: StageDetail[] = reloadData.panelist.assignedStages.map(
            (as: { stage: StageDetail }) => as.stage
          );
          setAssignedStages(stages);
          if (reloadData.targetStage) {
            const myMarked = (reloadData.targetStage.markedWindows || [])
              .filter((w: MarkedWindow) => w.panelistId === selectedPanelistId)
              .map((w: MarkedWindow) => ({
                start: new Date(w.startTime).toISOString(),
                end: new Date(w.endTime).toISOString(),
              }));
            setCuratedSlots(myMarked);
            setSavedSlotsKey(normalizeSlotsKey(myMarked));
            setJustSaved(true);
          }
          if (reloadData.coPanelistWindows) {
            setCoPanelistWindows(reloadData.coPanelistWindows);
          }
        }
      } else {
        showToast("error", data.error || "Failed to apply template.");
      }
    } catch (err: unknown) {
      showToast("error", getErrorMessage(err, "Error applying template."));
    } finally {
      setSubmitting(false);
    }
  }

  // Save Tier 2 Preferences
  async function handleSavePreferences(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await fetch("/api/panelist/availability", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          panelistId: selectedPanelistId,
          ...prefForm,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setPanelists((prev) =>
          prev.map((p) => (p.id === selectedPanelistId ? { ...p, ...data.user } : p))
        );
        setShowPrefModal(false);
        showToast("success", "Personal scheduling preferences updated!");
      }
    } catch (err) {
      console.error(err);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="flex items-center gap-3 text-slate-400">
          <div className="h-6 w-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <span>Loading panelist portal...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {/* Top Banner & Switcher */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shrink-0">
            <Users className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight truncate">Panelist Availability</h1>
        </div>

        {/* Panelist Identity / Switcher & Personal Preferences */}
        <div className="flex items-center gap-2.5 shrink-0 flex-wrap sm:flex-nowrap sm:justify-end">
          {isLockedToSelf ? (
            activePanelist && (
              <div className="h-9 inline-flex items-center gap-2 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                <span className="text-slate-500 dark:text-slate-400 font-medium">Signed in as:</span>
                <span>{activePanelist.name}</span>
              </div>
            )
          ) : (
            <div className="flex items-center gap-2">
              <label htmlFor="active-interviewer-select" className="text-xs text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">
                Interviewer:
              </label>
              <div className="relative flex items-center">
                <select
                  id="active-interviewer-select"
                  value={selectedPanelistId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedPanelistId(nextId);
                    setSelectedStageId("");
                    const nextP = panelists.find((p) => p.id === nextId);
                    if (nextP) {
                      setPrefForm({
                        customMaxInterviewsPerDay: nextP.customMaxInterviewsPerDay ?? 2,
                        customMaxInterviewsPerWeek: nextP.customMaxInterviewsPerWeek ?? 8,
                        customBufferMinutes: nextP.customBufferMinutes ?? 15,
                        treatTentativeAsBusy: nextP.treatTentativeAsBusy ?? false,
                      });
                    }
                  }}
                  className="h-9 appearance-none bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-semibold rounded-xl pl-3 pr-8 focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500/30 cursor-pointer"
                >
                  {panelists.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.title || p.department || "Panelist"})
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowPrefModal(true)}
            className="h-9 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Sliders className="h-3.5 w-3.5 text-blue-400 shrink-0" aria-hidden="true" />
            <span>My Preferences</span>
          </button>
        </div>
      </div>

      {notification && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm flex items-start gap-2.5 px-4 py-3 rounded-xl text-sm font-medium border shadow-2xl transition-all ${
            notification.type === "success"
              ? "bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-950/95 dark:border-emerald-500/40 dark:text-emerald-200"
              : "bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/95 dark:border-rose-500/40 dark:text-rose-200"
          }`}
        >
          {notification.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          )}
          <span className="leading-snug">{notification.text}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            aria-label="Dismiss notification"
            className="ml-1 shrink-0 rounded-md p-0.5 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Panelist Assigned Stages Pills */}
      <div className="space-y-3">
        <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">
          Assigned Interview Stages ({assignedStages.length})
        </span>

        {assignedStages.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-900/50 border border-slate-800 text-center space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Registered in Panelist Pool</span>
            </div>
            <p className="text-slate-300 text-sm font-semibold">
              {activePanelist?.name || "Panelist"} is ready for interview assignments!
            </p>
            <p className="text-slate-500 text-xs max-w-md mx-auto">
              No interview stages are currently assigned. Once a recruiter assigns {activePanelist?.name || "this interviewer"} to an active candidate loop, they will be able to pick their available time slots here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {assignedStages.map((stage) => {
              const isSelected = stage.id === selectedStageId;
              const hasSubmitted = stage.panelists.find((p) => p.panelistId === selectedPanelistId)?.hasSubmittedSlots;
              const isPanelFormat = stage.loop.format === "PANEL";

              return (
                <button
                  key={stage.id}
                  onClick={() => setSelectedStageId(stage.id)}
                  className={`text-left p-4 rounded-xl transition-all relative ${
                    isSelected
                      ? "bg-blue-50/90 border-2 border-blue-800 shadow-md ring-2 ring-blue-800/30 text-slate-900 dark:bg-blue-950/60 dark:border-blue-400 dark:shadow-blue-500/20 dark:ring-1 dark:ring-blue-400/40 dark:text-white"
                      : "bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-800 shadow-sm dark:bg-slate-900/70 dark:border-slate-800/80 dark:hover:border-slate-700 dark:hover:bg-slate-900 dark:text-slate-200"
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span
                      className={`text-xs font-bold ${
                        isSelected
                          ? "text-blue-700 dark:text-blue-300"
                          : "text-blue-600 dark:text-blue-400"
                      }`}
                    >
                      {stage.loop.candidateName}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                        hasSubmitted
                          ? isSelected
                            ? "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-400 dark:border-emerald-500/30"
                          : isSelected
                            ? "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/30"
                            : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/20 dark:text-amber-400 dark:border-amber-500/30"
                      }`}
                    >
                      {hasSubmitted ? "Slots Offered" : "Slots Pending"}
                    </span>
                  </div>
                  <h3
                    className={`text-sm font-bold mb-2 line-clamp-1 ${
                      isSelected
                        ? "text-slate-950 dark:text-white"
                        : "text-slate-900 dark:text-white"
                    }`}
                  >
                    {stage.title}
                  </h3>
                  <div
                    className={`flex items-center gap-2 text-xs ${
                      isSelected
                        ? "text-slate-600 dark:text-slate-300"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    <span
                      className={`px-1.5 py-0.5 rounded text-[11px] font-medium border ${
                        isSelected
                          ? "bg-blue-100 text-blue-900 border-blue-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"
                          : "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-transparent"
                      }`}
                    >
                      {stage.loop.format}
                    </span>
                    <span>•</span>
                    <span>{stage.durationMins}m duration</span>
                    {isPanelFormat && (
                      <>
                        <span>•</span>
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                          Panel Overlap
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Interactive Availability Workspace */}
      {activeStage ? (() => {
        const hasCoPanelists = activeStage.panelists.length > 1;
        const displayTz = activeStage.loop.targetTimezone || "Asia/Kolkata";
        const formatWindowDate = (iso: string) =>
          new Date(iso).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            timeZone: displayTz,
          });

        return (
        <div className="space-y-4">
          {/* Loop Context & Action Banner */}
          <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm dark:bg-slate-900 dark:border-slate-800 dark:border-t-white/10 dark:shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-medium flex-wrap">
                <span>
                  {formatWindowDate(activeStage.loop.dateRangeStart)} – {formatWindowDate(activeStage.loop.dateRangeEnd)}
                </span>
                <span aria-hidden="true">•</span>
                <span>{displayTz}</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                {activeStage.title}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Click any free block to offer it to{" "}
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {activeStage.loop.candidateName}
                </span>
                .{hasCoPanelists ? " Co-panelist slots are highlighted in green." : ""}
              </p>
            </div>

            {/* Quick Action Toolbar: Ghost -> Secondary -> Primary */}
            <div className="flex items-center gap-2 shrink-0 flex-wrap lg:flex-nowrap lg:justify-end">
              <button
                type="button"
                onClick={() => {
                  setCuratedSlots([]);
                  setJustSaved(false);
                }}
                disabled={curatedSlots.length === 0}
                className="h-9 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 px-3 rounded-xl bg-transparent hover:bg-rose-50 text-slate-500 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:text-slate-400 dark:hover:text-rose-400 text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Clear</span>
              </button>

              <button
                type="button"
                onClick={handleApplyTemplate}
                disabled={submitting}
                className="h-9 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold border border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-600 transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <CalendarRange className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <span>Apply Weekly Template</span>
              </button>

              <button
                type="button"
                onClick={handleSaveAvailability}
                disabled={submitting || isSavedState}
                className={`h-9 whitespace-nowrap inline-flex items-center gap-1.5 px-4 rounded-xl text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950 ${
                  isSavedState
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 cursor-default"
                    : curatedSlots.length > 0
                      ? "cursor-pointer bg-blue-600 hover:bg-blue-500 text-white shadow-sm disabled:opacity-50"
                      : "cursor-pointer bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-600 disabled:opacity-50"
                }`}
              >
                {isSavedState ? (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Save className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {submitting
                    ? "Saving..."
                    : isSavedState
                      ? `Saved${curatedSlots.length > 0 ? ` (${curatedSlots.length})` : ""}`
                      : curatedSlots.length > 0
                        ? `Submit Slots (${curatedSlots.length})`
                        : "Save (0)"}
                </span>
              </button>
            </div>
          </div>

          {/* Legend / Visual Guide */}
          <div className="flex items-center gap-4 flex-wrap px-4 py-2.5 rounded-xl bg-white border border-slate-200 shadow-xs text-xs dark:bg-slate-900/60 dark:border-slate-800/80 dark:shadow-none">
            <span className="font-semibold text-slate-800 dark:text-slate-300">Legend:</span>
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded bg-blue-600 border border-blue-700 dark:border-blue-400 flex items-center justify-center text-white">
                <Check className="h-2.5 w-2.5" aria-hidden="true" />
              </span>
              <span className="text-slate-700 dark:text-slate-200 font-medium">Your Offered Slot</span>
            </div>
            {hasCoPanelists && (
              <div className="flex items-center gap-1.5">
                <span className="w-4 h-4 rounded bg-emerald-100 border border-emerald-400 flex items-center justify-center text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-500/80 dark:text-emerald-300">
                  <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                </span>
                <span className="text-emerald-800 dark:text-emerald-300 font-medium">Co-Panelist Overlap</span>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded pattern-busy bg-rose-50 border border-rose-300 flex items-center justify-center text-rose-700 dark:border-rose-500/40 dark:text-rose-400">
                <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              </span>
              <span className="text-slate-700 dark:text-slate-300">Outlook Busy</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded pattern-oof bg-purple-50 border border-purple-300 flex items-center justify-center text-purple-700 dark:border-purple-500/40 dark:text-purple-400">
                <Plane className="h-2.5 w-2.5" aria-hidden="true" />
              </span>
              <span className="text-slate-700 dark:text-slate-300">Outlook Out of Office</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded pattern-tentative bg-amber-50 border border-amber-300 flex items-center justify-center text-amber-700 dark:border-amber-500/40 dark:text-amber-400">
                <Clock className="h-2.5 w-2.5" aria-hidden="true" />
              </span>
              <span className="text-slate-700 dark:text-slate-300">Outlook Tentative</span>
            </div>
          </div>

          {/* Interactive Date-by-Date Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {calendarDays.map((day) => (
              <div
                key={day.dateStr}
                className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-col space-y-3 dark:bg-slate-900/90 dark:border-slate-800 dark:border-t-white/10 dark:shadow-lg"
              >
                <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white block">{day.label}</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{day.dateStr}</span>
                </div>

                <div className="space-y-2 flex-1">
                  {day.slots.map((slot) => {
                    const status = getSlotStatus(slot.startISO, slot.endISO);

                    let btnClass = "bg-white border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 text-slate-800 dark:bg-slate-950/60 dark:border-slate-800 dark:hover:border-blue-500 dark:text-slate-300";
                    let badgeText = "Available";
                    let badgeClass = "text-slate-500 dark:text-slate-400";
                    let statusIcon = null;

                    if (status === "CURATED") {
                      btnClass = "bg-blue-600 border-2 border-blue-900 text-white shadow-md shadow-blue-600/30 ring-2 ring-blue-800/40 dark:border-blue-400 dark:ring-1 dark:ring-blue-400/40";
                      badgeText = "Offered by You";
                      badgeClass = "text-blue-100 font-semibold";
                      statusIcon = <Check className="h-3.5 w-3.5 text-blue-100" aria-hidden="true" />;
                    } else if (status === "CO_PANELIST_OVERLAP") {
                      btnClass = "bg-emerald-50 border-2 border-emerald-700 hover:bg-emerald-100/70 text-emerald-950 ring-2 ring-emerald-700/25 dark:bg-emerald-950/40 dark:border-emerald-500/60 dark:hover:bg-emerald-900/50 dark:text-emerald-200 dark:ring-0";
                      badgeText = "Co-Panelist Ready!";
                      badgeClass = "text-emerald-700 dark:text-emerald-300 font-bold animate-pulse";
                      statusIcon = <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />;
                    } else if (status === "OUTLOOK_BUSY") {
                      btnClass = "pattern-busy bg-rose-50/80 border-rose-300 text-rose-950 cursor-not-allowed opacity-80 dark:bg-rose-950/20 dark:border-rose-900/40 dark:text-slate-400";
                      badgeText = "Outlook Busy";
                      badgeClass = "text-rose-700 dark:text-rose-300 font-medium";
                      statusIcon = <Lock className="h-3 w-3 text-rose-600/80 dark:text-rose-400/80" />;
                    } else if (status === "OUTLOOK_OOF") {
                      btnClass = "pattern-oof bg-purple-50/80 border-purple-300 text-purple-950 cursor-not-allowed opacity-80 dark:bg-purple-950/20 dark:border-purple-900/40 dark:text-slate-400";
                      badgeText = "Out of Office";
                      badgeClass = "text-purple-700 dark:text-purple-300 font-medium";
                      statusIcon = <Plane className="h-3 w-3 text-purple-600/80 dark:text-purple-400/80" />;
                    } else if (status === "OUTLOOK_TENTATIVE") {
                      btnClass = "pattern-tentative bg-amber-50/80 border-amber-300 text-amber-950 dark:bg-amber-950/20 dark:border-amber-900/40 dark:text-slate-300";
                      badgeText = "Tentative Hold";
                      badgeClass = "text-amber-700 dark:text-amber-300 font-medium";
                      statusIcon = <Clock className="h-3 w-3 text-amber-600/80 dark:text-amber-400/80" />;
                    }

                    return (
                      <button
                        key={slot.startISO}
                        onClick={() => toggleSlot(slot.startISO, slot.endISO, status)}
                        className={`w-full p-2.5 rounded-xl border text-left transition-all text-xs flex flex-col justify-between ${btnClass}`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span className="font-semibold">{slot.label}</span>
                          {statusIcon}
                        </div>
                        <span className={`text-[10px] mt-1 ${badgeClass}`}>{badgeText}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
        );
      })() : outlookSchedule.length > 0 ? (
        /* Baseline Calendar Preview for newly onboarded panelist with 0 stages */
        <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Calendar className="h-4 w-4 text-emerald-400" />
                <span>Microsoft Outlook Calendar Sync (Next 7 Days)</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Calendar sync is connected. Showing {outlookSchedule.length} busy/standup events for {activePanelist?.name || "interviewer"}.
              </p>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Calendar Connected</span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1">
            {outlookSchedule.slice(0, 6).map((evt, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1"
              >
                <div className="font-semibold text-slate-200 line-clamp-1">
                  {evt.subject || "Busy Calendar Event"}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  {new Date(evt.start).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} • {new Date(evt.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                </div>
                <div
                  className={`text-[10px] uppercase font-bold tracking-wide ${
                    evt.status === "oof"
                      ? "text-purple-700 dark:text-purple-400"
                      : evt.status === "tentative"
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-rose-700 dark:text-rose-400"
                  }`}
                >
                  {evt.status === "oof" ? "Out of Office" : evt.status}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Tier 2 Personal Preferences Modal */}
      {showPrefModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Sliders className="h-5 w-5 text-blue-400" />
                <h3 className="text-lg font-bold text-white">My Scheduling Preferences</h3>
              </div>
              <button
                onClick={() => setShowPrefModal(false)}
                className="text-slate-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              These limits apply only to <strong>{activePanelist?.name}</strong> and replace company defaults.
            </p>

            <form onSubmit={handleSavePreferences} className="space-y-4">
              <div>
                <label htmlFor="prefMaxPerDay" className="block text-xs font-medium text-slate-300 mb-1">
                  Custom Max Interviews / Day
                </label>
                <input
                  id="prefMaxPerDay"
                  type="number"
                  min="1"
                  max="10"
                  value={prefForm.customMaxInterviewsPerDay}
                  onChange={(e) =>
                    setPrefForm({ ...prefForm, customMaxInterviewsPerDay: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                />
              </div>

              <div>
                <label htmlFor="prefMaxPerWeek" className="block text-xs font-medium text-slate-300 mb-1">
                  Custom Max Interviews / Week
                </label>
                <input
                  id="prefMaxPerWeek"
                  type="number"
                  min="1"
                  max="40"
                  value={prefForm.customMaxInterviewsPerWeek}
                  onChange={(e) =>
                    setPrefForm({ ...prefForm, customMaxInterviewsPerWeek: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                />
              </div>

              <div>
                <label htmlFor="prefCustomBuffer" className="block text-xs font-medium text-slate-300 mb-1">
                  Break Between Interviews (Minutes)
                </label>
                <input
                  id="prefCustomBuffer"
                  type="number"
                  min="0"
                  max="60"
                  step="5"
                  value={prefForm.customBufferMinutes}
                  onChange={(e) =>
                    setPrefForm({ ...prefForm, customBufferMinutes: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                />
              </div>

              <label htmlFor="prefTreatTentativeAsBusy" className="flex items-start gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                <input
                  id="prefTreatTentativeAsBusy"
                  type="checkbox"
                  checked={prefForm.treatTentativeAsBusy}
                  onChange={(e) =>
                    setPrefForm({ ...prefForm, treatTentativeAsBusy: e.target.checked })
                  }
                  className="mt-1 h-4 w-4 rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500"
                />
                <div>
                  <span className="text-xs font-medium text-slate-200 block">
                    Treat My Tentative Calendar Holds as Busy
                  </span>
                  <span className="text-[11px] text-slate-400">
                    When enabled, slots overlapping with tentative Outlook events will not be offered to candidates.
                  </span>
                </div>
              </label>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowPrefModal(false)}
                  className="px-4 py-2 rounded-xl text-slate-400 hover:text-white text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-600/30 transition-all"
                >
                  Save Preferences
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PanelistPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[50vh]">
          <div className="flex items-center gap-3 text-slate-400">
            <div className="h-6 w-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <span>Loading Panelist Availability Portal...</span>
          </div>
        </div>
      }
    >
      <PanelistPageContent />
    </Suspense>
  );
}

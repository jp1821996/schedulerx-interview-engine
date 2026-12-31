"use client";

import { useEffect, useState, useMemo, Suspense } from "react";
import Link from "next/link";
import { MetricCard, EmptyState } from "@/components/ui";
import { AddPanelistModal } from "@/components/add-panelist-modal";
import { PanelistRosterDrawer } from "@/components/panelist-roster-drawer";
import { getErrorMessage, PanelistSummary } from "@/lib/types";
import {
  Briefcase,
  Plus,
  Users,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ShieldAlert,
  Layers,
  Sparkles,
  RefreshCw,
  UserCheck,
  UserPlus,
  Shuffle,
  Video,
  Search,
  Filter,
  ChevronDown,
  User,
  Bell,
} from "lucide-react";

interface FeasibilityStatus {
  panelistId: string;
  name: string;
  email: string;
  markedHours: number;
  outlookFreeHours: number;
  hasSubmitted: boolean;
  slaDeadline: string | null;
  slaExpired: boolean;
}

interface PreFlightResult {
  stageId: string;
  stageTitle: string;
  stageOrder: number;
  panelistsMarkedSlotCount: number;
  rawOutlookFreeHours: number;
  candidateVisibleSlotCount: number;
  hasZeroOverlapWarning: boolean;
  hasTimelineCollision: boolean;
  collisionReason?: string;
  panelistStatuses: FeasibilityStatus[];
}

interface BookingRecord {
  id: string;
  attemptNumber: number;
  startTime: string;
  endTime: string;
  status: string;
  cancelReason: string | null;
  teamsMeetingUrl: string | null;
  outlookEventId: string | null;
}

interface StageItem {
  id: string;
  title: string;
  stageOrder: number;
  durationMins: number;
  bufferMinutes: number | null;
  maxSequentialGapMins: number | null;
  isStrictOrder: boolean;
  allowOutlookFallback: boolean;
  status: string;
  bookingToken: string;
  bookingTokenExpiry: string | null;
  panelists: {
    id: string;
    panelistId: string;
    isLead: boolean;
    hasSubmittedSlots: boolean;
    panelist: {
      id: string;
      name: string;
      email: string;
      title: string | null;
      department: string | null;
    };
  }[];
  markedWindows: { id: string; panelistId: string; startTime: string; endTime: string }[];
  bookings: BookingRecord[];
  feasibility?: PreFlightResult;
}

interface LoopItem {
  id: string;
  title: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone: string | null;
  targetTimezone: string;
  dateRangeStart: string;
  dateRangeEnd: string;
  format: "ONE_ON_ONE" | "PANEL" | "SAME_DAY_SEQUENTIAL" | "GATE_KEPT_MULTI_STAGE";
  status: string;
  allowOutlookFallback: boolean;
  recruiter: {
    id: string;
    name: string;
    email: string;
  };
  stages: StageItem[];
}

function RecruiterDashboardContent() {
  const [loops, setLoops] = useState<LoopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [notification, setNotification] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Available panelists for new loops or swaps
  const [allPanelists, setAllPanelists] = useState<PanelistSummary[]>([]);

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTION_REQUIRED" | "READY" | "CONFIRMED">("ALL");
  const [formatFilter, setFormatFilter] = useState<string>("ALL");

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAddPanelistModal, setShowAddPanelistModal] = useState(false);
  const [showRosterDrawer, setShowRosterDrawer] = useState(false);
  const [outcomeModalStage, setOutcomeModalStage] = useState<StageItem | null>(null);
  const [collisionModalStage, setCollisionModalStage] = useState<StageItem | null>(null);

  // Outcome Form state
  const [outcomeType, setOutcomeType] = useState<"PASS" | "REJECT" | "CANDIDATE_NO_SHOW" | "PANELIST_NO_SHOW">("PASS");
  const [outcomeNotes, setOutcomeNotes] = useState("");

  // Collision Form state
  const [swapOldPanelistId, setSwapOldPanelistId] = useState("");
  const [swapNewPanelistId, setSwapNewPanelistId] = useState("");
  const [shiftDays, setShiftDays] = useState(2);
  const [remindingKey, setRemindingKey] = useState<string | null>(null);

  // Create Loop Form State
  const [newLoop, setNewLoop] = useState<{
    title: string;
    candidateName: string;
    candidateEmail: string;
    candidatePhone: string;
    targetTimezone: string;
    format: LoopItem["format"];
    dateRangeStart: string;
    dateRangeEnd: string;
    stages: { title: string; durationMins: number; panelistIds: string[] }[];
  }>(() => {
    if (typeof window === "undefined") {
      return {
        title: "",
        candidateName: "",
        candidateEmail: "",
        candidatePhone: "",
        targetTimezone: "Asia/Kolkata",
        format: "ONE_ON_ONE",
        dateRangeStart: "",
        dateRangeEnd: "",
        stages: [{ title: "Technical Assessment", durationMins: 60, panelistIds: [] }],
      };
    }
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 7);
    return {
      title: "",
      candidateName: "",
      candidateEmail: "",
      candidatePhone: "",
      targetTimezone: "Asia/Kolkata",
      format: "ONE_ON_ONE",
      dateRangeStart: tomorrow.toISOString().split("T")[0],
      dateRangeEnd: nextWeek.toISOString().split("T")[0],
      stages: [{ title: "Technical Assessment", durationMins: 60, panelistIds: [] }],
    };
  });

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      setLoading(true);
      const [loopsRes, panelistsRes] = await Promise.all([
        fetch("/api/loops"),
        fetch("/api/panelist/availability"),
      ]);

      if (loopsRes.status === 403) {
        const sessionRes = await fetch("/api/auth/session").catch(() => null);
        const sessionData = sessionRes ? await sessionRes.json().catch(() => null) : null;
        if (sessionData?.success && sessionData.authEnabled && sessionData.user?.role === "PANELIST") {
          window.location.replace("/panelist");
          return;
        }
      }

      const loopsData = await loopsRes.json();
      const panelistsData = await panelistsRes.json();

      if (loopsData.success) {
        setLoops(loopsData.loops);
      }
      if (panelistsData.success) {
        setAllPanelists(panelistsData.panelists || []);
      }
    } catch (err) {
      console.error("Failed to load recruiter data:", err);
    } finally {
      setLoading(false);
    }
  }

  // Handle Post-Interview Outcome
  async function submitOutcome() {
    if (!outcomeModalStage) return;

    try {
      setActionLoading(true);
      const res = await fetch("/api/stages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "record_outcome",
          stageId: outcomeModalStage.id,
          outcome: outcomeType,
          notes: outcomeNotes,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setNotification({ type: "success", text: data.message });
        setOutcomeModalStage(null);
        setOutcomeNotes("");
        await loadData();
      } else {
        setNotification({ type: "error", text: data.error || "Failed to record outcome." });
      }
    } catch (err: unknown) {
      setNotification({ type: "error", text: getErrorMessage(err, "Action failed.") });
    } finally {
      setActionLoading(false);
    }
  }

  // Handle Collision Resolution Actions
  async function executeCollisionAction(action: "swap_panelist" | "override_outlook" | "cascade_shift" | "toggle_strict_order") {
    if (!collisionModalStage) return;

    try {
      setActionLoading(true);
      const payload: {
        action: string;
        stageId: string;
        oldPanelistId?: string;
        newPanelistId?: string;
        shiftDays?: number;
      } = {
        action,
        stageId: collisionModalStage.id,
      };

      if (action === "swap_panelist") {
        payload.oldPanelistId = swapOldPanelistId;
        payload.newPanelistId = swapNewPanelistId;
      } else if (action === "cascade_shift") {
        payload.shiftDays = shiftDays;
      }

      const res = await fetch("/api/stages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (data.success) {
        setNotification({ type: "success", text: data.message });
        setCollisionModalStage(null);
        window.dispatchEvent(new Event("schedulerx:notifications-updated"));
        await loadData();
      } else {
        setNotification({ type: "error", text: data.error || "Action failed." });
      }
    } catch (err: unknown) {
      setNotification({ type: "error", text: getErrorMessage(err, "Action failed.") });
    } finally {
      setActionLoading(false);
    }
  }

  // Handle New Loop Submission
  async function submitCreateLoop(e: React.FormEvent) {
    e.preventDefault();

    try {
      setActionLoading(true);
      const res = await fetch("/api/loops", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newLoop,
          dateRangeStart: `${newLoop.dateRangeStart}T00:00:00.000Z`,
          dateRangeEnd: `${newLoop.dateRangeEnd}T23:59:59.999Z`,
          recruiterId: loops[0]?.recruiter?.id,
        }),
      });

      const data = await res.json();
      if (data.success) {
        const notifiedSuffix =
          typeof data.notifiedCount === "number" && data.notifiedCount > 0
            ? ` Notified ${data.notifiedCount} interviewer${data.notifiedCount === 1 ? "" : "s"}.`
            : "";
        setNotification({ type: "success", text: `Loop "${newLoop.title}" created successfully!${notifiedSuffix}` });
        setShowCreateModal(false);
        window.dispatchEvent(new Event("schedulerx:notifications-updated"));
        await loadData();
      } else {
        setNotification({ type: "error", text: data.error || "Failed to create loop." });
      }
    } catch (err: unknown) {
      setNotification({ type: "error", text: getErrorMessage(err, "Failed to create loop.") });
    } finally {
      setActionLoading(false);
    }
  }

  async function sendReminder(stageId: string, panelistId: string) {
    const key = `${stageId}:${panelistId}`;
    try {
      setRemindingKey(key);
      const res = await fetch("/api/notifications/remind", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stageId, panelistId }),
      });
      const data = await res.json();
      if (data.success) {
        setNotification({ type: "success", text: data.message });
        window.dispatchEvent(new Event("schedulerx:notifications-updated"));
      } else {
        setNotification({ type: "error", text: data.error || "Could not send reminder." });
      }
    } catch (err: unknown) {
      setNotification({ type: "error", text: getErrorMessage(err, "Could not send reminder.") });
    } finally {
      setRemindingKey(null);
    }
  }

  function getFormatBadge(format: string) {
    const pillClass =
      "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-white text-slate-700 border border-slate-200 shadow-xs dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700/80 dark:shadow-none";
    switch (format) {
      case "ONE_ON_ONE":
        return (
          <span className={pillClass}>
            <User className="h-3 w-3 text-slate-500 dark:text-slate-400" />
            1-on-1 Screen
          </span>
        );
      case "PANEL":
        return (
          <span className={pillClass}>
            <Users className="h-3 w-3 text-slate-500 dark:text-slate-400" />
            Panel Interview
          </span>
        );
      case "SAME_DAY_SEQUENTIAL":
        return (
          <span className={pillClass}>
            <Clock className="h-3 w-3 text-slate-500 dark:text-slate-400" />
            Back-to-Back Rounds
          </span>
        );
      case "GATE_KEPT_MULTI_STAGE":
        return (
          <span className={pillClass}>
            <Layers className="h-3 w-3 text-slate-500 dark:text-slate-400" />
            Multi-Stage (Pass to Unlock)
          </span>
        );
      default:
        return (
          <span className={pillClass}>
            {format}
          </span>
        );
    }
  }

  function formatLoopStatus(status: string) {
    switch (status) {
      case "READY_FOR_CANDIDATE":
        return "Ready for Candidate";
      case "AWAITING_PANELIST_SLOTS":
        return "Awaiting Slots";
      case "IN_PROGRESS":
        return "In Progress";
      case "BOOKED":
        return "Confirmed";
      case "RESCHEDULE_REQUIRED":
        return "Reschedule Needed";
      case "COMPLETED":
        return "Completed";
      case "CANCELLED":
        return "Cancelled";
      default:
        return status
          .toLowerCase()
          .split("_")
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
          .join(" ");
    }
  }

  function getStageStatusBadge(status: string) {
    switch (status) {
      case "LOCKED":
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-slate-800 text-slate-400 border border-slate-700">LOCKED</span>;
      case "AWAITING_PANELIST_SLOTS":
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse">AWAITING SLOTS</span>;
      case "READY_FOR_CANDIDATE":
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">READY TO BOOK</span>;
      case "BOOKED":
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">CONFIRMED</span>;
      case "COMPLETED_PASSED":
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-600/30 text-emerald-300 border border-emerald-500">PASSED ✓</span>;
      case "COMPLETED_REJECTED":
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-600/30 text-rose-300 border border-rose-500">REJECTED ✕</span>;
      case "NO_SHOW_CANDIDATE":
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-orange-600/30 text-orange-300 border border-orange-500">CANDIDATE NO-SHOW</span>;
      case "NO_SHOW_PANELIST":
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-red-600/30 text-red-300 border border-red-500">PANELIST NO-SHOW</span>;
      case "RESCHEDULE_REQUIRED":
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse">RESCHEDULE NEEDED</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-slate-800 text-slate-300">{status}</span>;
    }
  }

  // Dashboard KPI metrics
  const metrics = useMemo(() => {
    let actionRequired = 0;
    let readyToBook = 0;
    let confirmedBookings = 0;

    loops.forEach((loop) => {
      const hasAction = loop.stages.some(
        (s) =>
          s.status === "AWAITING_PANELIST_SLOTS" ||
          s.status === "RESCHEDULE_REQUIRED" ||
          s.feasibility?.hasZeroOverlapWarning ||
          s.feasibility?.hasTimelineCollision
      );
      if (hasAction) actionRequired++;

      const isReady = loop.stages.some((s) => s.status === "READY_FOR_CANDIDATE");
      if (isReady) readyToBook++;

      const confirmedCount = loop.stages.filter(
        (s) => s.status === "BOOKED" || s.bookings.some((b) => b.status === "CONFIRMED")
      ).length;
      confirmedBookings += confirmedCount;
    });

    return {
      totalLoops: loops.length,
      actionRequired,
      readyToBook,
      confirmedBookings,
    };
  }, [loops]);

  // Filtered Loops
  const filteredLoops = useMemo(() => {
    return loops.filter((loop) => {
      // 1. Text Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesCandidate =
          loop.candidateName.toLowerCase().includes(q) ||
          loop.candidateEmail.toLowerCase().includes(q) ||
          (loop.candidatePhone && loop.candidatePhone.toLowerCase().includes(q));
        const matchesTitle = loop.title.toLowerCase().includes(q);
        const matchesRecruiter = loop.recruiter.name.toLowerCase().includes(q);
        const matchesStage = loop.stages.some(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.panelists.some((p) => p.panelist.name.toLowerCase().includes(q))
        );
        if (!matchesCandidate && !matchesTitle && !matchesRecruiter && !matchesStage) {
          return false;
        }
      }

      // 2. Format filter
      if (formatFilter !== "ALL" && loop.format !== formatFilter) {
        return false;
      }

      // 3. Status tab filter
      if (statusFilter === "ACTION_REQUIRED") {
        return loop.stages.some(
          (s) =>
            s.status === "AWAITING_PANELIST_SLOTS" ||
            s.status === "RESCHEDULE_REQUIRED" ||
            s.feasibility?.hasZeroOverlapWarning ||
            s.feasibility?.hasTimelineCollision
        );
      }
      if (statusFilter === "READY") {
        return loop.stages.some((s) => s.status === "READY_FOR_CANDIDATE");
      }
      if (statusFilter === "CONFIRMED") {
        return loop.stages.some(
          (s) => s.status === "BOOKED" || s.bookings.some((b) => b.status === "CONFIRMED")
        );
      }

      return true;
    });
  }, [loops, searchQuery, formatFilter, statusFilter]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="flex items-center gap-3 text-slate-400">
          <div className="h-6 w-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <span>Checking interviewer calendars...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 shrink-0">
            <Briefcase className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight truncate">Recruiter Operations Hub</h1>
        </div>

        <div className="flex items-center gap-2 shrink-0 sm:justify-end">
          <button
            type="button"
            onClick={loadData}
            aria-label="Refresh loops"
            title="Refresh"
            className="h-9 w-9 cursor-pointer inline-flex items-center justify-center rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <RefreshCw className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="h-9 cursor-pointer whitespace-nowrap inline-flex items-center gap-2 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-600/30 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            <Plus className="h-4 w-4" />
            <span>Create Interview Loop</span>
          </button>
        </div>
      </div>

      {notification && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium border transition-all ${
            notification.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
              : "bg-rose-500/10 border-rose-500/30 text-rose-300"
          }`}
        >
          {notification.type === "success" ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          <span>{notification.text}</span>
        </div>
      )}

      {/* KPI Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Active Loops"
          value={metrics.totalLoops}
          description="Across all departments & roles"
          icon={<Briefcase className="h-4 w-4" />}
          variant="default"
          isActive={statusFilter === "ALL" && formatFilter === "ALL"}
          onClick={() => {
            setStatusFilter("ALL");
            setFormatFilter("ALL");
          }}
        />

        <MetricCard
          title="Action Required"
          value={metrics.actionRequired}
          description="Schedule conflicts or overdue availability"
          icon={<AlertTriangle className="h-4 w-4" />}
          variant="warning"
          isActive={statusFilter === "ACTION_REQUIRED"}
          onClick={() => setStatusFilter(statusFilter === "ACTION_REQUIRED" ? "ALL" : "ACTION_REQUIRED")}
        />

        <MetricCard
          title="Ready for Candidate"
          value={metrics.readyToBook}
          description="Slots selected, booking link ready"
          icon={<Sparkles className="h-4 w-4" />}
          variant="success"
          isActive={statusFilter === "READY"}
          onClick={() => setStatusFilter(statusFilter === "READY" ? "ALL" : "READY")}
        />

        <MetricCard
          title="Confirmed Bookings"
          value={metrics.confirmedBookings}
          description="Calendar & Teams invites synced"
          icon={<CheckCircle2 className="h-4 w-4" />}
          variant="info"
          isActive={statusFilter === "CONFIRMED"}
          onClick={() => setStatusFilter(statusFilter === "CONFIRMED" ? "ALL" : "CONFIRMED")}
        />
      </div>

      {/* Search, Filters & Pool Actions Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800/80 border-t-white/10">
        <div className="flex flex-1 items-center gap-2.5 flex-wrap min-w-0">
          {/* Search Input */}
          <div className="relative min-w-[220px] flex-1 max-w-lg">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search interview loops"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search candidate, role, panelist..."
              className="w-full h-9 pl-9 pr-8 rounded-xl bg-slate-950/90 border border-slate-700 text-white placeholder-slate-500 text-xs focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500/30 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white text-xs"
                aria-label="Clear search query"
              >
                ✕
              </button>
            )}
          </div>

          <div className="relative flex items-center">
            <Filter className="absolute left-3 h-3.5 w-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
            <select
              aria-label="Filter loops by format"
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value)}
              className="h-9 appearance-none cursor-pointer pl-8 pr-8 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500/30 transition-all"
            >
              <option value="ALL">All Formats</option>
              <option value="ONE_ON_ONE">1-on-1 Screen</option>
              <option value="PANEL">Panel (Overlap)</option>
              <option value="SAME_DAY_SEQUENTIAL">Same-Day Sequential</option>
              <option value="GATE_KEPT_MULTI_STAGE">Gate-Kept Multi-Stage</option>
            </select>
            <ChevronDown className="absolute right-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
          </div>

          {(searchQuery || statusFilter !== "ALL" || formatFilter !== "ALL") && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("ALL");
                setFormatFilter("ALL");
              }}
              className="cursor-pointer text-xs text-blue-600 dark:text-blue-400 hover:text-blue-500 dark:hover:text-blue-300 font-medium underline-offset-4 hover:underline whitespace-nowrap px-1"
            >
              Reset
            </button>
          )}
        </div>

        {/* Right side: Count + Panelist Pool Actions */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-medium tabular-nums whitespace-nowrap pr-1">
            {filteredLoops.length === loops.length
              ? `${loops.length} ${loops.length === 1 ? "loop" : "loops"}`
              : `${filteredLoops.length} of ${loops.length}`}
          </span>

          <div className="hidden lg:block h-5 w-px bg-slate-200 dark:bg-slate-800 mr-1" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setShowRosterDrawer(true)}
            className="h-9 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs font-semibold border border-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Users className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
            <span>Panelists ({allPanelists.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddPanelistModal(true)}
            className="h-9 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs font-semibold border border-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <UserPlus className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
            <span>Add Panelist</span>
          </button>
        </div>
      </div>

      {/* Loops List */}
      <div className="space-y-6">
        {filteredLoops.length === 0 ? (
          <EmptyState
            icon={<Briefcase className="h-6 w-6" />}
            title="No interview loops found"
            description={
              loops.length === 0
                ? "Get started by creating your first candidate interview loop."
                : "No loops match your current search query or filter selection."
            }
            action={
              loops.length > 0
                ? {
                    label: "Clear all filters",
                    onClick: () => {
                      setSearchQuery("");
                      setStatusFilter("ALL");
                      setFormatFilter("ALL");
                    },
                  }
                : undefined
            }
          />
        ) : (
          filteredLoops.map((loop) => (
            <div
              key={loop.id}
              className="rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 dark:border-t-white/10 shadow-sm dark:shadow-xl overflow-hidden"
            >
            {/* Loop Header */}
            <div className="p-6 bg-slate-100/90 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800/80 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5 flex-wrap">
                  {getFormatBadge(loop.format)}
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    Target: {new Date(loop.dateRangeStart).toLocaleDateString()} - {new Date(loop.dateRangeEnd).toLocaleDateString()}
                  </span>
                  <span className="text-xs text-slate-400">•</span>
                  <span className="text-xs text-slate-600 dark:text-slate-400">TZ: {loop.targetTimezone}</span>
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">{loop.title}</h2>
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 flex-wrap">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">Candidate: {loop.candidateName}</span>
                  <span>({loop.candidateEmail})</span>
                  <span>• Recruiter: {loop.recruiter.name}</span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-slate-600 dark:text-slate-400">Status:</span>
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 px-3 py-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs dark:shadow-none">
                  {formatLoopStatus(loop.status)}
                </span>
              </div>
            </div>

            {/* Stages Grid */}
            <div className="p-6 space-y-4">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                Interview Stages ({loop.stages.length})
              </span>

              <div className="space-y-4">
                {loop.stages.map((stage) => {
                  const confirmedBooking = stage.bookings.find((b) => b.status === "CONFIRMED");
                  const feasibility = stage.feasibility;
                  const stageNeedsAttention =
                    stage.status === "AWAITING_PANELIST_SLOTS" ||
                    stage.status === "RESCHEDULE_REQUIRED" ||
                    Boolean(feasibility?.hasZeroOverlapWarning) ||
                    Boolean(feasibility?.hasTimelineCollision);

                  return (
                    <div
                      key={stage.id}
                      className="p-5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800/90 dark:border-t-white/10 space-y-4 hover:border-slate-300 dark:hover:border-slate-700 transition-all"
                    >
                      {/* Stage Top Bar */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className="h-7 w-7 rounded-lg bg-blue-600/20 text-blue-400 border border-blue-500/30 flex items-center justify-center text-xs font-bold">
                            {stage.stageOrder}
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-bold text-white">{stage.title}</h3>
                              {getStageStatusBadge(stage.status)}
                            </div>
                            <span className="text-xs text-slate-400">
                              Duration: {stage.durationMins}m | Order: {stage.isStrictOrder ? "Sequential" : "Any order"}
                            </span>
                          </div>
                        </div>

                        {/* Stage Actions */}
                        <div className="flex items-center gap-2 flex-wrap">
                          {/* Candidate Link */}
                          <Link
                            href={`/book/${stage.bookingToken}`}
                            target="_blank"
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-colors"
                          >
                            <ExternalLink className="h-3.5 w-3.5 text-blue-400" />
                            <span>Candidate Booking Link</span>
                          </Link>

                          {/* Post-Interview Outcome Trigger */}
                          {confirmedBooking && (
                            <button
                              onClick={() => {
                                setOutcomeModalStage(stage);
                                setOutcomeType("PASS");
                              }}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 text-xs font-semibold border border-emerald-500/30 transition-colors"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>Record Outcome</span>
                            </button>
                          )}

                          {/* Collision / Swap Resolution Trigger */}
                          <button
                            onClick={() => {
                              setCollisionModalStage(stage);
                              setSwapNewPanelistId("");
                              if (stage.panelists.length > 0) {
                                setSwapOldPanelistId(stage.panelists[0].panelistId);
                              } else {
                                setSwapOldPanelistId("");
                              }
                            }}
                            className={`cursor-pointer flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                              stageNeedsAttention
                                ? "bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border-amber-500/25"
                                : "bg-white hover:bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700"
                            }`}
                          >
                            <Shuffle className="h-3.5 w-3.5" />
                            <span>Manage Stage</span>
                          </button>
                        </div>
                      </div>

                      {/* Panelists & Pre-Flight Outlook Feasibility Ribbon */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                        {/* Assigned Panelists */}
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                            Assigned Interviewers
                          </span>
                          <div className="flex items-center gap-2 flex-wrap">
                            {stage.panelists.map((sp) => (
                              <div
                                key={sp.id}
                                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200"
                              >
                                <span className="font-medium text-white">{sp.panelist.name}</span>
                                {sp.isLead && (
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-500/20 text-blue-400">
                                    Lead
                                  </span>
                                )}
                                <span
                                  className={`h-2 w-2 rounded-full ${
                                    sp.hasSubmittedSlots ? "bg-emerald-400" : "bg-amber-400 animate-ping"
                                  }`}
                                  title={sp.hasSubmittedSlots ? "Slots Offered" : "Awaiting Availability"}
                                />
                                {!sp.hasSubmittedSlots &&
                                  stage.status !== "LOCKED" &&
                                  stage.status !== "BOOKED" &&
                                  stage.status !== "COMPLETED_PASSED" &&
                                  stage.status !== "COMPLETED_REJECTED" && (
                                    <button
                                      type="button"
                                      disabled={remindingKey === `${stage.id}:${sp.panelistId}`}
                                      onClick={() => sendReminder(stage.id, sp.panelistId)}
                                      title={`Send availability reminder to ${sp.panelist.name}`}
                                      className="cursor-pointer ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-500/10 dark:hover:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/30 text-[10px] font-semibold transition-colors disabled:opacity-50"
                                    >
                                      <Bell className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                      <span>{remindingKey === `${stage.id}:${sp.panelistId}` ? "Sending..." : "Remind"}</span>
                                    </button>
                                  )}
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Pre-Flight Feasibility Scanner Metrics */}
                        {feasibility && (
                          <div className="space-y-1.5">
                            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                              Calendar Availability Check
                            </span>
                            <div className="flex items-center gap-3 text-xs flex-wrap">
                              <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300">
                                Submitted Slots: <strong className="text-white">{feasibility.panelistsMarkedSlotCount}</strong>
                              </span>
                              <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300">
                                Free on Outlook: <strong className="text-white">{feasibility.rawOutlookFreeHours}h</strong>
                              </span>
                              <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300">
                                Candidate Slots:{" "}
                                <strong
                                  className={
                                    feasibility.candidateVisibleSlotCount > 0
                                      ? "text-emerald-400"
                                      : "text-rose-400 font-bold"
                                  }
                                >
                                  {feasibility.candidateVisibleSlotCount}
                                </strong>
                              </span>

                              {/* Warnings & Badges */}
                              {feasibility.hasZeroOverlapWarning && (
                                <span className="px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[11px] font-bold flex items-center gap-1">
                                  <AlertTriangle className="h-3 w-3" />
                                  Zero Overlap Warning
                                </span>
                              )}

                              {feasibility.hasTimelineCollision && (
                                <span className="px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[11px] font-bold flex items-center gap-1">
                                  <ShieldAlert className="h-3 w-3" />
                                  Timeline Collision
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Confirmed Booking Banner (if booked) */}
                      {confirmedBooking && (
                        <div className="p-3.5 rounded-xl bg-blue-950/30 border border-blue-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                          <div className="space-y-0.5">
                            <span className="font-semibold text-blue-400 block">
                              Confirmed Booking{confirmedBooking.attemptNumber > 1 ? ` (Reschedule #${confirmedBooking.attemptNumber - 1})` : ""}
                            </span>
                            <span className="text-slate-600 dark:text-slate-300">
                              Time:{" "}
                              {new Date(confirmedBooking.startTime).toLocaleString("en-US", {
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                                timeZone: loop.targetTimezone || "UTC",
                              })}{" "}
                              –{" "}
                              {new Date(confirmedBooking.endTime).toLocaleTimeString("en-US", {
                                hour: "numeric",
                                minute: "2-digit",
                                timeZone: loop.targetTimezone || "UTC",
                              })}{" "}
                              ({loop.targetTimezone || "UTC"})
                            </span>
                          </div>

                          {confirmedBooking.teamsMeetingUrl && (
                            <a
                              href={confirmedBooking.teamsMeetingUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold transition-colors w-fit"
                            >
                              <Video className="h-3.5 w-3.5" />
                              <span>Join Microsoft Teams</span>
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ))
      )}
    </div>

      {/* Modal 1: Post-Interview Outcome Dialog */}
      {outcomeModalStage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 border-t-white/10 p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-lg font-bold text-white">Record Post-Interview Outcome</h3>
              <button onClick={() => setOutcomeModalStage(null)} className="text-slate-400 hover:text-white">✕</button>
            </div>

            <div className="text-xs text-slate-300">
              Round: <strong>{outcomeModalStage.title}</strong>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-400 uppercase">Select Evaluation Result</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOutcomeType("PASS")}
                  className={`p-3 rounded-xl text-xs font-bold text-left transition-all ${
                    outcomeType === "PASS"
                      ? "bg-emerald-50 border-2 border-emerald-700 text-emerald-950 ring-2 ring-emerald-700/30 dark:bg-emerald-600/30 dark:border-emerald-500 dark:text-emerald-300 dark:ring-0"
                      : "bg-white border border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-700"
                  }`}
                >
                  ✓ Pass (Unlock Next Round)
                </button>

                <button
                  type="button"
                  onClick={() => setOutcomeType("REJECT")}
                  className={`p-3 rounded-xl text-xs font-bold text-left transition-all ${
                    outcomeType === "REJECT"
                      ? "bg-rose-50 border-2 border-rose-700 text-rose-950 ring-2 ring-rose-700/30 dark:bg-rose-600/30 dark:border-rose-500 dark:text-rose-300 dark:ring-0"
                      : "bg-white border border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-700"
                  }`}
                >
                  ✕ Reject Candidate
                </button>

                <button
                  type="button"
                  onClick={() => setOutcomeType("CANDIDATE_NO_SHOW")}
                  className={`p-3 rounded-xl text-xs font-bold text-left transition-all ${
                    outcomeType === "CANDIDATE_NO_SHOW"
                      ? "bg-amber-50 border-2 border-amber-700 text-amber-950 ring-2 ring-amber-700/30 dark:bg-orange-600/30 dark:border-orange-500 dark:text-orange-300 dark:ring-0"
                      : "bg-white border border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-700"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Candidate No-Show
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOutcomeType("PANELIST_NO_SHOW")}
                  className={`p-3 rounded-xl text-xs font-bold text-left transition-all ${
                    outcomeType === "PANELIST_NO_SHOW"
                      ? "bg-red-50 border-2 border-red-700 text-red-950 ring-2 ring-red-700/30 dark:bg-red-600/30 dark:border-red-500 dark:text-red-300 dark:ring-0"
                      : "bg-white border border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-700"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Panelist No-Show
                  </span>
                </button>
              </div>

              <div>
                <label htmlFor="outcomeNotes" className="block text-xs font-semibold text-slate-300 uppercase mb-1">Debrief & Outcome Notes</label>
                <textarea
                  id="outcomeNotes"
                  rows={3}
                  value={outcomeNotes}
                  onChange={(e) => setOutcomeNotes(e.target.value)}
                  placeholder="Notes from debrief or cancellation reason..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setOutcomeModalStage(null)}
                className="px-4 py-2 rounded-xl text-slate-400 hover:text-white text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={submitOutcome}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-600/30 disabled:opacity-50"
              >
                {actionLoading ? "Submitting..." : "Confirm Outcome"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Timeline Collision & Override Actions */}
      {collisionModalStage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 border-t-white/10 p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Shuffle className="h-5 w-5 text-amber-400" />
                <h3 className="text-lg font-bold text-white">Resolve Schedule Issues</h3>
              </div>
              <button onClick={() => setCollisionModalStage(null)} aria-label="Close modal" className="text-slate-400 hover:text-white">✕</button>
            </div>

            <div className="text-xs text-slate-300">
              Target Round: <strong>{collisionModalStage.title}</strong>
            </div>

            <div className="space-y-4 text-xs">
              {/* Action 1: Swap Panelist */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <span className="font-bold text-white block">1. Swap Interviewer</span>
                <p className="text-slate-400 text-[11px]">
                  Replace an unavailable interviewer with someone else without cancelling the loop.
                </p>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label htmlFor="swapOldPanelistSelect" className="text-[10px] text-slate-300 block mb-0.5">Replace</label>
                    <select
                      id="swapOldPanelistSelect"
                      value={swapOldPanelistId}
                      onChange={(e) => setSwapOldPanelistId(e.target.value)}
                      className="w-full p-1.5 rounded bg-slate-900 border border-slate-700 text-white text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      {collisionModalStage.panelists.map((sp) => (
                        <option key={sp.panelistId} value={sp.panelistId}>
                          {sp.panelist.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="swapNewPanelistSelect" className="text-[10px] text-slate-300 block mb-0.5">With New Panelist</label>
                    <select
                      id="swapNewPanelistSelect"
                      value={swapNewPanelistId}
                      onChange={(e) => setSwapNewPanelistId(e.target.value)}
                      className="w-full p-1.5 rounded bg-slate-900 border border-slate-700 text-white text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <option value="">Select Panelist...</option>
                      {allPanelists
                        .filter((p) => !collisionModalStage.panelists.some((sp) => sp.panelistId === p.id))
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.title || p.department})
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!swapNewPanelistId || actionLoading}
                  onClick={() => executeCollisionAction("swap_panelist")}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold disabled:opacity-50"
                >
                  Swap Interviewer
                </button>
              </div>

              {/* Action 2: Recruiter Override */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <span className="font-bold text-white block">2. Use Full Outlook Calendar</span>
                <p className="text-slate-400 text-[11px]">
                  Skips manual slot selection and shares the interviewer&apos;s free Outlook time directly with the candidate.
                </p>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => executeCollisionAction("override_outlook")}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold disabled:opacity-50"
                >
                  {collisionModalStage.allowOutlookFallback ? "Stop Using Full Outlook Calendar" : "Use Full Outlook Calendar"}
                </button>
              </div>

              {/* Action 3: Cascade Shift Subsequent Stages */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <span className="font-bold text-white block">3. Push Later Rounds Forward</span>
                <p className="text-slate-400 text-[11px]">
                  Move all following rounds forward by a few days to free up crowded dates.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="number"
                    min="1"
                    max="14"
                    value={shiftDays}
                    onChange={(e) => setShiftDays(Number(e.target.value))}
                    className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-white text-xs"
                  />
                  <span className="text-slate-400 text-xs">days forward</span>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => executeCollisionAction("cascade_shift")}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold disabled:opacity-50"
                  >
                    Shift Timeline
                  </button>
                </div>
              </div>

              {/* Action 4: Toggle Strict Stage Order */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <span className="font-bold text-white block">4. Allow Booking Out of Order</span>
                <p className="text-slate-400 text-[11px]">
                  Let this round be booked before earlier rounds finish.
                </p>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => executeCollisionAction("toggle_strict_order")}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold disabled:opacity-50"
                >
                  {collisionModalStage.isStrictOrder ? "Allow Out of Order" : "Require Order"}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setCollisionModalStage(null)}
                className="px-4 py-2 rounded-xl text-slate-400 hover:text-white text-xs font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Create New Loop Dialog */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-800 border-t-white/10 p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-lg font-bold text-white">Create Candidate Interview Loop</h3>
              <button onClick={() => setShowCreateModal(false)} aria-label="Close modal" className="text-slate-400 hover:text-white">✕</button>
            </div>

            <form onSubmit={submitCreateLoop} className="space-y-4 text-xs">
              <div>
                <label htmlFor="newLoopTitle" className="block font-semibold text-slate-300 mb-1">Loop Title / Position</label>
                <input
                  id="newLoopTitle"
                  type="text"
                  required
                  placeholder="e.g. Staff Distributed Systems Engineer Loop"
                  value={newLoop.title}
                  onChange={(e) => setNewLoop({ ...newLoop, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="newLoopCandidateName" className="block font-semibold text-slate-300 mb-1">Candidate Name</label>
                  <input
                    id="newLoopCandidateName"
                    type="text"
                    required
                    placeholder="Candidate full name"
                    value={newLoop.candidateName}
                    onChange={(e) => setNewLoop({ ...newLoop, candidateName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="newLoopCandidateEmail" className="block font-semibold text-slate-300 mb-1">Candidate Email</label>
                  <input
                    id="newLoopCandidateEmail"
                    type="email"
                    required
                    placeholder="candidate@example.com"
                    value={newLoop.candidateEmail}
                    onChange={(e) => setNewLoop({ ...newLoop, candidateEmail: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="newLoopFormat" className="block font-semibold text-slate-300 mb-1">Loop Format</label>
                  <select
                    id="newLoopFormat"
                    value={newLoop.format}
                    onChange={(e) => setNewLoop({ ...newLoop, format: e.target.value as LoopItem["format"] })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                  >
                    <option value="ONE_ON_ONE">1-on-1 Screen</option>
                    <option value="PANEL">Panel (Multi-Panelist Overlap)</option>
                    <option value="SAME_DAY_SEQUENTIAL">Same-Day Sequential</option>
                    <option value="GATE_KEPT_MULTI_STAGE">Gate-Kept Multi-Stage</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="newLoopDateStart" className="block font-semibold text-slate-300 mb-1">Start Date</label>
                  <input
                    id="newLoopDateStart"
                    type="date"
                    required
                    value={newLoop.dateRangeStart}
                    onChange={(e) => setNewLoop({ ...newLoop, dateRangeStart: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="newLoopDateEnd" className="block font-semibold text-slate-300 mb-1">End Date</label>
                  <input
                    id="newLoopDateEnd"
                    type="date"
                    required
                    value={newLoop.dateRangeEnd}
                    onChange={(e) => setNewLoop({ ...newLoop, dateRangeEnd: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                  />
                </div>
              </div>

              {/* Stage Builder */}
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <span className="font-semibold text-slate-300 block">Configure Initial Stage</span>
                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="newLoopStageTitle" className="block font-semibold text-slate-300 mb-1">Stage Title</label>
                      <input
                        id="newLoopStageTitle"
                        type="text"
                        value={newLoop.stages[0].title}
                        onChange={(e) => {
                          const updated = [...newLoop.stages];
                          updated[0].title = e.target.value;
                          setNewLoop({ ...newLoop, stages: updated });
                        }}
                        className="w-full px-3 py-2 rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                      />
                    </div>
                    <div>
                      <label htmlFor="newLoopStageDuration" className="block font-semibold text-slate-300 mb-1">Duration (Mins)</label>
                      <input
                        id="newLoopStageDuration"
                        type="number"
                        step="15"
                        min="15"
                        max="180"
                        value={newLoop.stages[0].durationMins}
                        onChange={(e) => {
                          const updated = [...newLoop.stages];
                          updated[0].durationMins = Number(e.target.value);
                          setNewLoop({ ...newLoop, stages: updated });
                        }}
                        className="w-full px-3 py-2 rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block font-semibold text-slate-300 text-xs">Assign Panelist(s)</label>
                      <button
                        type="button"
                        onClick={() => setShowAddPanelistModal(true)}
                        className="text-xs text-blue-400 hover:text-blue-300 font-medium inline-flex items-center gap-1 transition-colors"
                      >
                        <UserPlus className="h-3 w-3" />
                        <span>Add New Panelist</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {allPanelists.map((p) => {
                        const isSelected = newLoop.stages[0].panelistIds.includes(p.id);
                        return (
                          <button
                            type="button"
                            key={p.id}
                            onClick={() => {
                              const updated = [...newLoop.stages];
                              if (isSelected) {
                                updated[0].panelistIds = updated[0].panelistIds.filter((id) => id !== p.id);
                              } else {
                                updated[0].panelistIds = [...updated[0].panelistIds, p.id];
                              }
                              setNewLoop({ ...newLoop, stages: updated });
                            }}
                            className={`p-2.5 rounded-lg text-left text-xs transition-colors ${
                              isSelected
                                ? "bg-blue-50 border-2 border-blue-800 text-blue-950 font-bold ring-2 ring-blue-800/30 dark:bg-blue-600/30 dark:border-blue-500 dark:text-white dark:ring-0"
                                : "bg-white border border-slate-200 text-slate-700 hover:border-slate-300 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-700"
                            }`}
                          >
                            <span className="block font-semibold">{p.name}</span>
                            <span
                              className={`block text-[10px] ${
                                isSelected
                                  ? "text-blue-700 dark:text-blue-200"
                                  : "text-slate-500 dark:text-slate-400"
                              }`}
                            >
                              {p.title || p.department}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading || newLoop.stages[0].panelistIds.length === 0}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold shadow-lg shadow-blue-600/30 disabled:opacity-50"
                >
                  {actionLoading ? "Creating Loop..." : "Create Loop & Assign Panelists"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Panelist Modal */}
      <AddPanelistModal
        isOpen={showAddPanelistModal}
        onClose={() => setShowAddPanelistModal(false)}
        onSuccess={(newPanelist) => {
          setAllPanelists((prev) => {
            const exists = prev.some((p) => p.id === newPanelist.id);
            return exists ? prev.map((p) => (p.id === newPanelist.id ? newPanelist : p)) : [...prev, newPanelist];
          });
          // If loop creation modal is open, auto-select this new panelist
          if (showCreateModal) {
            setNewLoop((prev) => {
              const updatedStages = [...prev.stages];
              if (!updatedStages[0].panelistIds.includes(newPanelist.id)) {
                updatedStages[0].panelistIds = [...updatedStages[0].panelistIds, newPanelist.id];
              }
              return { ...prev, stages: updatedStages };
            });
          }
          setNotification({
            type: "success",
            text: `Panelist ${newPanelist.name} onboarded!`,
          });
          setTimeout(() => setNotification(null), 5000);
        }}
      />

      {/* Panelist Roster Drawer */}
      <PanelistRosterDrawer
        isOpen={showRosterDrawer}
        onClose={() => setShowRosterDrawer(false)}
        panelists={allPanelists}
        onPanelistDeleted={(deletedId) => {
          setAllPanelists((prev) => prev.filter((p) => p.id !== deletedId));
          setNewLoop((prev) => {
            const updatedStages = [...prev.stages];
            updatedStages[0].panelistIds = updatedStages[0].panelistIds.filter((id) => id !== deletedId);
            return { ...prev, stages: updatedStages };
          });
          setNotification({
            type: "success",
            text: "Panelist removed from pool.",
          });
          setTimeout(() => setNotification(null), 4000);
        }}
        onOpenAddModal={() => {
          setShowAddPanelistModal(true);
        }}
      />
    </div>
  );
}

export default function RecruiterDashboard() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[50vh]">
          <div className="flex items-center gap-3 text-slate-400">
            <div className="h-6 w-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <span>Loading Recruiter Operations Hub...</span>
          </div>
        </div>
      }
    >
      <RecruiterDashboardContent />
    </Suspense>
  );
}

"use client";

import { useEffect, useState, useMemo, useRef, Suspense } from "react";
import { useParams } from "next/navigation";
import {
  Calendar,
  Clock,
  Video,
  CheckCircle2,
  AlertCircle,
  Globe,
  RotateCcw,
  Users,
  ChevronDown,
} from "lucide-react";
import { Badge, EmptyState } from "@/components/ui";
import { getErrorMessage } from "@/lib/types";

interface BookingPageData {
  error?: string;
  isLocked?: boolean;
  isSequentialLoop?: boolean;
  allowDemoReset?: boolean;
  stage?: {
    id: string;
    title: string;
    stageOrder: number;
    durationMins: number;
    status: string;
    bookingToken: string;
  };
  loop?: {
    id: string;
    title: string;
    candidateName: string;
    candidateEmail: string;
    format: string;
    targetTimezone: string;
    recruiterName: string;
    recruiterEmail: string;
    dateRangeStart: string;
    dateRangeEnd: string;
  };
  config?: {
    minBookingLeadTimeHours: number;
    candidateRescheduleCutoffHours: number;
    maxCandidateSelfReschedules: number;
  };
  activeBooking?: {
    id: string;
    attemptNumber: number;
    startTime: string;
    endTime: string;
    teamsMeetingUrl: string | null;
    status: string;
  } | null;
  slots?: SlotItem[];
}

interface SlotItem {
  startTime: string; // UTC ISO
  endTime: string;   // UTC ISO
  stageId?: string;
  panelistNames?: string[];
  isBackToBackChain?: boolean;
  rounds?: {
    stageId: string;
    stageTitle: string;
    stageOrder: number;
    startTime: string;
    endTime: string;
    durationMins: number;
    panelistNames: string[];
  }[];
}

const COMMON_TIMEZONES = [
  { value: "Asia/Kolkata", label: "India Standard Time (IST, UTC+5:30)" },
  { value: "UTC", label: "Coordinated Universal Time (UTC)" },
  { value: "America/New_York", label: "Eastern Time (ET, UTC-4/5)" },
  { value: "America/Los_Angeles", label: "Pacific Time (PT, UTC-7/8)" },
  { value: "Europe/London", label: "Greenwich Mean / British Time (GMT/BST)" },
  { value: "Europe/Berlin", label: "Central European Time (CET, UTC+1/2)" },
  { value: "Asia/Singapore", label: "Singapore / Hong Kong Time (SGT, UTC+8)" },
];

function BookingPageContent() {
  const params = useParams();
  const bookingToken = params?.bookingToken as string;

  const [data, setData] = useState<BookingPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [candidateNotes, setCandidateNotes] = useState("");
  const [targetTimezone, setTargetTimezone] = useState<string>(() => {
    if (typeof window === "undefined") return "Asia/Kolkata";
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
    } catch {
      return "Asia/Kolkata";
    }
  });
  const [notification, setNotification] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const userSelectedTimezoneRef = useRef(false);

  const availableTimezones = useMemo(() => {
    const list = [...COMMON_TIMEZONES];
    if (targetTimezone && !list.some((tz) => tz.value === targetTimezone)) {
      list.unshift({
        value: targetTimezone,
        label: `${targetTimezone} (Local Device Timezone)`,
      });
    }
    return list;
  }, [targetTimezone]);

  // Reschedule mode state
  const [isRescheduling, setIsRescheduling] = useState(false);
  const [rescheduleReason, setRescheduleReason] = useState("");

  useEffect(() => {
    if (!bookingToken) return;
    let active = true;
    async function fetchInitial() {
      try {
        setLoading(true);
        const res = await fetch(`/api/candidate/slots?token=${bookingToken}`);
        const json = await res.json();
        if (!active) return;
        if (json.success) {
          setData(json);
          if (json.loop?.targetTimezone && !userSelectedTimezoneRef.current) {
            setTargetTimezone(json.loop.targetTimezone);
          }
        } else {
          setData({ error: json.error, isLocked: json.isLocked });
        }
      } catch (err) {
        console.error(err);
        if (active) setData({ error: "Failed to connect to scheduling server." });
      } finally {
        if (active) setLoading(false);
      }
    }
    fetchInitial();
    return () => {
      active = false;
    };
  }, [bookingToken]);

  async function loadSlots() {
    try {
      setLoading(true);
      const res = await fetch(`/api/candidate/slots?token=${bookingToken}`);
      const json = await res.json();
      if (json.success) {
        setData(json);
        if (json.loop?.targetTimezone && !userSelectedTimezoneRef.current) {
          setTargetTimezone(json.loop.targetTimezone);
        }
      } else {
        setData({ error: json.error, isLocked: json.isLocked });
      }
    } catch (err) {
      console.error(err);
      setData({ error: "Failed to connect to scheduling server." });
    } finally {
      setLoading(false);
    }
  }

  // Format UTC timestamps into selected candidate timezone
  function formatSlotTime(utcISO: string) {
    try {
      const date = new Date(utcISO);
      return date.toLocaleTimeString("en-US", {
        timeZone: targetTimezone,
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      });
    } catch {
      return utcISO;
    }
  }

  function formatSlotDate(utcISO: string) {
    try {
      const date = new Date(utcISO);
      return date.toLocaleDateString("en-US", {
        timeZone: targetTimezone,
        weekday: "short",
        month: "short",
        day: "numeric",
      });
    } catch {
      return utcISO;
    }
  }

  // Group slots by Date string in candidate's timezone
  const slots = data?.slots;
  const groupedSlots = useMemo(() => {
    if (!slots) return {};
    const groups: { [dateStr: string]: SlotItem[] } = {};

    for (const slot of slots) {
      let dateKey = slot.startTime;
      try {
        dateKey = new Date(slot.startTime).toLocaleDateString("en-US", {
          timeZone: targetTimezone,
          weekday: "short",
          month: "short",
          day: "numeric",
        });
      } catch {
        dateKey = slot.startTime;
      }
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(slot);
    }

    return groups;
  }, [slots, targetTimezone]);

  // Handle Confirm Booking
  async function handleConfirmBooking() {
    if (!selectedSlot) return;

    try {
      setBookingLoading(true);
      setNotification(null);

      if (isRescheduling && data?.activeBooking) {
        // Reschedule endpoint
        const res = await fetch("/api/candidate/reschedule", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookingId: data.activeBooking.id,
            newStartTimeUTC: selectedSlot.startTime,
            newEndTimeUTC: selectedSlot.endTime,
            rescheduleReason: rescheduleReason || "Candidate self-rescheduled",
          }),
        });

        const resData = await res.json();
        if (resData.success) {
          setNotification({ type: "success", text: "Interview rescheduled successfully!" });
          setIsRescheduling(false);
          setSelectedSlot(null);
          setRescheduleReason("");
          await loadSlots();
        } else {
          setNotification({ type: "error", text: resData.error || "Rescheduling failed." });
        }
      } else {
        // New Booking
        const res = await fetch("/api/candidate/book", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookingToken,
            startTimeUTC: selectedSlot.startTime,
            endTimeUTC: selectedSlot.endTime,
            candidateNotes,
            isSequential: data?.isSequentialLoop,
            rounds: selectedSlot.rounds,
          }),
        });

        const resData = await res.json();
        if (resData.success) {
          setNotification({ type: "success", text: "Interview confirmed! Microsoft Teams invitation sent." });
          setSelectedSlot(null);
          setCandidateNotes("");
          await loadSlots();
        } else {
          setNotification({ type: "error", text: resData.error || "Booking failed." });
        }
      }
    } catch (err: unknown) {
      setNotification({ type: "error", text: getErrorMessage(err, "Booking request failed.") });
    } finally {
      setBookingLoading(false);
    }
  }

  // Handle Demo Reset to return to open slot picking
  async function handleResetBookingDemo() {
    try {
      setBookingLoading(true);
      setNotification(null);
      const res = await fetch("/api/candidate/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingToken }),
      });
      const resData = await res.json();
      if (resData.success) {
        setNotification({ type: "success", text: "Demo booking cleared! Open slot picker restored." });
        setIsRescheduling(false);
        setSelectedSlot(null);
        await loadSlots();
      } else {
        setNotification({ type: "error", text: resData.error || "Reset failed." });
      }
    } catch (err: unknown) {
      setNotification({ type: "error", text: getErrorMessage(err, "Reset request failed.") });
    } finally {
      setBookingLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="flex items-center gap-3 text-slate-400">
          <div className="h-6 w-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <span>Finding the best available interview times for your session...</span>
        </div>
      </div>
    );
  }

  if (!data || data.error || !data.stage || !data.loop) {
    return (
      <div className="max-w-md mx-auto my-12 p-8 rounded-2xl bg-slate-900 border border-slate-800 border-t-white/10 text-center space-y-4 shadow-2xl">
        <div className="h-12 w-12 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-400 mx-auto flex items-center justify-center">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-white tracking-tight">Interview Link Unavailable</h2>
        <p className="text-xs text-slate-300 leading-relaxed">{data?.error || "Unable to load interview session."}</p>
        <p className="text-xs text-slate-400">
          This link may have already been completed, expired, or is reserved pending earlier evaluation rounds. Please reach out to your recruiter if you need assistance.
        </p>
      </div>
    );
  }

  const activeBooking = data.activeBooking;
  const stage = data.stage;
  const loop = data.loop;

  return (
    <div className="max-w-4xl mx-auto space-y-8 py-4">
      {/* Top Candidate Welcome Header */}
      <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 border-t-white/10 shadow-xl space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <Badge variant="info" dot>
            Interview Scheduling
          </Badge>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Globe className="h-3.5 w-3.5 text-blue-400" />
            <label htmlFor="timezone-select" className="text-slate-300">Display Timezone:</label>
            <div className="relative flex items-center">
              <select
                id="timezone-select"
                value={targetTimezone}
                onChange={(e) => {
                  userSelectedTimezoneRef.current = true;
                  setTargetTimezone(e.target.value);
                }}
                className="appearance-none bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-medium rounded-lg pl-2.5 pr-8 py-1 focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500/30 cursor-pointer"
              >
                {availableTimezones.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="absolute right-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
            </div>
          </div>
        </div>

        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">{loop.title}</h1>
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            <Badge variant="neutral" size="sm">
              Stage: {stage.title}
            </Badge>
            <Badge variant="neutral" size="sm">
              {stage.durationMins} min session
            </Badge>
          </div>
          <p className="text-xs text-slate-400 mt-2">
            Candidate: <strong className="text-slate-200">{loop.candidateName}</strong> • Recruiter:{" "}
            {loop.recruiterName} ({loop.recruiterEmail})
          </p>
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
          {notification.type === "success" ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          <span>{notification.text}</span>
        </div>
      )}

      {/* Confirmed Booking View */}
      {activeBooking && !isRescheduling && (
        <div className="p-8 rounded-2xl bg-slate-900 border border-emerald-500/30 border-t-white/10 shadow-2xl space-y-6 text-center">
          <div className="h-14 w-14 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 mx-auto flex items-center justify-center">
            <CheckCircle2 className="h-7 w-7" />
          </div>

          <div className="space-y-1">
            <Badge variant="success" dot pulse className="mb-2">
              Interview Confirmed
            </Badge>
            <h2 className="text-xl font-extrabold text-white">You are all set for {data.stage.title}!</h2>
            <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
              We have reserved time with your interview team. A calendar invite and Microsoft Teams video link have been delivered to your email.
            </p>
          </div>

          <div className="max-w-md mx-auto p-4 rounded-xl bg-slate-950/80 border border-slate-800 text-left space-y-2 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400">Date:</span>
              <strong className="text-white">{formatSlotDate(activeBooking.startTime)}</strong>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400">Time (Your Local Zone):</span>
              <strong className="text-white">
                {formatSlotTime(activeBooking.startTime)} - {formatSlotTime(activeBooking.endTime)} ({targetTimezone})
              </strong>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400">Meeting Format:</span>
              <span className="text-blue-400 font-semibold flex items-center gap-1">
                <Video className="h-3 w-3" /> Microsoft Teams
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400">Status:</span>
              <Badge variant="success" size="sm">
                {activeBooking.status}
              </Badge>
            </div>
          </div>

          <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
            {activeBooking.teamsMeetingUrl && (
              <a
                href={activeBooking.teamsMeetingUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-lg shadow-blue-600/30 transition-all"
              >
                <Video className="h-4 w-4" />
                <span>Join Microsoft Teams Call</span>
              </a>
            )}

            <button
              onClick={() => setIsRescheduling(true)}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reschedule Interview</span>
            </button>

            {data.allowDemoReset && (
              <button
                onClick={handleResetBookingDemo}
                disabled={bookingLoading}
                title="Reset demo booking back to open slots to test slot selection"
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold border border-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
                <span>Reset to Open Slots (Demo)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Slot Selection View (for new booking or rescheduling) */}
      {(!activeBooking || isRescheduling) && (
        <div className="space-y-6">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
            <div>
              <h2 className="text-base font-bold text-white">
                {isRescheduling ? "Choose a New Interview Time" : "Choose Your Preferred Interview Time"}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {data.isSequentialLoop
                  ? "This interview consists of back-to-back rounds scheduled on the same day. Choosing one time automatically schedules your complete session."
                  : "All available times are synced live with your interview team. Select the slot that works best for you."}
              </p>
            </div>

            {isRescheduling && (
              <button
                onClick={() => setIsRescheduling(false)}
                className="text-xs text-slate-400 hover:text-white px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 transition-colors"
              >
                Cancel Reschedule
              </button>
            )}
          </div>

          {/* Slots List by Date */}
          {Object.keys(groupedSlots).length === 0 ? (
            <EmptyState
              icon={<Clock className="h-8 w-8 text-amber-400" />}
              title="No Available Interview Slots Found"
              description="All current openings are either booked or outside the upcoming scheduling window. Don't worry — your recruiter has been notified and can open additional time windows."
              action={{
                label: "Request Additional Dates from Recruiter",
                onClick: () => {
                  window.location.href = `mailto:${loop.recruiterEmail}?subject=Request New Dates for ${encodeURIComponent(loop.title)}`;
                },
              }}
            />
          ) : (
            <div className="space-y-6">
              {Object.entries(groupedSlots).map(([dateStr, slots]) => (
                <div key={dateStr} className="space-y-3">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-blue-500 dark:text-blue-400" />
                    <span>{dateStr}</span>
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {slots.map((slot) => {
                      const isSelected =
                        selectedSlot?.startTime === slot.startTime &&
                        selectedSlot?.endTime === slot.endTime;

                      return (
                        <button
                          key={`${slot.startTime}-${slot.endTime}`}
                          type="button"
                          onClick={() => setSelectedSlot(slot)}
                          className={`p-4 rounded-xl text-left transition-all relative focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                            isSelected
                              ? "bg-blue-600 border-2 border-blue-900 text-white shadow-lg shadow-blue-600/30 ring-2 ring-blue-800/40"
                              : "bg-white border border-slate-200 hover:border-blue-500 hover:bg-blue-50/50 text-slate-800 shadow-sm dark:bg-slate-900/80 dark:border-slate-800 dark:hover:border-slate-700 dark:hover:bg-slate-900 dark:text-slate-200"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className={`text-sm font-bold ${isSelected ? "!text-white" : "text-slate-900 dark:text-white"}`}>
                              {formatSlotTime(slot.startTime)} - {formatSlotTime(slot.endTime)}
                            </span>
                            {isSelected && <CheckCircle2 className="h-4 w-4 !text-white" />}
                          </div>

                          {slot.isBackToBackChain && slot.rounds ? (
                            <div className="space-y-1 mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/60 text-[11px]">
                              <Badge variant="purple" size="sm" className="mb-1">
                                Back-to-Back Rounds
                              </Badge>
                              {slot.rounds.map((r, i) => (
                                <div key={r.stageId} className={isSelected ? "!text-blue-100" : "text-slate-600 dark:text-slate-300"}>
                                  {i + 1}. {r.stageTitle} ({r.panelistNames.join(", ")})
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className={`flex items-center gap-1.5 text-[11px] mt-1.5 ${isSelected ? "!text-blue-100" : "text-slate-500 dark:text-slate-400"}`}>
                              <Users className={`h-3 w-3 shrink-0 ${isSelected ? "!text-blue-200" : "text-slate-400"}`} />
                              <span className="truncate">
                                Panel: {slot.panelistNames?.join(", ") || "Assigned Interviewers"}
                              </span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Confirmation Action Footer */}
              {selectedSlot && (
                <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 border-t-white/10 shadow-2xl space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <Badge variant="info" size="sm" className="mb-1">
                        Selected Time
                      </Badge>
                      <h4 className="text-sm font-bold text-white">
                        {formatSlotDate(selectedSlot.startTime)} at {formatSlotTime(selectedSlot.startTime)} -{" "}
                        {formatSlotTime(selectedSlot.endTime)} ({targetTimezone})
                      </h4>
                    </div>
                  </div>

                  {isRescheduling ? (
                    <div>
                      <label htmlFor="reschedule-reason" className="block text-xs font-semibold text-slate-300 mb-1">
                        Reason for Rescheduling (Optional)
                      </label>
                      <input
                        id="reschedule-reason"
                        type="text"
                        placeholder="e.g. Schedule conflict with an existing commitment"
                        value={rescheduleReason}
                        onChange={(e) => setRescheduleReason(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                      />
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="candidate-notes" className="block text-xs font-semibold text-slate-300 mb-1">
                        Anything you&apos;d like the interview team to know? (Optional)
                      </label>
                      <input
                        id="candidate-notes"
                        type="text"
                        placeholder="e.g. Preferred audio/video setup or accessibility accommodations"
                        value={candidateNotes}
                        onChange={(e) => setCandidateNotes(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      disabled={bookingLoading}
                      onClick={handleConfirmBooking}
                      className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-600/30 transition-all disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      {bookingLoading
                        ? "Confirming Your Interview..."
                        : isRescheduling
                        ? "Confirm New Interview Time"
                        : "Confirm Interview Time"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function CandidateBookingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="flex items-center gap-3 text-slate-400">
            <div className="h-6 w-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <span>Loading verified booking options...</span>
          </div>
        </div>
      }
    >
      <BookingPageContent />
    </Suspense>
  );
}

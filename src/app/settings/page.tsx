"use client";

import { useEffect, useState } from "react";
import {
  Save,
  RotateCcw,
  Sliders,
  CheckCircle2,
  Clock,
  ShieldAlert,
  Zap,
  Layers,
} from "lucide-react";
import { getErrorMessage, SystemConfigData } from "@/lib/types";

export default function SettingsPage() {
  const [config, setConfig] = useState<SystemConfigData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    fetchConfig();
  }, []);

  async function fetchConfig() {
    try {
      setLoading(true);
      const res = await fetch("/api/settings");
      const data = await res.json();
      if (data.success) {
        setConfig(data.config);
      }
    } catch (err) {
      console.error("Failed to load settings:", err);
    } finally {
      setLoading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      setSaving(true);
      setMessage(null);
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (data.success) {
        setConfig(data.config);
        setMessage({ type: "success", text: "Global scheduling parameters updated successfully in database!" });
        setTimeout(() => setMessage(null), 4000);
      } else {
        setMessage({ type: "error", text: data.error || "Failed to update settings" });
      }
    } catch (err: unknown) {
      setMessage({ type: "error", text: getErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  function handleChange<K extends keyof SystemConfigData>(key: K, value: SystemConfigData[K]) {
    setConfig((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  if (loading || !config) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="flex items-center gap-3 text-slate-400">
          <div className="h-6 w-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <span>Loading dynamic scheduling configuration...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400">
              <Sliders className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Admin & Scheduling Parameters</h1>
          </div>
          <p className="text-sm text-slate-400">
            Configure Tier 1 global defaults. All parameters cascade dynamically across stages and panelists.
          </p>
        </div>

        {message && (
          <div
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border ${
              message.type === "success"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                : "bg-rose-500/10 border-rose-500/30 text-rose-400"
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{message.text}</span>
          </div>
        )}
      </div>

      {/* Optional Configuration Hierarchy Guide */}
      <details className="group rounded-xl bg-slate-900/60 border border-slate-800 border-t-white/10 text-xs overflow-hidden transition-all">
        <summary className="flex items-center justify-between p-3.5 cursor-pointer text-slate-300 hover:text-white font-medium select-none">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-400" />
            <span>Understanding Configuration Priority & Hierarchy</span>
          </div>
          <span className="text-slate-400 group-open:rotate-180 transition-transform">▼</span>
        </summary>
        <div className="p-4 pt-1 border-t border-slate-800/80 space-y-3">
          <p className="text-slate-400 leading-relaxed text-[11px]">
            Every interview threshold resolves dynamically using this strict priority hierarchy:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-amber-400 uppercase tracking-wider block mb-0.5 text-[10px]">Tier 3 (Highest)</span>
              <span className="text-white font-semibold">Stage & Loop Overrides</span>
              <p className="text-slate-400 text-[11px] mt-1">
                Custom round buffers, sequential gaps, and recruiter Outlook fallback overrides.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-blue-400 uppercase tracking-wider block mb-0.5 text-[10px]">Tier 2 (Mid)</span>
              <span className="text-white font-semibold">Panelist Preferences</span>
              <p className="text-slate-400 text-[11px] mt-1">
                Personal daily limits, weekly availability templates, and tentative calendar rules.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-emerald-400 uppercase tracking-wider block mb-0.5 text-[10px]">Tier 1 (Base)</span>
              <span className="text-white font-semibold">Global System Config</span>
              <p className="text-slate-400 text-[11px] mt-1">
                Enterprise defaults below used whenever Tier 3 or Tier 2 are unspecified.
              </p>
            </div>
          </div>
        </div>
      </details>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Section 1: Durations, Buffers & Limits */}
        <div className="p-6 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl space-y-5">
          <div className="flex items-center gap-2 text-white font-semibold text-base border-b border-slate-800 pb-3">
            <Clock className="h-4 w-4 text-blue-400" />
            <span>Interview Duration, Buffers & Fatigue Guards</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="defaultInterviewDurationMins" className="block text-xs font-medium text-slate-300 mb-1.5">
                Default Duration (Mins)
              </label>
              <input
                id="defaultInterviewDurationMins"
                type="number"
                min="15"
                max="240"
                step="15"
                value={config.defaultInterviewDurationMins}
                onChange={(e) => handleChange("defaultInterviewDurationMins", Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">Default interview length</span>
            </div>

            <div>
              <label htmlFor="defaultBufferMinutes" className="block text-xs font-medium text-slate-300 mb-1.5">
                Default Buffer (Mins)
              </label>
              <input
                id="defaultBufferMinutes"
                type="number"
                min="0"
                max="120"
                step="5"
                value={config.defaultBufferMinutes}
                onChange={(e) => handleChange("defaultBufferMinutes", Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">Cooldown padding before/after</span>
            </div>

            <div>
              <label htmlFor="defaultMaxInterviewsPerDay" className="block text-xs font-medium text-slate-300 mb-1.5">
                Max Interviews / Day
              </label>
              <input
                id="defaultMaxInterviewsPerDay"
                type="number"
                min="1"
                max="10"
                value={config.defaultMaxInterviewsPerDay}
                onChange={(e) => handleChange("defaultMaxInterviewsPerDay", Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">Daily panelist fatigue cap</span>
            </div>

            <div>
              <label htmlFor="defaultMaxInterviewsPerWeek" className="block text-xs font-medium text-slate-300 mb-1.5">
                Max Interviews / Week
              </label>
              <input
                id="defaultMaxInterviewsPerWeek"
                type="number"
                min="1"
                max="40"
                value={config.defaultMaxInterviewsPerWeek}
                onChange={(e) => handleChange("defaultMaxInterviewsPerWeek", Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">Weekly fatigue cap</span>
            </div>
          </div>
        </div>

        {/* Section 2: Candidate Lead Times, Rescheduling & SLA Windows */}
        <div className="p-6 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl space-y-5">
          <div className="flex items-center gap-2 text-white font-semibold text-base border-b border-slate-800 pb-3">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            <span>Lead Times, SLAs & Reschedule Abuse Guards</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="minBookingLeadTimeHours" className="block text-xs font-medium text-slate-300 mb-1.5">
                Min Booking Lead Time (Hours)
              </label>
              <input
                id="minBookingLeadTimeHours"
                type="number"
                min="0"
                max="72"
                value={config.minBookingLeadTimeHours}
                onChange={(e) => handleChange("minBookingLeadTimeHours", Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">Slots closer than this are hidden</span>
            </div>

            <div>
              <label htmlFor="candidateRescheduleCutoffHours" className="block text-xs font-medium text-slate-300 mb-1.5">
                Reschedule Cutoff (Hours)
              </label>
              <input
                id="candidateRescheduleCutoffHours"
                type="number"
                min="1"
                max="72"
                value={config.candidateRescheduleCutoffHours}
                onChange={(e) => handleChange("candidateRescheduleCutoffHours", Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">Self-reschedule locks within window</span>
            </div>

            <div>
              <label htmlFor="maxCandidateSelfReschedules" className="block text-xs font-medium text-slate-300 mb-1.5">
                Max Self Reschedules
              </label>
              <input
                id="maxCandidateSelfReschedules"
                type="number"
                min="0"
                max="5"
                value={config.maxCandidateSelfReschedules}
                onChange={(e) => handleChange("maxCandidateSelfReschedules", Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">Attempts before recruiter locks</span>
            </div>

            <div>
              <label htmlFor="panelistSlotResponseSlaHours" className="block text-xs font-medium text-slate-300 mb-1.5">
                Panelist Slot SLA (Hours)
              </label>
              <input
                id="panelistSlotResponseSlaHours"
                type="number"
                min="1"
                max="168"
                value={config.panelistSlotResponseSlaHours}
                onChange={(e) => handleChange("panelistSlotResponseSlaHours", Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">Target window to submit availability</span>
            </div>
          </div>
        </div>

        {/* Section 3: Outlook Calendar Filtering & Edge Case Toggles */}
        <div className="p-6 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl space-y-5">
          <div className="flex items-center gap-2 text-white font-semibold text-base border-b border-slate-800 pb-3">
            <Zap className="h-4 w-4 text-emerald-400" />
            <span>Microsoft Outlook & Workflow Optimization Rules</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label htmlFor="ignoreAllDayBusyBanners" className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-slate-700 cursor-pointer transition-colors">
              <input
                id="ignoreAllDayBusyBanners"
                type="checkbox"
                checked={config.ignoreAllDayBusyBanners}
                onChange={(e) => handleChange("ignoreAllDayBusyBanners", e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500"
              />
              <div>
                <span className="text-sm font-medium text-slate-200 block">Ignore 24h All-Day Busy Banners</span>
                <span className="text-xs text-slate-400">
                  Filters out non–Out of Office all-day company notices/hackathons so interviews can still be scheduled.
                </span>
              </div>
            </label>

            <label htmlFor="treatTentativeAsBusy" className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-slate-700 cursor-pointer transition-colors">
              <input
                id="treatTentativeAsBusy"
                type="checkbox"
                checked={config.treatTentativeAsBusy}
                onChange={(e) => handleChange("treatTentativeAsBusy", e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500"
              />
              <div>
                <span className="text-sm font-medium text-slate-200 block">Treat Tentative Outlook Holds as Busy</span>
                <span className="text-xs text-slate-400">
                  If enabled globally, tentative calendar items block candidate slots.
                </span>
              </div>
            </label>

            <label htmlFor="autoFallbackToOutlookOnSlaExpiry" className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-slate-700 cursor-pointer transition-colors">
              <input
                id="autoFallbackToOutlookOnSlaExpiry"
                type="checkbox"
                checked={config.autoFallbackToOutlookOnSlaExpiry}
                onChange={(e) => handleChange("autoFallbackToOutlookOnSlaExpiry", e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500"
              />
              <div>
                <span className="text-sm font-medium text-slate-200 block">Auto-Fallback to Raw Outlook on SLA Expiry</span>
                <span className="text-xs text-slate-400">
                  If panelist misses slot submission SLA, automatically open their raw Outlook free time to candidate.
                </span>
              </div>
            </label>

            <label htmlFor="enforceStrictStageOrder" className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-slate-700 cursor-pointer transition-colors">
              <input
                id="enforceStrictStageOrder"
                type="checkbox"
                checked={config.enforceStrictStageOrder}
                onChange={(e) => handleChange("enforceStrictStageOrder", e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500"
              />
              <div>
                <span className="text-sm font-medium text-slate-200 block">Enforce Strict Stage Order Lock</span>
                <span className="text-xs text-slate-400">
                  Stage N+1 stays locked until Stage N is marked passed. Stage N cannot be scheduled after Stage N+1.
                </span>
              </div>
            </label>
          </div>

          <div className="pt-2">
            <label htmlFor="maxSequentialGapMinutes" className="block text-xs font-medium text-slate-300 mb-1.5">
              Max Sequential Back-to-Back Gap (Minutes)
            </label>
            <div className="max-w-xs">
              <input
                id="maxSequentialGapMinutes"
                type="number"
                min="0"
                max="60"
                step="5"
                value={config.maxSequentialGapMinutes}
                onChange={(e) => handleChange("maxSequentialGapMinutes", Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                Allowable break between contiguous same-day rounds
              </span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-between pt-4">
          <button
            type="button"
            onClick={fetchConfig}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-sm font-medium transition-colors"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Reset Changes</span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold shadow-lg shadow-blue-600/30 transition-all disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? "Saving Changes..." : "Save Parameters"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

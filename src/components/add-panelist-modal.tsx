"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import {
  X,
  Search,
  UserPlus,
  Sliders,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
} from "lucide-react";
import { DirectoryUser, getErrorMessage, PanelistSummary } from "@/lib/types";

interface AddPanelistModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newPanelist: PanelistSummary) => void;
}

export function AddPanelistModal({ isOpen, onClose, onSuccess }: AddPanelistModalProps) {
  const [activeTab, setActiveTab] = useState<"directory" | "manual">("directory");

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<DirectoryUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  // Form State
  const [form, setForm] = useState({
    name: "",
    email: "",
    title: "",
    department: "",
    timezone: "Asia/Kolkata",
    avatarUrl: "",
    customMaxInterviewsPerDay: 2,
    customMaxInterviewsPerWeek: 8,
    customBufferMinutes: 15,
    treatTentativeAsBusy: false,
    enableDefaultTemplate: true,
  });

  const [showTier2, setShowTier2] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Abort controller reference for directory search
  const abortControllerRef = useRef<AbortController | null>(null);

  function resetModalState() {
    setSearchQuery("");
    setSearchResults([]);
    setHasSearched(false);
    setSearching(false);
    setErrorMessage(null);
    setShowTier2(false);
    setActiveTab("directory");
    setForm({
      name: "",
      email: "",
      title: "",
      department: "",
      timezone: "Asia/Kolkata",
      avatarUrl: "",
      customMaxInterviewsPerDay: 2,
      customMaxInterviewsPerWeek: 8,
      customBufferMinutes: 15,
      treatTentativeAsBusy: false,
      enableDefaultTemplate: true,
    });
  }

  function handleClose() {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    resetModalState();
    onClose();
  }

  // Close on Escape without closing parent modals/drawers
  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
        }
        resetModalState();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Debounced search with AbortController
  useEffect(() => {
    if (!isOpen || activeTab !== "directory") return;

    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const timeout = setTimeout(async () => {
      try {
        setSearching(true);
        const res = await fetch(`/api/panelists/directory?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (data.success) {
          setSearchResults(data.users || []);
        } else {
          setSearchResults([]);
        }
      } catch (err: unknown) {
        if (!(err instanceof Error && err.name === "AbortError")) {
          console.error("Directory search failed:", err);
          setSearchResults([]);
        }
      } finally {
        setSearching(false);
        setHasSearched(true);
      }
    }, 300);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [searchQuery, activeTab, isOpen]);

  function handleSelectDirectoryUser(user: DirectoryUser) {
    const email = (user.mail || user.userPrincipalName || "").trim().toLowerCase();
    setForm((prev) => ({
      ...prev,
      name: user.displayName,
      email,
      title: user.jobTitle || "",
      department: user.department || "",
      timezone: user.timezone || "Asia/Kolkata",
      avatarUrl: user.avatarUrl || "",
    }));
    setActiveTab("manual"); // Switch to form view for review and submission
  }

  function handleBridgeToManual() {
    setForm((prev) => ({
      ...prev,
      name: searchQuery.trim(),
    }));
    setActiveTab("manual");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim()) {
      setErrorMessage("Please provide both name and corporate email.");
      return;
    }

    try {
      setSubmitting(true);
      setErrorMessage(null);

      const res = await fetch("/api/panelists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });

      const data = await res.json();

      if (data.success && data.panelist) {
        onSuccess(data.panelist);
        handleClose();
      } else {
        setErrorMessage(data.error || "Failed to onboard panelist.");
      }
    } catch (err: unknown) {
      setErrorMessage(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-xl max-h-[88vh] flex flex-col bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/90">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">Onboard Interview Panelist</h2>
              <p className="text-xs text-slate-400">Add an interviewer to the platform scheduling pool</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-950/40 px-6 pt-2">
          <button
            type="button"
            onClick={() => setActiveTab("directory")}
            className={`pb-2.5 px-3 text-xs font-semibold flex items-center gap-2 border-b-2 transition-all ${
              activeTab === "directory"
                ? "border-blue-500 text-blue-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            <span>Search Corporate Directory (Entra ID)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("manual")}
            className={`pb-2.5 px-3 text-xs font-semibold flex items-center gap-2 border-b-2 transition-all ${
              activeTab === "manual"
                ? "border-blue-500 text-blue-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>{form.name ? `Details: ${form.name}` : "Manual Entry / Edit"}</span>
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMessage && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {activeTab === "directory" ? (
            <div className="space-y-4">
              {/* Directory Search Input */}
              <div className="relative">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Type colleague name, email, or department (e.g. Maya, Chen, Platform)..."
                  value={searchQuery}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSearchQuery(next);
                    if (next.trim().length < 2) {
                      setSearchResults([]);
                      setSearching(false);
                      setHasSearched(false);
                    }
                  }}
                  onKeyDown={(e) => {
                    // Trap Enter key to prevent submitting the parent form
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-blue-500 placeholder:text-slate-500"
                  autoFocus
                />
                {searching && (
                  <div className="absolute right-3.5 top-3">
                    <div className="h-4 w-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
              </div>

              {/* Directory Results List */}
              <div className="space-y-2">
                {searchResults.map((user) => {
                  const email = user.mail || user.userPrincipalName;
                  return (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => handleSelectDirectoryUser(user)}
                      className="w-full p-3 rounded-xl bg-slate-950/60 hover:bg-blue-600/10 border border-slate-800 hover:border-blue-500/40 text-left flex items-center justify-between group transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-white overflow-hidden shrink-0">
                          {user.avatarUrl ? (
                            <Image src={user.avatarUrl} alt={user.displayName} width={36} height={36} className="h-full w-full object-cover" />
                          ) : (
                            user.displayName.substring(0, 2).toUpperCase()
                          )}
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-white group-hover:text-blue-400 flex items-center gap-1.5 transition-colors">
                            <span>{user.displayName}</span>
                          </div>
                          <div className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
                            {user.jobTitle && <span>{user.jobTitle}</span>}
                            {user.department && (
                              <>
                                <span>•</span>
                                <span className="text-slate-500">{user.department}</span>
                              </>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">{email}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 text-xs font-medium text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity">
                        <span>Select</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </div>
                    </button>
                  );
                })}

                {/* Empty State / Bridge */}
                {hasSearched && searchResults.length === 0 && searchQuery.trim().length >= 2 && !searching && (
                  <div className="p-6 rounded-xl bg-slate-950/40 border border-dashed border-slate-800 text-center space-y-3">
                    <p className="text-xs text-slate-400">
                      No corporate directory results found matching &ldquo;<span className="text-white font-medium">{searchQuery}</span>&rdquo;.
                    </p>
                    <button
                      type="button"
                      onClick={handleBridgeToManual}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white border border-slate-700 transition-colors"
                    >
                      <span>Add &ldquo;{searchQuery}&rdquo; manually</span>
                      <ArrowRight className="h-3.5 w-3.5 text-blue-400" />
                    </button>
                  </div>
                )}

                {!hasSearched && searchQuery.trim().length < 2 && (
                  <div className="p-6 rounded-xl bg-slate-950/20 border border-slate-800/60 text-center space-y-1 text-slate-500 text-xs">
                    <p>Type at least 2 characters to search Active Directory.</p>
                    <p className="text-[11px] text-slate-600">
                      Or click &ldquo;Manual Entry&rdquo; above to onboard an external interviewer.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Form Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Full Name <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Maya Lin"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Corporate Email <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="e.g. maya.lin@acme-corp.internal"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Title / Role</label>
                  <input
                    type="text"
                    placeholder="e.g. Staff Security Engineer"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Department</label>
                  <input
                    type="text"
                    placeholder="e.g. Core Infrastructure"
                    value={form.department}
                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Primary Timezone</label>
                <select
                  value={form.timezone}
                  onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
                >
                  <option value="Asia/Kolkata">Asia/Kolkata (IST, UTC+05:30)</option>
                  <option value="America/New_York">America/New_York (EST/EDT, UTC-05:00)</option>
                  <option value="America/Los_Angeles">America/Los_Angeles (PST/PDT, UTC-08:00)</option>
                  <option value="Europe/London">Europe/London (GMT/BST, UTC+00:00)</option>
                  <option value="Europe/Berlin">Europe/Berlin (CET/CEST, UTC+01:00)</option>
                  <option value="Asia/Singapore">Asia/Singapore (SGT, UTC+08:00)</option>
                </select>
              </div>

              {/* Collapsible Tier 2 Guardrails */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowTier2(!showTier2)}
                  className="flex items-center justify-between w-full p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-left text-xs font-medium text-slate-300 hover:text-white transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Sliders className="h-3.5 w-3.5 text-blue-400" />
                    <span>Tier 2 Personal Workload Overrides (Optional)</span>
                  </span>
                  {showTier2 ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {showTier2 && (
                  <div className="mt-2.5 p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3.5 animate-in fade-in duration-150">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-400 mb-1">
                          Max Interviews / Day
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="10"
                          value={form.customMaxInterviewsPerDay}
                          onChange={(e) =>
                            setForm({ ...form, customMaxInterviewsPerDay: Number(e.target.value) })
                          }
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-400 mb-1">
                          Max Interviews / Week
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="40"
                          value={form.customMaxInterviewsPerWeek}
                          onChange={(e) =>
                            setForm({ ...form, customMaxInterviewsPerWeek: Number(e.target.value) })
                          }
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        Cooldown / Buffer Minutes
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="60"
                        step="5"
                        value={form.customBufferMinutes}
                        onChange={(e) =>
                          setForm({ ...form, customBufferMinutes: Number(e.target.value) })
                        }
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs"
                      />
                    </div>

                    <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.enableDefaultTemplate}
                        onChange={(e) => setForm({ ...form, enableDefaultTemplate: e.target.checked })}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-blue-600"
                      />
                      <span className="text-[11px] text-slate-300">
                        Seed standard Mon–Fri 09:00–17:00 recurring template (Enables 1-Click Availability)
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.treatTentativeAsBusy}
                        onChange={(e) => setForm({ ...form, treatTentativeAsBusy: e.target.checked })}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-blue-600"
                      />
                      <span className="text-[11px] text-slate-300">
                        Treat panelist tentative calendar holds as busy blocks
                      </span>
                    </label>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 rounded-xl text-slate-400 hover:text-white text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-600/30 transition-all disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <div className="h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Onboarding...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Confirm & Add to Pool</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}


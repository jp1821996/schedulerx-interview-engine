"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  X,
  Users,
  Search,
  ExternalLink,
  Trash2,
  AlertCircle,
  UserPlus,
} from "lucide-react";
import { getErrorMessage, PanelistSummary } from "@/lib/types";

interface PanelistRosterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  panelists: PanelistSummary[];
  onPanelistDeleted: (id: string) => void;
  onOpenAddModal: () => void;
}

export function PanelistRosterDrawer({
  isOpen,
  onClose,
  panelists,
  onPanelistDeleted,
  onOpenAddModal,
}: PanelistRosterDrawerProps) {
  const [filterQuery, setFilterQuery] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filtered = panelists.filter((p) => {
    const q = filterQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q) ||
      (p.title && p.title.toLowerCase().includes(q)) ||
      (p.department && p.department.toLowerCase().includes(q))
    );
  });

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Are you sure you want to remove ${name} from the panelist pool?`)) return;

    try {
      setDeletingId(id);
      setActionError(null);

      const res = await fetch(`/api/panelists?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });

      const data = await res.json();

      if (data.success) {
        onPanelistDeleted(id);
      } else {
        setActionError(data.error || "Failed to remove panelist.");
      }
    } catch (err: unknown) {
      setActionError(getErrorMessage(err, "Failed to remove panelist."));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div className="absolute inset-y-0 right-0 max-w-full flex pl-10">
        <div
          className="w-screen max-w-md bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="p-6 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white tracking-tight">
                  Panelist Pool Roster ({panelists.length})
                </h2>
                <p className="text-xs text-slate-400">Active interviewers available for loops</p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Action Bar & Search */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-950/40 space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filter by name, title, or department..."
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-blue-500 placeholder:text-slate-500"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  onOpenAddModal();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md shadow-blue-600/30 transition-all shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Add Panelist</span>
              </button>
            </div>

            {actionError && (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{actionError}</span>
              </div>
            )}
          </div>

          {/* Panelist Cards List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {filtered.map((panelist) => {
              const maxDay = panelist.customMaxInterviewsPerDay ?? 2;
              const maxWeek = panelist.customMaxInterviewsPerWeek ?? 8;
              const buffer = panelist.customBufferMinutes ?? 15;

              return (
                <div
                  key={panelist.id}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700 space-y-3 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-white overflow-hidden shrink-0">
                        {panelist.avatarUrl ? (
                          <Image src={panelist.avatarUrl} alt={panelist.name} width={40} height={40} className="h-full w-full object-cover" />
                        ) : (
                          panelist.name.substring(0, 2).toUpperCase()
                        )}
                      </div>
                      <div>
                        <div className="text-sm font-bold text-white">{panelist.name}</div>
                        <div className="text-xs text-slate-400">
                          {panelist.title || "Interviewer"}{" "}
                          {panelist.department && (
                            <span className="text-slate-500">• {panelist.department}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">{panelist.email}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={deletingId === panelist.id}
                      onClick={() => handleDelete(panelist.id, panelist.name)}
                      title="Remove from pool"
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                    >
                      {deletingId === panelist.id ? (
                        <div className="h-4 w-4 border-2 border-rose-400 border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  {/* Workload Limits & Preferences */}
                  <div className="flex items-center gap-2 flex-wrap text-[11px]">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300">
                      Cap: {maxDay}/day • {maxWeek}/wk
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300">
                      Buffer: {buffer}m
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-400">
                      {panelist.timezone || "Asia/Kolkata"}
                    </span>
                  </div>

                  {/* Quick Links */}
                  <div className="pt-2 border-t border-slate-900 flex items-center justify-between text-xs">
                    <Link
                      href={`/panelist?panelistId=${panelist.id}`}
                      target="_blank"
                      className="inline-flex items-center gap-1.5 text-blue-400 hover:text-blue-300 font-medium"
                    >
                      <span>Open Availability Portal</span>
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              );
            })}

            {filtered.length === 0 && (
              <div className="p-8 text-center text-slate-500 text-xs space-y-1">
                <p>No panelists matching &ldquo;{filterQuery}&rdquo;</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}


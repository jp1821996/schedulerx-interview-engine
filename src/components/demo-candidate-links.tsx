"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock } from "lucide-react";

const SAMPLE_CANDIDATE_LINKS = [
  { name: "David Kim", type: "1-on-1 Architecture Screen", token: "token-david-arch-1on1" },
  { name: "Amina Al-Mansoor", type: "Multi-Panelist Overlap", token: "token-amina-panel-round" },
  { name: "Lucas Silva", type: "Same-Day Back-to-Back Sequential", token: "token-lucas-round1-seq" },
  { name: "Sophia Bennett", type: "Gate-Kept Multi-Stage (Stage 2 Unlocked)", token: "token-sophia-stage2-people" },
];

export function DemoCandidateLinks() {
  const [isMockMode, setIsMockMode] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((data) => {
        if (active && data?.success && data.isMockMode === true) {
          setIsMockMode(true);
        }
      })
      .catch(() => {
        // Stay hidden on error
      });
    return () => {
      active = false;
    };
  }, []);

  if (!isMockMode) return null;

  return (
    <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 border-t-white/10 shadow-xl space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-white font-bold text-base">
          <Clock className="h-5 w-5 text-emerald-400" />
          <span>Public Candidate Self-Serve Portals (Demo Links)</span>
        </div>
        <span className="text-xs text-slate-400 hidden sm:inline">Calculated via Two-Layer Slot Math</span>
      </div>
      <p className="text-xs text-slate-400">
        Click any link to experience the candidate booking flow with dynamic timezone resolution and atomic 2-phase saga commitment:
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
        {SAMPLE_CANDIDATE_LINKS.map((candidate) => (
          <Link
            key={candidate.token}
            href={`/book/${candidate.token}`}
            className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-emerald-500/50 hover:bg-emerald-50/40 transition-all group dark:bg-slate-950/70 dark:border-slate-800 dark:hover:border-emerald-500/50 dark:hover:bg-slate-900"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-semibold text-slate-800 group-hover:text-emerald-600 dark:text-slate-200 dark:group-hover:text-emerald-400">
                {candidate.name}
              </span>
              <ArrowRight className="h-3 w-3 text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block line-clamp-1">{candidate.type}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

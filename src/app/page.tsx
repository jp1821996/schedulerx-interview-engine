import Link from "next/link";
import { DemoCandidateLinks } from "@/components/demo-candidate-links";
import {
  Briefcase,
  Users,
  Settings,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";

export default function HomePage() {
  const features = [
    {
      title: "Recruiter Dashboard",
      href: "/recruiter",
      icon: Briefcase,
      color: "from-blue-600 to-indigo-600",
      description:
        "Loop management across 4 formats: 1-on-1, Panel overlap, Same-Day Sequential, and Gate-Kept Multi-Stage with live Pre-Flight Outlook Feasibility badges.",
    },
    {
      title: "Panelist Availability",
      href: "/panelist",
      icon: Users,
      color: "from-emerald-600 to-teal-600",
      description:
        "Interactive weekly calendar overlaying live Outlook busy blocks, green co-panelist overlap guides, and 1-click weekly template application.",
    },
    {
      title: "Admin & 3-Tier Dynamic Settings",
      href: "/settings",
      icon: Settings,
      color: "from-purple-600 to-pink-600",
      description:
        "Full runtime configuration form for all scheduling thresholds with cascading resolution: Stage Override > Panelist Preference > Global SystemConfig.",
    },
  ];

  return (
    <div className="space-y-12 max-w-6xl mx-auto py-6">
      {/* Hero Banner */}
      <div className="text-center space-y-4 max-w-3xl mx-auto">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-400 text-xs font-semibold">
          <ShieldCheck className="h-4 w-4" />
          <span>Enterprise Technical Interview Scheduling Engine</span>
        </div>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight leading-tight">
          Intelligent Multi-Stage <br />
          <span className="bg-gradient-to-r from-blue-600 via-indigo-600 to-emerald-600 dark:from-blue-400 dark:via-indigo-400 dark:to-emerald-400 bg-clip-text text-transparent">
            Interview Orchestration
          </span>
        </h1>
        <p className="text-base text-slate-300 leading-relaxed">
          Powered by Microsoft Graph API, 3-Tier Cascading Settings, and automated multi-stage loop resolution. Zero double-booking races, 100% deterministic mock availability.
        </p>

        <div className="flex items-center justify-center gap-3 pt-2">
          <Link
            href="/recruiter"
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm shadow-xl shadow-blue-600/30 transition-all"
          >
            <span>Launch Recruiter Dashboard</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/panelist"
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 font-semibold text-sm transition-all"
          >
            <span>Panelist Portal</span>
          </Link>
        </div>
      </div>

      {/* Feature Navigation Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {features.map((feat) => {
          const Icon = feat.icon;
          return (
            <Link
              key={feat.href}
              href={feat.href}
              className="group p-6 rounded-2xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 hover:bg-slate-900 transition-all flex flex-col justify-between shadow-xl"
            >
              <div className="space-y-4">
                <div
                  className={`h-12 w-12 rounded-xl bg-gradient-to-tr ${feat.color} flex items-center justify-center shadow-lg text-white group-hover:scale-105 transition-transform`}
                >
                  <Icon className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white group-hover:text-blue-400 transition-colors">
                    {feat.title}
                  </h3>
                  <p className="text-xs text-slate-400 mt-2 leading-relaxed">{feat.description}</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-400 pt-6 group-hover:translate-x-1 transition-transform">
                <span>Enter Workspace</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Link>
          );
        })}
      </div>

      {/* Candidate Self-Serve Portals Quick Access (hidden automatically in live mode) */}
      <DemoCandidateLinks />
    </div>
  );
}

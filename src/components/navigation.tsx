"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calendar,
  Users,
  Settings,
  Briefcase,
  ExternalLink,
  ChevronDown,
  Sun,
  Moon,
  LogIn,
  LogOut,
} from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { NotificationBell } from "@/components/notification-bell";

interface SessionState {
  authEnabled: boolean;
  isMockMode: boolean | null;
  user: { id: string; name: string; email: string; role: string } | null;
}

interface DynamicCandidateLink {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  badge: string;
  color: string;
  statusLabel: string;
  statusColor: string;
}

const SEEDED_BOOKING_TOKENS = new Set([
  "token-david-arch-1on1",
  "token-amina-panel-round",
  "token-lucas-round1-seq",
  "token-lucas-round2-seq",
  "token-sophia-stage1-screen",
  "token-sophia-stage2-people",
  "token-sophia-stage3-exec",
]);

function getFormatBadge(format: string): { label: string; color: string } {
  switch (format) {
    case "PANEL":
      return { label: "Panel Interview", color: "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30" };
    case "SAME_DAY_SEQUENTIAL":
      return { label: "Back-to-Back Rounds", color: "bg-purple-500/20 text-purple-600 dark:text-purple-400 border-purple-500/30" };
    case "GATE_KEPT_MULTI_STAGE":
      return { label: "Multi-Stage", color: "bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30" };
    default:
      return { label: "1-on-1", color: "bg-blue-500/20 text-blue-600 dark:text-blue-400 border-blue-500/30" };
  }
}

function getStageStatusMeta(status: string): { label: string; color: string } {
  switch (status) {
    case "READY_FOR_CANDIDATE":
      return { label: "Ready", color: "text-emerald-600 dark:text-emerald-400" };
    case "BOOKED":
      return { label: "Booked", color: "text-blue-600 dark:text-blue-400" };
    case "LOCKED":
      return { label: "Locked", color: "text-slate-500 dark:text-slate-400" };
    case "COMPLETED":
      return { label: "Completed", color: "text-slate-500 dark:text-slate-400" };
    default:
      return { label: "Pending Slots", color: "text-amber-700 dark:text-amber-400" };
  }
}

export function Navigation() {
  const pathname = usePathname();
  const [showLinksMenu, setShowLinksMenu] = useState(false);
  const [dynamicLinks, setDynamicLinks] = useState<DynamicCandidateLink[]>([]);
  const [loadingDynamicLinks, setLoadingDynamicLinks] = useState(false);
  const linksMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showLinksMenu) return;

    function handlePointerDown(event: MouseEvent) {
      if (linksMenuRef.current && !linksMenuRef.current.contains(event.target as Node)) {
        setShowLinksMenu(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setShowLinksMenu(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showLinksMenu]);
  const [session, setSession] = useState<SessionState>({
    authEnabled: false,
    isMockMode: null,
    user: null,
  });

  useEffect(() => {
    if (!showLinksMenu || session.isMockMode !== true) return;
    let active = true;

    fetch("/api/loops")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.success || !Array.isArray(data.loops)) return;
        const custom: DynamicCandidateLink[] = [];
        for (const loop of data.loops) {
          const fmt = getFormatBadge(loop.format);
          const stages = Array.isArray(loop.stages) ? loop.stages : [];
          for (const stage of stages) {
            if (!stage?.bookingToken || SEEDED_BOOKING_TOKENS.has(stage.bookingToken)) continue;
            const statusMeta = getStageStatusMeta(stage.status);
            const candidateName = (loop.candidateName || "Candidate").trim();
            const stageTitle = (stage.title || `Round ${stage.stageOrder || 1}`).trim();
            custom.push({
              id: stage.id,
              title: candidateName,
              subtitle: stageTitle,
              href: `/book/${stage.bookingToken}`,
              badge: fmt.label,
              color: fmt.color,
              statusLabel: statusMeta.label,
              statusColor: statusMeta.color,
            });
          }
        }
        setDynamicLinks(custom);
      })
      .catch(() => {
        // Keep previously loaded dynamic links gracefully
      })
      .finally(() => {
        if (active) setLoadingDynamicLinks(false);
      });

    return () => {
      active = false;
    };
  }, [showLinksMenu, session.isMockMode]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((data) => {
        if (active && data?.success) {
          setSession({
            authEnabled: Boolean(data.authEnabled),
            isMockMode: data.isMockMode !== false,
            user: data.user || null,
          });
        }
      })
      .catch(() => {
        // Keep safe defaults
      });
    return () => {
      active = false;
    };
  }, [pathname]);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    if (typeof window === "undefined") return "dark";
    try {
      const saved = localStorage.getItem("scheduler_theme");
      return saved === "light" || saved === "dark" ? saved : "dark";
    } catch {
      return "dark";
    }
  });

  useEffect(() => {
    try {
      document.documentElement.setAttribute("data-theme", theme);
      document.documentElement.classList.remove("dark", "light");
      document.documentElement.classList.add(theme);
    } catch {
      // Fallback
    }
  }, [theme]);

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    try {
      localStorage.setItem("scheduler_theme", nextTheme);
      document.documentElement.setAttribute("data-theme", nextTheme);
      document.documentElement.classList.remove("dark", "light");
      document.documentElement.classList.add(nextTheme);
    } catch {
      // Fallback
    }
  }

  const isPanelistOnly = session.authEnabled && session.user?.role === "PANELIST";
  const homeHref = isPanelistOnly ? "/panelist" : "/recruiter";

  const navItems = [
    ...(!isPanelistOnly
      ? [{ label: "Recruiter Hub", fullLabel: "Recruiter Dashboard", href: "/recruiter", icon: Briefcase }]
      : []),
    { label: "Panelist Portal", fullLabel: "Panelist Availability", href: "/panelist", icon: Users },
  ];

  const isSettingsActive = pathname.startsWith("/settings");
  const canShowSettings = !isPanelistOnly;

  const candidateLinks = [
    {
      title: "David Kim (1-on-1 Architecture)",
      href: "/book/token-david-arch-1on1",
      badge: "1-on-1",
      color: "bg-blue-500/20 text-blue-400 border-blue-500/30",
    },
    {
      title: "Amina Al-Mansoor (Panel)",
      href: "/book/token-amina-panel-round",
      badge: "Panel Interview",
      color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
    },
    {
      title: "Lucas Silva (Back-to-Back Rounds)",
      href: "/book/token-lucas-round1-seq",
      badge: "Back-to-Back Rounds",
      color: "bg-purple-500/20 text-purple-400 border-purple-500/30",
    },
    {
      title: "Sophia Bennett (Multi-Stage Round 2)",
      href: "/book/token-sophia-stage2-people",
      badge: "Multi-Stage (Pass to Unlock)",
      color: "bg-amber-500/20 text-amber-400 border-amber-500/30",
    },
  ];

  return (
    <header className="sticky top-0 z-50 w-full border-b border-slate-800 bg-slate-950/80 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-4 h-16">
          {/* Left Group: Brand Lockup + Primary Navigation */}
          <div className="flex items-center gap-4 sm:gap-5 min-w-0">
            {/* Logo & Compact Runtime Status */}
            <div className="flex items-center gap-3 shrink-0 min-w-0">
              <Link
                href={homeHref}
                aria-label="SchedulerX Home"
                className="h-9 w-9 shrink-0 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/20"
              >
                <Calendar className="h-5 w-5 text-white" aria-hidden="true" />
              </Link>
              <div className="min-w-0 flex flex-col justify-center">
                <Link href={homeHref} className="text-base font-bold tracking-tight text-white flex items-center gap-2 whitespace-nowrap leading-tight">
                  <span>SchedulerX</span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/25 whitespace-nowrap">
                    Enterprise
                  </span>
                </Link>
                <div className="h-4 flex items-center mt-0.5" role="status" aria-live="polite">
                  {session.isMockMode !== null && (
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap leading-none ${session.isMockMode ? "text-emerald-400" : "text-blue-400"
                        }`}
                    >
                      <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
                        <span
                          className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${session.isMockMode ? "bg-emerald-400" : "bg-blue-400"
                            }`}
                        />
                        <span
                          className={`relative inline-flex rounded-full h-1.5 w-1.5 ${session.isMockMode ? "bg-emerald-500" : "bg-blue-500"
                            }`}
                        />
                      </span>
                      <span>{session.isMockMode ? "Mock Mode" : "Outlook Connected"}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="h-6 w-px bg-slate-800 shrink-0 hidden sm:block" aria-hidden="true" />

            {/* Primary Navigation Links */}
            <nav aria-label="Primary" className="flex items-center gap-1.5 shrink-0">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={item.fullLabel}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isActive
                      ? "bg-blue-600 text-white shadow-md shadow-blue-600/30"
                      : "text-slate-300 hover:text-white hover:bg-slate-800/60"
                      }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right Utilities Cluster */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Candidate Booking Links Quick Jump Dropdown (demo/mock mode only) */}
            {session.isMockMode === true && (
              <div className="relative" ref={linksMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    const next = !showLinksMenu;
                    if (next) setLoadingDynamicLinks(true);
                    setShowLinksMenu(next);
                  }}
                  aria-expanded={showLinksMenu}
                  aria-haspopup="menu"
                  className="cursor-pointer flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 text-slate-300 hover:text-white hover:bg-slate-800/60 transition-all border border-slate-700/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span className="hidden md:inline">Demo Links</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                </button>

                {showLinksMenu && (
                  <div className="absolute right-0 mt-2 w-80 max-h-[75vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-2 z-50">
                    {/* Group 1: Seeded Showcase Formats */}
                    <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                      Showcase Formats
                    </div>
                    <div className="py-1 space-y-1">
                      {candidateLinks.map((link) => (
                        <Link
                          key={link.href}
                          href={link.href}
                          onClick={() => setShowLinksMenu(false)}
                          className="block p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors group"
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-sm font-medium text-slate-800 dark:text-slate-200 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                              {link.title}
                            </span>
                          </div>
                          <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${link.color}`}>
                            {link.badge}
                          </span>
                        </Link>
                      ))}
                    </div>

                    {/* Group 2: Newly Created Loops (Live from DB in Mock Mode) */}
                    {(loadingDynamicLinks || dynamicLinks.length > 0) && (
                      <>
                        <div className="mt-1 px-3 py-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider border-t border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                          <span>Newly Created Loops</span>
                          {!loadingDynamicLinks && (
                            <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 tabular-nums">
                              {dynamicLinks.length}
                            </span>
                          )}
                        </div>
                        <div className="py-1 space-y-1">
                          {loadingDynamicLinks && dynamicLinks.length === 0 ? (
                            <div className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
                              Loading candidate links...
                            </div>
                          ) : (
                            dynamicLinks.map((link) => (
                              <Link
                                key={link.id}
                                href={link.href}
                                onClick={() => setShowLinksMenu(false)}
                                className="block p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors group"
                              >
                                <div className="flex items-center justify-between gap-2 mb-0.5">
                                  <span className="text-sm font-medium text-slate-800 dark:text-slate-200 group-hover:text-blue-700 dark:group-hover:text-blue-400 truncate">
                                    {link.title}
                                  </span>
                                  <span className={`text-[10px] font-semibold shrink-0 ${link.statusColor}`}>
                                    {link.statusLabel}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mb-1">
                                  {link.subtitle}
                                </div>
                                <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${link.color}`}>
                                  {link.badge}
                                </span>
                              </Link>
                            ))
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {session.isMockMode === true && (
              <div className="h-5 w-px bg-slate-800 hidden sm:block" aria-hidden="true" />
            )}

            {/* In-App Notification Bell */}
            <NotificationBell />

            {/* Admin & Tier Settings Gear Icon */}
            {canShowSettings && (
              <Link
                href="/settings"
                aria-label="Scheduling Settings"
                title="Scheduling Settings"
                aria-current={isSettingsActive ? "page" : undefined}
                className={`flex items-center justify-center h-9 w-9 shrink-0 rounded-xl border transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isSettingsActive
                  ? "bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/30"
                  : "bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border-slate-700/80"
                  }`}
              >
                <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            )}

            {/* Theme Toggle Button */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="flex items-center justify-center h-9 w-9 shrink-0 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700/80 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-blue-500" aria-hidden="true" />
              )}
            </button>

            {/* Optional Entra ID Auth Controls */}
            {session.authEnabled && (
              session.user ? (
                <a
                  href="/api/auth/logout"
                  title={`Signed in as ${session.user.name} (${session.user.role})`}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700/80 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Sign Out</span>
                </a>
              ) : (
                <a
                  href={`/api/auth/login?returnTo=${encodeURIComponent(pathname || "/recruiter")}`}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Sign In</span>
                </a>
              )
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

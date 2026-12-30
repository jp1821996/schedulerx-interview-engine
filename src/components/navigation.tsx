"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calendar,
  Users,
  Settings,
  Briefcase,
  ExternalLink,
  ShieldCheck,
  ChevronDown,
  Sun,
  Moon,
  LogIn,
  LogOut,
} from "lucide-react";
import { useState, useEffect } from "react";

interface SessionState {
  authEnabled: boolean;
  isMockMode: boolean | null;
  user: { id: string; name: string; email: string; role: string } | null;
}

export function Navigation() {
  const pathname = usePathname();
  const [showLinksMenu, setShowLinksMenu] = useState(false);
  const [session, setSession] = useState<SessionState>({
    authEnabled: false,
    isMockMode: null,
    user: null,
  });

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

  const navItems = [
    { label: "Recruiter Dashboard", href: "/recruiter", icon: Briefcase },
    { label: "Panelist Availability", href: "/panelist", icon: Users },
    { label: "Admin & Tier Settings", href: "/settings", icon: Settings },
  ];

  const candidateLinks = [
    {
      title: "David Kim (1-on-1 Architecture)",
      href: "/book/token-david-arch-1on1",
      badge: "1-on-1",
      color: "bg-blue-500/20 text-blue-400 border-blue-500/30",
    },
    {
      title: "Amina Al-Mansoor (Panel Overlap)",
      href: "/book/token-amina-panel-round",
      badge: "Panel (Multi-Panelist)",
      color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
    },
    {
      title: "Lucas Silva (Back-to-Back Sequential)",
      href: "/book/token-lucas-round1-seq",
      badge: "Same-Day Back-to-Back",
      color: "bg-purple-500/20 text-purple-400 border-purple-500/30",
    },
    {
      title: "Sophia Bennett (Gate-Kept Stage 2)",
      href: "/book/token-sophia-stage2-people",
      badge: "Gate-Kept Multi-Stage",
      color: "bg-amber-500/20 text-amber-400 border-amber-500/30",
    },
  ];

  return (
    <header className="sticky top-0 z-50 w-full border-b border-slate-800 bg-slate-950/80 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & Product Title */}
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/20">
              <Calendar className="h-5 w-5 text-white" />
            </div>
            <div>
              <Link href="/recruiter" className="text-lg font-bold tracking-tight text-white flex items-center gap-2">
                <span>SchedulerX</span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30">
                  Enterprise
                </span>
              </Link>
              <p className="text-xs text-slate-400 hidden sm:block">Internal Interview Orchestration Engine</p>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="flex items-center gap-1 sm:gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    isActive
                      ? "bg-blue-600 text-white shadow-md shadow-blue-600/30"
                      : "text-slate-300 hover:text-white hover:bg-slate-800/60"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="hidden md:inline">{item.label}</span>
                </Link>
              );
            })}

            {/* Candidate Booking Links Quick Jump Dropdown (demo/mock mode only) */}
            {session.isMockMode === true && (
            <div className="relative">
              <button
                onClick={() => setShowLinksMenu(!showLinksMenu)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800/60 transition-all border border-slate-700/60"
              >
                <ExternalLink className="h-4 w-4 text-emerald-400" />
                <span className="hidden sm:inline">Candidate Portals</span>
                <ChevronDown className="h-3 w-3 text-slate-400" />
              </button>

              {showLinksMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowLinksMenu(false)} />
                  <div className="absolute right-0 mt-2 w-80 rounded-xl bg-slate-900 border border-slate-800 shadow-2xl p-2 z-50">
                    <div className="px-3 py-2 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
                      Sample Candidate Self-Serve Links
                    </div>
                    <div className="py-1 space-y-1">
                      {candidateLinks.map((link) => (
                        <Link
                          key={link.href}
                          href={link.href}
                          onClick={() => setShowLinksMenu(false)}
                          className="block p-2.5 rounded-lg hover:bg-slate-800 transition-colors group"
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-sm font-medium text-slate-200 group-hover:text-blue-400">
                              {link.title}
                            </span>
                          </div>
                          <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${link.color}`}>
                            {link.badge}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
            )}

            {/* Theme Toggle Button */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="flex items-center justify-center h-9 w-9 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700/80 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-blue-500" />
              )}
            </button>
          </nav>

          {/* Microsoft Graph Mode Badge & Optional Entra ID Auth Controls */}
          <div className="hidden lg:flex items-center gap-2 pl-3 border-l border-slate-800">
            {session.isMockMode !== null && (
            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border ${
                session.isMockMode
                  ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-400"
                  : "bg-blue-500/10 border-blue-500/25 text-blue-400"
              }`}
            >
              <span className="relative flex h-2 w-2">
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                    session.isMockMode ? "bg-emerald-400" : "bg-blue-400"
                  }`}
                ></span>
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    session.isMockMode ? "bg-emerald-500" : "bg-blue-500"
                  }`}
                ></span>
              </span>
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                {session.isMockMode ? "MS Graph: Mock Mode" : "MS Graph: Live Connected"}
              </span>
            </div>
            )}

            {session.authEnabled && (
              session.user ? (
                <a
                  href="/api/auth/logout"
                  title={`Signed in as ${session.user.name} (${session.user.role})`}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700/80 text-xs font-medium transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </a>
              ) : (
                <a
                  href={`/api/auth/login?returnTo=${encodeURIComponent(pathname || "/recruiter")}`}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
                >
                  <LogIn className="h-3.5 w-3.5" />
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

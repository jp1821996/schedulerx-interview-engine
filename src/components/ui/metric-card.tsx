import React from "react";

export type MetricCardVariant = "default" | "warning" | "success" | "info";

export interface MetricCardProps {
  title: string;
  value: number | string;
  description: string;
  icon: React.ReactNode;
  variant?: MetricCardVariant;
  isActive?: boolean;
  onClick?: () => void;
  className?: string;
}

export function MetricCard({
  title,
  value,
  description,
  icon,
  variant = "default",
  isActive = false,
  onClick,
  className = "",
}: MetricCardProps) {
  const isClickable = Boolean(onClick);

  const activeClasses: Record<MetricCardVariant, string> = {
    default: "bg-blue-50/80 border-2 border-blue-800 ring-2 ring-blue-800/30 shadow-md text-slate-950 dark:bg-slate-900 dark:border-blue-400 dark:shadow-blue-500/10 dark:text-white dark:ring-0",
    warning: "bg-amber-50/80 border-2 border-amber-700 ring-2 ring-amber-700/30 shadow-md text-amber-950 dark:bg-amber-950/20 dark:border-amber-500/50 dark:shadow-amber-500/10 dark:text-white dark:ring-0",
    success: "bg-emerald-50/80 border-2 border-emerald-700 ring-2 ring-emerald-700/30 shadow-md text-emerald-950 dark:bg-emerald-950/20 dark:border-emerald-500/50 dark:shadow-emerald-500/10 dark:text-white dark:ring-0",
    info: "bg-blue-50/80 border-2 border-blue-800 ring-2 ring-blue-800/30 shadow-md text-blue-950 dark:bg-blue-950/20 dark:border-blue-400 dark:shadow-blue-500/10 dark:text-white dark:ring-0",
  };

  const iconClasses: Record<MetricCardVariant, string> = {
    default: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    warning:
      typeof value === "number" && value > 0
        ? "bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20"
        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
    success:
      typeof value === "number" && value > 0
        ? "bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20"
        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
    info:
      typeof value === "number" && value > 0
        ? "bg-blue-100 text-blue-800 border border-blue-300 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/20"
        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
  };

  const valueClasses: Record<MetricCardVariant, string> = {
    default: "text-slate-900 dark:text-white",
    warning: typeof value === "number" && value > 0 ? "text-amber-700 dark:text-amber-400" : "text-slate-900 dark:text-white",
    success: typeof value === "number" && value > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-slate-900 dark:text-white",
    info: typeof value === "number" && value > 0 ? "text-blue-700 dark:text-blue-400" : "text-slate-900 dark:text-white",
  };

  const content = (
    <>
      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-3">
        <span className="text-xs font-semibold uppercase tracking-wider">{title}</span>
        <div className={`p-2 rounded-xl transition-colors ${iconClasses[variant]}`}>
          {icon}
        </div>
      </div>
      <div className={`text-2xl font-bold tracking-tight ${valueClasses[variant]}`}>
        {value}
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">{description}</p>
    </>
  );

  if (isClickable) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={isActive}
        className={`cursor-pointer p-5 rounded-2xl border text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${
          isActive
            ? activeClasses[variant]
            : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/80 hover:shadow-md shadow-sm dark:bg-slate-900/70 dark:border-slate-800/90 dark:border-t-white/10 dark:hover:border-slate-700 dark:hover:bg-slate-900"
        } ${className}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={`p-5 rounded-2xl border bg-white border-slate-200 shadow-sm dark:bg-slate-900/70 dark:border-slate-800/90 dark:border-t-white/10 ${className}`}
    >
      {content}
    </div>
  );
}

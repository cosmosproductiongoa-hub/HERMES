import { useCallback, useEffect, useMemo, useState } from "react";
import {
  TrendingUp, Cpu, Zap, RefreshCw, ChevronDown, ChevronRight,
  BarChart3, Brain, Calendar, Filter,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@nous-research/ui/ui/components/button";
import { Badge } from "@nous-research/ui/ui/components/badge";
import { Spinner } from "@nous-research/ui/ui/components/spinner";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api";
import type {
  AnalyticsResponse,
  AnalyticsDailyEntry,
  AnalyticsModelEntry,
  AnalyticsSkillEntry,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { usePageHeader } from "@/contexts/usePageHeader";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SkillActivitySkill {
  name: string;
  description?: string;
  category: string;
  enabled: boolean;
  view_count: number;
  manage_count: number;
  total_count: number;
  last_used_at: number | null;
  status: "active" | "idle" | "never_used";
}

interface SkillActivitySummary {
  total_skills: number;
  active_count: number;
  idle_count: number;
  never_used_count: number;
  enabled_count: number;
  disabled_count: number;
}

interface SkillActivityResponse {
  period_days: number;
  skills: SkillActivitySkill[];
  summary: SkillActivitySummary;
}

type SkillFilter = "all" | "active" | "idle" | "never_used" | "enabled" | "disabled";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function timeAgo(ts: number): string {
  const diff = Date.now() / 1000 - ts;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 172800) return "yesterday";
  return `${Math.floor(diff / 86400)}d ago`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatDate(day: string): string {
  const d = new Date(day + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const DEFAULT_PAGE_SIZE = 15;

// ---------------------------------------------------------------------------
// CollapsibleCard
// ---------------------------------------------------------------------------

function CollapsibleCard({
  icon,
  title,
  children,
  defaultOpen,
  headerExtra,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  headerExtra?: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Card>
      <CardHeader
        className="cursor-pointer select-none"
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            {icon}
            <CardTitle className="text-base">{title}</CardTitle>
          </div>
          {headerExtra && (
            <div onClick={(e) => e.stopPropagation()}>{headerExtra}</div>
          )}
        </div>
      </CardHeader>
      {open && <CardContent>{children}</CardContent>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

function usePagination(pageSize = DEFAULT_PAGE_SIZE) {
  const [page, setPage] = useState(1);

  const reset = useCallback(() => setPage(1), []);

  const paginate = useCallback(
    <T,>(items: T[]) => {
      const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
      const start = (page - 1) * pageSize;
      const end = Math.min(start + pageSize, items.length);
      return { pageItems: items.slice(start, end), start: start + 1, end, totalPages };
    },
    [page, pageSize],
  );

  return { page, setPage: (p: number) => setPage(Math.max(1, p)), reset, paginate };
}

function PaginationBar({
  total,
  start,
  end,
  totalPages,
  page,
  onPage,
}: {
  total: number;
  start: number;
  end: number;
  totalPages: number;
  page: number;
  onPage: (p: number) => void;
}) {
  if (total <= DEFAULT_PAGE_SIZE) return null;
  return (
    <div className="flex items-center justify-between mt-3 text-xs text-muted-foreground">
      <span>
        {start}–{end} of {total}
      </span>
      <div className="flex items-center gap-1">
        <Button ghost size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          ‹
        </Button>
        <span className="px-2 tabular-nums">
          {page} / {totalPages}
        </span>
        <Button ghost size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          ›
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Table sorting
// ---------------------------------------------------------------------------

function useTableSort<T>(items: T[], defaultCol: string, defaultDir: "asc" | "desc" = "desc") {
  const [sortKey, setSortKey] = useState(defaultCol);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(defaultDir);

  const toggle = useCallback(
    (col: string) => {
      setSortKey((prev) => {
        if (prev === col) {
          setSortDir((d) => (d === "asc" ? "desc" : "asc"));
          return col;
        }
        setSortDir("desc");
        return col;
      });
    },
    [],
  );

  const sorted = useMemo(() => {
    return [...items].sort((a: any, b: any) => {
      const va = a[sortKey] ?? "";
      const vb = b[sortKey] ?? "";
      if (typeof va === "number" && typeof vb === "number") {
        return sortDir === "asc" ? va - vb : vb - va;
      }
      return sortDir === "asc"
        ? String(va).localeCompare(String(vb))
        : String(vb).localeCompare(String(va));
    });
  }, [items, sortKey, sortDir]);

  return { sorted, sortKey, sortDir, toggle };
}

function SortHeader({
  label,
  col,
  sortKey,
  sortDir,
  toggle,
  className,
}: {
  label: string;
  col: string;
  sortKey: string;
  sortDir: "asc" | "desc";
  toggle: (c: string) => void;
  className?: string;
}) {
  return (
    <th
      className={cn("cursor-pointer select-none hover:text-foreground transition-colors", className)}
      onClick={() => toggle(col)}
    >
      {label}
      {sortKey === col && (
        <span className="ml-0.5 inline-block w-3 text-center">
          {sortDir === "asc" ? "↑" : "↓"}
        </span>
      )}
    </th>
  );
}

// ---------------------------------------------------------------------------
// DateRangePicker — inline "Custom" toggle that shows datetime-local inputs
// ---------------------------------------------------------------------------

function DateRangePicker({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const [open, setOpen] = useState(false);

  // Default: last 7 days
  const now = useMemo(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    return d;
  }, []);

  const defaultFrom = useMemo(() => {
    const d = new Date(now);
    d.setDate(d.getDate() - 7);
    return d.toISOString().slice(0, 16);
  }, [now]);

  const defaultTo = useMemo(() => now.toISOString().slice(0, 16), [now]);

  return (
    <div className="relative inline-flex items-center gap-1">
      <Button
        size="sm"
        ghost={!open}
        outlined={open}
        onClick={() => setOpen((v) => !v)}
        prefix={<Calendar className="h-3.5 w-3.5" />}
      >
        Custom
      </Button>
      {open && (
        <div className="absolute top-full right-0 mt-1 z-50 bg-card border border-border rounded-lg shadow-xl p-3 flex flex-col gap-2 min-w-[280px]">
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground w-8">From</label>
            <input
              type="datetime-local"
              className="flex-1 bg-transparent border border-border rounded px-2 py-1 text-xs text-foreground"
              value={from || defaultFrom}
              onChange={(e) => onChange(e.target.value, to)}
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground w-8">To</label>
            <input
              type="datetime-local"
              className="flex-1 bg-transparent border border-border rounded px-2 py-1 text-xs text-foreground"
              value={to || defaultTo}
              onChange={(e) => onChange(from, e.target.value)}
            />
          </div>
          <div className="flex justify-between items-center mt-1">
            <span className="text-[10px] text-muted-foreground">UTC+8</span>
            <Button size="sm" onClick={() => setOpen(false)}>
              Apply
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Token bar chart
// ---------------------------------------------------------------------------

function TokenBarChart({ daily }: { daily: AnalyticsDailyEntry[] }) {
  const { t } = useI18n();
  const max = Math.max(...daily.map((d) => d.input_tokens + d.output_tokens), 1);

  return (
    <CollapsibleCard
      icon={<BarChart3 className="h-5 w-5 text-muted-foreground" />}
      title={t.analytics.dailyTokenUsage}
    >
      <div className="flex items-end gap-1 h-32">
        {daily.map((d) => {
          return (
            <div
              key={d.day}
              className="flex-1 min-w-[4px] relative group"
              title={`${formatDate(d.day)}\n${t.analytics.input}: ${formatTokens(d.input_tokens)}\n${t.analytics.output}: ${formatTokens(d.output_tokens)}\n${t.analytics.total}: ${formatTokens(d.input_tokens + d.output_tokens)}`}
            >
              <div className="w-full flex flex-col justify-end h-full gap-px">
                <div
                  className="w-full bg-[var(--color-success)]/60 rounded-t-sm"
                  style={{ height: `${(d.output_tokens / max) * 100}%` }}
                />
                <div
                  className="w-full bg-[var(--midground)]/40"
                  style={{ height: `${(d.input_tokens / max) * 100}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex justify-between mt-2 text-[10px] text-muted-foreground">
        <span>{formatDate(daily[0]?.day ?? "")}</span>
        <span>{formatDate(daily[daily.length - 1]?.day ?? "")}</span>
      </div>
    </CollapsibleCard>
  );
}

// ---------------------------------------------------------------------------
// Daily table
// ---------------------------------------------------------------------------

function DailyTable({ daily }: { daily: AnalyticsDailyEntry[] }) {
  const { t } = useI18n();
  const { sorted, sortKey, sortDir, toggle } = useTableSort(daily, "day", "desc");
  const { page, setPage, reset, paginate } = usePagination();

  useEffect(() => { reset(); }, [daily, reset]);

  if (daily.length === 0) return null;

  const { pageItems, start, end, totalPages } = paginate(sorted);

  return (
    <CollapsibleCard
      icon={<TrendingUp className="h-5 w-5 text-muted-foreground" />}
      title={t.analytics.dailyBreakdown}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground text-xs">
              <SortHeader label={t.analytics.date} col="day" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-left py-2 pr-4 font-medium" />
              <SortHeader label={t.sessions.title} col="sessions" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-right py-2 px-4 font-medium" />
              <SortHeader label={t.analytics.input} col="input_tokens" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-right py-2 px-4 font-medium" />
              <SortHeader label={t.analytics.output} col="output_tokens" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-right py-2 pl-4 font-medium" />
            </tr>
          </thead>
          <tbody>
            {pageItems.map((d) => (
              <tr key={d.day} className="border-b border-border/50 hover:bg-secondary/20 transition-colors">
                <td className="py-2 pr-4 font-medium">{formatDate(d.day)}</td>
                <td className="text-right py-2 px-4 text-muted-foreground">{d.sessions}</td>
                <td className="text-right py-2 px-4"><span className="text-[var(--midground)]">{formatTokens(d.input_tokens)}</span></td>
                <td className="text-right py-2 pl-4"><span className="text-[var(--color-success)]">{formatTokens(d.output_tokens)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationBar total={sorted.length} start={start} end={end} totalPages={totalPages} page={page} onPage={setPage} />
    </CollapsibleCard>
  );
}

// ---------------------------------------------------------------------------
// Model table
// ---------------------------------------------------------------------------

function ModelTable({ models }: { models: AnalyticsModelEntry[] }) {
  const { t } = useI18n();
  const { sorted, sortKey, sortDir, toggle } = useTableSort(models, "input_tokens", "desc");
  const { page, setPage, reset, paginate } = usePagination();

  useEffect(() => { reset(); }, [models, reset]);

  if (models.length === 0) return null;

  const { pageItems, start, end, totalPages } = paginate(sorted);

  return (
    <CollapsibleCard
      icon={<Cpu className="h-5 w-5 text-muted-foreground" />}
      title={t.analytics.perModelBreakdown}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground text-xs">
              <SortHeader label={t.analytics.model} col="model" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-left py-2 pr-4 font-medium" />
              <SortHeader label={t.sessions.title} col="sessions" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-right py-2 px-4 font-medium" />
              <SortHeader label={t.analytics.tokens} col="input_tokens" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-right py-2 pl-4 font-medium" />
            </tr>
          </thead>
          <tbody>
            {pageItems.map((m) => (
              <tr key={m.model} className="border-b border-border/50 hover:bg-secondary/20 transition-colors">
                <td className="py-2 pr-4"><span className="font-mono-ui text-xs">{m.model}</span></td>
                <td className="text-right py-2 px-4 text-muted-foreground">{m.sessions}</td>
                <td className="text-right py-2 pl-4">{formatTokens(m.input_tokens)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationBar total={sorted.length} start={start} end={end} totalPages={totalPages} page={page} onPage={setPage} />
    </CollapsibleCard>
  );
}

// ---------------------------------------------------------------------------
// Top Skills table (from usage analytics)
// ---------------------------------------------------------------------------

function SkillTable({ skills }: { skills: AnalyticsSkillEntry[] }) {
  const { t } = useI18n();
  const { sorted, sortKey, sortDir, toggle } = useTableSort(skills, "total_count", "desc");
  const { page, setPage, reset, paginate } = usePagination();

  useEffect(() => { reset(); }, [skills, reset]);

  if (skills.length === 0) return null;

  const { pageItems, start, end, totalPages } = paginate(sorted);

  return (
    <CollapsibleCard
      icon={<Zap className="h-5 w-5 text-muted-foreground" />}
      title={t.analytics.topSkills}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground text-xs">
              <SortHeader label={t.analytics.skill} col="skill" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-left py-2 pr-4 font-medium" />
              <SortHeader label={t.analytics.loads} col="view_count" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-right py-2 px-4 font-medium" />
              <SortHeader label={t.analytics.edits} col="manage_count" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-right py-2 px-4 font-medium" />
              <SortHeader label={t.analytics.total} col="total_count" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-right py-2 px-4 font-medium" />
              <SortHeader label={t.analytics.lastUsed} col="last_used_at" sortKey={sortKey} sortDir={sortDir} toggle={toggle} className="text-right py-2 pl-4 font-medium" />
            </tr>
          </thead>
          <tbody>
            {pageItems.map((skill) => (
              <tr key={skill.skill} className="border-b border-border/50 hover:bg-secondary/20 transition-colors">
                <td className="py-2 pr-4"><span className="font-mono-ui text-xs">{skill.skill}</span></td>
                <td className="text-right py-2 px-4 text-muted-foreground">{skill.view_count}</td>
                <td className="text-right py-2 px-4 text-muted-foreground">{skill.manage_count}</td>
                <td className="text-right py-2 px-4">{skill.total_count}</td>
                <td className="text-right py-2 pl-4 text-muted-foreground">{skill.last_used_at ? timeAgo(skill.last_used_at) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationBar total={sorted.length} start={start} end={end} totalPages={totalPages} page={page} onPage={setPage} />
    </CollapsibleCard>
  );
}

// ---------------------------------------------------------------------------
// Skill Activity Panel — usage stats + enable/disable + clickable filters
// ---------------------------------------------------------------------------

function SkillActivityPanel({ days, fromDate, toDate }: { days: number; fromDate: string; toDate: string }) {
  const { t } = useI18n();
  const [data, setData] = useState<SkillActivityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<string | null>(null);
  const [cleanupPreview, setCleanupPreview] = useState<{ count: number; names: string[] } | null>(null);
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [filter, setFilter] = useState<SkillFilter>("all");
  const { page, setPage, reset, paginate } = usePagination(DEFAULT_PAGE_SIZE);

  const load = useCallback(() => {
    setLoading(true);
    const params: Record<string, string> = { days: String(days) };
    if (fromDate) params.from_date = fromDate;
    if (toDate) params.to_date = toDate;
    api.getSkillActivity(params)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [days, fromDate, toDate]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { reset(); }, [days, reset]);

  const handleToggle = async (name: string, enabled: boolean) => {
    setToggling(name);
    try {
      await api.toggleSkill(name, enabled);
      setData((prev) => prev ? {
        ...prev,
        skills: prev.skills.map((s) => s.name === name ? { ...s, enabled } : s),
        summary: {
          ...prev.summary,
          enabled_count: prev.summary.enabled_count + (enabled ? 1 : -1),
          disabled_count: prev.summary.disabled_count + (enabled ? -1 : 1),
        },
      } : null);
    } catch { /* ignore */ }
    setToggling(null);
  };

  const handleCleanupPreview = async () => {
    setCleanupLoading(true);
    try {
      const res = await api.autoCleanupSkills(days, true);
      setCleanupPreview({ count: res.count, names: res.would_disable ?? [] });
    } catch { /* ignore */ }
    setCleanupLoading(false);
  };

  const handleCleanupConfirm = async () => {
    setCleanupLoading(true);
    try {
      await api.autoCleanupSkills(days, false);
      setCleanupPreview(null);
      load();
    } catch { /* ignore */ }
    setCleanupLoading(false);
  };

  const statusBadge = (status: string) => {
    const colors: Record<string, string> = {
      active: "bg-[var(--color-success)]/15 text-[var(--color-success)]",
      idle: "bg-[var(--color-warning)]/15 text-[var(--color-warning)]",
      never_used: "bg-muted text-muted-foreground",
    };
    const labels: Record<string, string> = {
      active: t.analytics.skillActive,
      idle: t.analytics.skillIdle,
      never_used: t.analytics.skillNeverUsed,
    };
    return <Badge tone="secondary" className={`text-[10px] px-1.5 ${colors[status] ?? ""}`}>{labels[status] ?? status}</Badge>;
  };

  if (loading && !data) return <Spinner className="mx-auto my-8 text-primary" />;
  if (!data) return null;

  const { summary, skills } = data;

  // Filter skills by selected filter
  const filteredSkills = useMemo(() => {
    if (filter === "all") return skills;
    if (filter === "enabled") return skills.filter((s) => s.enabled);
    if (filter === "disabled") return skills.filter((s) => !s.enabled);
    return skills.filter((s) => s.status === filter);
  }, [skills, filter]);

  const { pageItems, start, end, totalPages } = paginate(filteredSkills);

  // Filter pill definitions
  const pills: { key: SkillFilter; label: string; count: number; color: string }[] = [
    { key: "active", label: t.analytics.skillActive, count: summary.active_count, color: "bg-[var(--color-success)]/15 text-[var(--color-success)] border-[var(--color-success)]/30" },
    { key: "idle", label: t.analytics.skillIdle, count: summary.idle_count, color: "bg-[var(--color-warning)]/15 text-[var(--color-warning)] border-[var(--color-warning)]/30" },
    { key: "never_used", label: t.analytics.skillNeverUsed, count: summary.never_used_count, color: "bg-muted text-muted-foreground border-border" },
    { key: "enabled", label: t.analytics.skillEnabled, count: summary.enabled_count, color: "bg-[var(--color-success)]/10 text-[var(--color-success)] border-[var(--color-success)]/20" },
    { key: "disabled", label: "Disabled", count: summary.disabled_count, color: "bg-[var(--color-destructive)]/10 text-[var(--color-destructive)] border-[var(--color-destructive)]/20" },
  ];

  return (
    <CollapsibleCard
      icon={<Brain className="h-5 w-5 text-muted-foreground" />}
      title={t.analytics.skillActivity}
      defaultOpen={true}
      headerExtra={
        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          {summary.never_used_count > 0 && (
            <>
              {cleanupPreview ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">
                    {t.analytics.skillCleanupPreview}: {cleanupPreview.count}
                  </span>
                  <Button size="sm" onClick={handleCleanupConfirm} disabled={cleanupLoading} prefix={cleanupLoading ? <Spinner /> : undefined}>
                    {t.analytics.skillCleanupConfirm}
                  </Button>
                  <Button size="sm" ghost onClick={() => setCleanupPreview(null)}>✕</Button>
                </div>
              ) : (
                <Button size="sm" outlined onClick={handleCleanupPreview} disabled={cleanupLoading} prefix={cleanupLoading ? <Spinner /> : undefined}>
                  {t.analytics.skillCleanup}
                </Button>
              )}
            </>
          )}
          <Button size="sm" outlined onClick={load} prefix={loading ? <Spinner /> : <RefreshCw />}>
            {t.common.refresh}
          </Button>
        </div>
      }
    >
      {/* Filter pills — clickable */}
      <div className="flex flex-wrap gap-2 mb-4">
        <button
          onClick={() => setFilter("all")}
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border transition-all cursor-pointer",
            filter === "all"
              ? "border-primary bg-primary/10 text-primary"
              : "border-border bg-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/30",
          )}
        >
          <Filter className="h-3 w-3" />
          All {summary.total_skills}
        </button>
        {pills.map((pill) => (
          <button
            key={pill.key}
            onClick={() => setFilter(filter === pill.key ? "all" : pill.key)}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border transition-all cursor-pointer",
              filter === pill.key
                ? `${pill.color} ring-1 ring-current/20`
                : "border-border bg-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {pill.count} {pill.label}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground text-xs">
              <th className="text-left py-2 pr-2 font-medium">State</th>
              <th className="text-left py-2 pr-2 font-medium">{t.analytics.skill}</th>
              <th className="text-left py-2 pr-2 font-medium">{t.analytics.skillStatus}</th>
              <th className="text-right py-2 px-2 font-medium">{t.analytics.loads}</th>
              <th className="text-right py-2 px-2 font-medium">{t.analytics.edits}</th>
              <th className="text-right py-2 px-2 font-medium">{t.analytics.total}</th>
              <th className="text-right py-2 pl-2 font-medium">{t.analytics.lastUsed}</th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((s) => (
              <tr key={s.name} className="border-b border-border/50 hover:bg-secondary/20 transition-colors">
                <td className="py-2 pr-2">
                  <button
                    onClick={() => handleToggle(s.name, !s.enabled)}
                    disabled={toggling === s.name}
                    className={cn(
                      "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-all duration-200",
                      s.enabled
                        ? "bg-[var(--color-success)]"
                        : "bg-[var(--color-muted-foreground)]/25",
                      toggling === s.name && "opacity-50",
                    )}
                    title={s.enabled ? "Click to disable" : "Click to enable"}
                  >
                    <span
                      className={cn(
                        "inline-block h-3.5 w-3.5 rounded-full shadow-sm transition-transform duration-200",
                        s.enabled
                          ? "translate-x-[18px] bg-white"
                          : "translate-x-[2px] bg-[var(--color-muted-foreground)]",
                      )}
                    />
                  </button>
                </td>
                <td className="py-2 pr-2"><span className="font-mono-ui text-xs">{s.name}</span></td>
                <td className="py-2 pr-2">{statusBadge(s.status)}</td>
                <td className="text-right py-2 px-2 text-muted-foreground">{s.view_count}</td>
                <td className="text-right py-2 px-2 text-muted-foreground">{s.manage_count}</td>
                <td className="text-right py-2 px-2">{s.total_count}</td>
                <td className="text-right py-2 pl-2 text-muted-foreground">{s.last_used_at ? timeAgo(s.last_used_at) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationBar total={filteredSkills.length} start={start} end={end} totalPages={totalPages} page={page} onPage={setPage} />
    </CollapsibleCard>
  );
}

// ---------------------------------------------------------------------------
// Main Analytics Page
// ---------------------------------------------------------------------------

const PRESETS: { label: string; days: number }[] = [
  { label: "7d", days: 7 },
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
];

export default function AnalyticsPage() {
  const { t } = useI18n();
  const [days, setDays] = useState(30);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [custom, setCustom] = useState(false);
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const { setAfterTitle, setEnd } = usePageHeader();

  const load = useCallback(() => {
    setLoading(true);
    const params: Record<string, string> = {};
    if (custom && fromDate && toDate) {
      params.from_date = fromDate;
      params.to_date = toDate;
    } else {
      params.days = String(days);
    }
    api.getAnalytics(params)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [days, custom, fromDate, toDate]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    setAfterTitle(
      <div className="flex items-center gap-1">
        {PRESETS.map((p) => (
          <Button
            key={p.label}
            size="sm"
            ghost={!(!custom && days === p.days)}
            outlined={!custom && days === p.days}
            onClick={() => { setCustom(false); setDays(p.days); }}
          >
            {p.label}
          </Button>
        ))}
        <DateRangePicker
          from={fromDate}
          to={toDate}
          onChange={(f, t) => { setCustom(true); setFromDate(f); setToDate(t); }}
        />
        <Button size="sm" outlined onClick={load} prefix={loading ? <Spinner /> : <RefreshCw />}>
          {t.common.refresh}
        </Button>
      </div>,
    );
    return () => {
      setAfterTitle(null);
      setEnd(null);
    };
  }, [days, custom, fromDate, toDate, loading, load, setAfterTitle, setEnd, t.common.refresh]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner className="text-primary" />
      </div>
    );
  }

  if (!data) return null;

  const effectiveDays = custom && fromDate && toDate
    ? Math.max(1, Math.round((new Date(toDate).getTime() - new Date(fromDate).getTime()) / 86400000))
    : days;

  return (
    <div className="flex flex-col gap-4">
      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: t.analytics.totalTokens, value: formatTokens(data.totals.total_input + data.totals.total_output), highlight: true },
          { label: t.analytics.input, value: formatTokens(data.totals.total_input) },
          { label: t.analytics.output, value: formatTokens(data.totals.total_output) },
          { label: t.analytics.totalSessions, value: `${data.totals.total_sessions} (~${Math.round(data.totals.total_sessions / effectiveDays)}/day avg)` },
        ].map((card) => (
          <Card key={card.label} className="p-3">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{card.label}</div>
            <div className={cn("text-lg font-bold tabular-nums mt-1", card.highlight && "text-[var(--midground)]")}>
              {card.value}
            </div>
          </Card>
        ))}
        <Card className="p-3">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{t.analytics.apiCalls || "API Calls"}</div>
          <div className="text-lg font-bold tabular-nums mt-1">{data.totals.total_api_calls}</div>
        </Card>
      </div>

      {/* Chart + tables from usage */}
      <TokenBarChart daily={data.daily} />
      <DailyTable daily={data.daily} />
      <ModelTable models={data.by_model} />
      <SkillTable skills={data.skills?.top_skills ?? []} />

      {/* Skill Activity panel */}
      <SkillActivityPanel days={effectiveDays} fromDate={fromDate} toDate={toDate} />
    </div>
  );
}

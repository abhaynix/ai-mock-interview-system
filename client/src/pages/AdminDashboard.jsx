import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import {
  Activity,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import api from "../api";
import { selectUser } from "../redux/userSlice";
import {
  ACTIVITY_META,
  formatAuditAction,
  formatRelativeTime,
  formatTimestamp,
  getActivityMeta,
  summarizeAuditEntry,
} from "../utils/adminFormat";
import { PageHeader } from "@/components/shared/PageHeader";
import { LoadingState } from "@/components/shared/StateBlocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import InterviewTrendChart from "../components/admin/InterviewTrendChart";
import UserDetailDrawer from "../components/admin/UserDetailDrawer";

const OVERVIEW_POLL_MS = 15_000;
const STATUS_FILTERS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "deactivated", label: "Deactivated" },
  { id: "online", label: "Online" },
];
const PRESENCE_BUCKETS = [
  "in_interview",
  "setting_up",
  "editing_profile",
  "viewing_report",
  "browsing",
  "idle",
];

function AdminDashboard() {
  const currentUser = useSelector(selectUser);

  const [activeTab, setActiveTab] = useState("overview");
  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const [usersData, setUsersData] = useState({
    users: [],
    pagination: { page: 1, limit: 15, total: 0, totalPages: 1 },
  });
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [usersPage, setUsersPage] = useState(1);

  const [auditData, setAuditData] = useState({
    logs: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
  });
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");
  const [auditPage, setAuditPage] = useState(1);

  const [selectedUser, setSelectedUser] = useState(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setUsersPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchOverview = useCallback(async () => {
    try {
      const { data } = await api.get("/api/admin/overview");
      setOverview(data);
      setOverviewError("");
    } catch (error) {
      setOverviewError(
        error.response?.data?.message || "Failed to load admin overview.",
      );
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const fetchUsers = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        page: String(usersPage),
        limit: "15",
        status: statusFilter,
      });
      if (debouncedSearch) {
        params.set("search", debouncedSearch);
      }
      const { data } = await api.get(`/api/admin/users?${params.toString()}`);
      setUsersData(data);
      setUsersError("");
    } catch (error) {
      setUsersError(
        error.response?.data?.message || "Failed to load users list.",
      );
    } finally {
      setUsersLoading(false);
    }
  }, [usersPage, statusFilter, debouncedSearch]);

  const fetchAuditLogs = useCallback(async () => {
    try {
      const { data } = await api.get(
        `/api/admin/audit-logs?page=${auditPage}&limit=20`,
      );
      setAuditData(data);
      setAuditError("");
    } catch (error) {
      setAuditError(
        error.response?.data?.message || "Failed to load audit logs.",
      );
    } finally {
      setAuditLoading(false);
    }
  }, [auditPage]);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/api/admin/overview")
      .then(({ data }) => {
        if (cancelled) return;
        setOverview(data);
        setOverviewError("");
      })
      .catch((error) => {
        if (cancelled) return;
        setOverviewError(
          error.response?.data?.message || "Failed to load admin overview.",
        );
      })
      .finally(() => {
        if (!cancelled) setOverviewLoading(false);
      });

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchOverview();
      }
    }, OVERVIEW_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [fetchOverview]);

  useEffect(() => {
    if (activeTab !== "users") return undefined;
    let cancelled = false;
    const params = new URLSearchParams({
      page: String(usersPage),
      limit: "15",
      status: statusFilter,
    });
    if (debouncedSearch) {
      params.set("search", debouncedSearch);
    }
    api
      .get(`/api/admin/users?${params.toString()}`)
      .then(({ data }) => {
        if (cancelled) return;
        setUsersData(data);
        setUsersError("");
      })
      .catch((error) => {
        if (cancelled) return;
        setUsersError(
          error.response?.data?.message || "Failed to load users list.",
        );
      })
      .finally(() => {
        if (!cancelled) setUsersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, usersPage, statusFilter, debouncedSearch]);

  useEffect(() => {
    if (activeTab !== "audit") return undefined;
    let cancelled = false;
    api
      .get(`/api/admin/audit-logs?page=${auditPage}&limit=20`)
      .then(({ data }) => {
        if (cancelled) return;
        setAuditData(data);
        setAuditError("");
      })
      .catch((error) => {
        if (cancelled) return;
        setAuditError(
          error.response?.data?.message || "Failed to load audit logs.",
        );
      })
      .finally(() => {
        if (!cancelled) setAuditLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, auditPage]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      const jobs = [fetchOverview()];
      if (activeTab === "users") {
        setUsersLoading(true);
        jobs.push(fetchUsers());
      }
      if (activeTab === "audit") {
        setAuditLoading(true);
        jobs.push(fetchAuditLogs());
      }
      await Promise.all(jobs);
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenLiveUser = async (email) => {
    try {
      const params = new URLSearchParams({
        search: email,
        limit: "5",
        status: "all",
      });
      const { data } = await api.get(`/api/admin/users?${params.toString()}`);
      const match =
        data.users?.find(
          (u) => u.email.toLowerCase() === email.toLowerCase(),
        ) || data.users?.[0];
      if (match) {
        setSelectedUser(match);
      }
    } catch {
      // Fallback: jump to Users tab filtered to that email
      setSearchInput(email);
      setStatusFilter("all");
      setActiveTab("users");
    }
  };

  const handleUserUpdated = (updatedUser) => {
    setSelectedUser(updatedUser);
    setUsersData((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === updatedUser.id ? updatedUser : u)),
    }));
    fetchOverview();
    if (activeTab === "audit") {
      fetchAuditLogs();
    }
  };

  const funnel = overview?.funnel || {
    totalUsers: 0,
    activeNow: 0,
    usersStartedInterview: 0,
    usersCompletedInterview: 0,
    completionRate: 0,
  };
  const interviews = overview?.interviews || {
    today: { started: 0, completed: 0 },
    last24h: { started: 0, completed: 0 },
    last7d: { started: 0, completed: 0, daily: [] },
    last30d: { started: 0, completed: 0, daily: [] },
  };
  const livePresence = overview?.livePresence || {
    activeNow: 0,
    counts: {},
    users: [],
  };

  const startedPct =
    funnel.totalUsers > 0
      ? Math.round((funnel.usersStartedInterview / funnel.totalUsers) * 100)
      : 0;
  const completedOfTotalPct =
    funnel.totalUsers > 0
      ? Math.round((funnel.usersCompletedInterview / funnel.totalUsers) * 100)
      : 0;

  return (
    <div className="admin-dashboard mx-auto w-full max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader
        kicker="Administrator Operations"
        title="Admin Panel"
        description="Live candidate activity, interview analytics across UTC windows, account & resume profile management, and audited credit controls."
        actions={
          <div className="flex items-center gap-3">
            {overview?.generatedAt && (
              <span className="font-mono text-xs text-muted-foreground">
                Synced {formatRelativeTime(overview.generatedAt)}
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleManualRefresh}
              disabled={refreshing}
            >
              <RefreshCw
                className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        }
      />

      {overviewError && (
        <Alert variant="destructive" role="alert">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertDescription>{overviewError}</AlertDescription>
        </Alert>
      )}

      {/* KPI Strip */}
      <section aria-label="Key Metrics">
        <div className="grid grid-cols-2 border border-border bg-card sm:grid-cols-3 lg:grid-cols-6">
          <div className="border-b border-r border-border p-4 lg:border-b-0">
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-emerald-500" />
              <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Active Now
              </p>
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold leading-none tabular-nums text-foreground">
              {livePresence.activeNow}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
              {livePresence.counts?.in_interview || 0} in interview
            </p>
          </div>

          <div className="border-b border-border p-4 sm:border-r lg:border-b-0">
            <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Total Users
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold leading-none tabular-nums text-foreground">
              {funnel.totalUsers}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
              {funnel.usersStartedInterview} started · {funnel.completionRate}%
            </p>
          </div>

          <div className="border-b border-r border-border p-4 lg:border-b-0">
            <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Today (UTC)
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold leading-none tabular-nums text-foreground">
              {interviews.today.started}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
              {interviews.today.completed} completed
            </p>
          </div>

          <div className="border-b border-border p-4 sm:border-r lg:border-b-0">
            <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Last 24h
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold leading-none tabular-nums text-foreground">
              {interviews.last24h.started}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
              {interviews.last24h.completed} completed
            </p>
          </div>

          <div className="border-r border-border p-4">
            <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Last 7 Days
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold leading-none tabular-nums text-foreground">
              {interviews.last7d.started}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
              {interviews.last7d.completed} completed
            </p>
          </div>

          <div className="p-4">
            <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Last 30 Days
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold leading-none tabular-nums text-foreground">
              {interviews.last30d.started}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
              {interviews.last30d.completed} completed
            </p>
          </div>
        </div>
      </section>

      {/* Primary Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Admin sections"
        className="flex items-center gap-6 border-b border-border"
      >
        {[
          { id: "overview", label: "Overview", icon: Activity },
          { id: "users", label: "Users", icon: Users },
          { id: "audit", label: "Audit Log", icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 border-b-2 pb-3 pt-1 text-xs font-semibold tracking-widest uppercase transition-colors ${
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === "overview" && (
        <>
          {overviewLoading && !overview ? (
            <LoadingState label="Loading live operations data…" />
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-8">
                <InterviewTrendChart
                  series7d={interviews.last7d.daily || []}
                  series30d={interviews.last30d.daily || []}
                />

                {/* Conversion Funnel */}
                <section
                  aria-label="Candidate Interview Funnel"
                  className="border border-border bg-card p-5 sm:p-6"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
                    <div>
                      <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                        Adoption &amp; Completion
                      </p>
                      <h2 className="mt-1 font-montserrat text-base font-semibold text-foreground">
                        Interview Funnel
                      </h2>
                    </div>
                    <p className="font-mono text-xs tabular-nums text-foreground">
                      Completion rate: <strong>{funnel.completionRate}%</strong>
                    </p>
                  </div>

                  <div className="mt-5 space-y-4">
                    {[
                      {
                        label: "Registered Accounts",
                        count: funnel.totalUsers,
                        pct: 100,
                        barClass: "bg-foreground/30 dark:bg-foreground/40",
                      },
                      {
                        label: "Started ≥ 1 Interview",
                        count: funnel.usersStartedInterview,
                        pct: startedPct,
                        barClass: "bg-sky-600 dark:bg-sky-400",
                      },
                      {
                        label: "Completed ≥ 1 Interview",
                        count: funnel.usersCompletedInterview,
                        pct: completedOfTotalPct,
                        barClass: "bg-primary",
                      },
                    ].map((row) => (
                      <div key={row.label} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-foreground">
                            {row.label}
                          </span>
                          <span className="font-mono tabular-nums text-muted-foreground">
                            {row.count} ({row.pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full bg-muted">
                          <div
                            className={`h-full transition-all ${row.barClass}`}
                            style={{ width: `${Math.min(100, row.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* Live Users Sidebar */}
              <section
                aria-label="Live User Activity"
                className="flex flex-col border border-border bg-card p-5 sm:p-6 lg:col-span-4"
              >
                <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                  <div className="min-w-0">
                    <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                      Live Presence · 15s
                    </p>
                    <h2 className="mt-1 font-montserrat text-base font-semibold text-foreground">
                      Live Users
                    </h2>
                  </div>
                  <span className="shrink-0 whitespace-nowrap pt-0.5 font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {livePresence.activeNow} online
                  </span>
                </div>

                {/* Activity State Breakdown */}
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-b border-border pb-4 text-xs">
                  {PRESENCE_BUCKETS.map((stateKey) => {
                    const meta = ACTIVITY_META[stateKey];
                    const count = livePresence.counts?.[stateKey] || 0;
                    return (
                      <div
                        key={stateKey}
                        className="flex items-center justify-between py-0.5"
                      >
                        <dt className="flex items-center gap-1.5 text-muted-foreground">
                          <span
                            className={`size-1.5 rounded-full ${meta.dot}`}
                          />
                          {meta.label}
                        </dt>
                        <dd className="font-mono font-semibold tabular-nums text-foreground">
                          {count}
                        </dd>
                      </div>
                    );
                  })}
                </dl>

                {/* Live Users List */}
                <div className="mt-4 flex-1 divide-y divide-border">
                  {livePresence.users.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No active user heartbeats recorded in the last 2 minutes.
                    </p>
                  ) : (
                    livePresence.users.map((entry) => {
                      const meta = getActivityMeta(entry.state);
                      return (
                        <div
                          key={entry.userId}
                          className="flex items-start justify-between gap-3 py-3 first:pt-0"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {entry.name}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {entry.email}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[0.6875rem]">
                              <span
                                className={`inline-flex items-center gap-1 font-medium ${meta.tone}`}
                              >
                                <span
                                  className={`size-1.5 rounded-full ${meta.dot}`}
                                />
                                {meta.label}
                              </span>
                              {entry.path && (
                                <>
                                  <span className="text-muted-foreground">·</span>
                                  <span className="font-mono text-muted-foreground">
                                    {entry.path}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleOpenLiveUser(entry.email)}
                            className="shrink-0 border border-border px-2 py-1 font-mono text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
                          >
                            Inspect
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            </div>
          )}
        </>
      )}

      {/* TAB 2: USERS */}
      {activeTab === "users" && (
        <section aria-label="User Directory" className="space-y-4">
          <div className="flex flex-col gap-3 border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Search users by name, email, or referral code"
                placeholder="Search name, email, or referral code…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="pl-9"
              />
            </div>

            <div
              role="group"
              aria-label="Filter users by status"
              className="flex flex-wrap border border-border bg-background"
            >
              {STATUS_FILTERS.map((filter, idx) => (
                <button
                  key={filter.id}
                  type="button"
                  aria-pressed={statusFilter === filter.id}
                  onClick={() => {
                    setStatusFilter(filter.id);
                    setUsersPage(1);
                  }}
                  className={`px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                    idx > 0 ? "border-l border-border" : ""
                  } ${
                    statusFilter === filter.id
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          </div>

          {usersError && (
            <Alert variant="destructive" role="alert">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertDescription>{usersError}</AlertDescription>
            </Alert>
          )}

          <div className="border border-border bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Status &amp; Activity</th>
                    <th className="px-4 py-3 text-right">Credits</th>
                    <th className="px-4 py-3">Profile</th>
                    <th className="px-4 py-3">Referrals</th>
                    <th className="px-4 py-3 text-right">Interviews</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {usersLoading && usersData.users.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-10 text-center text-xs text-muted-foreground"
                      >
                        Loading users…
                      </td>
                    </tr>
                  ) : usersData.users.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-10 text-center text-xs text-muted-foreground"
                      >
                        No users match the current search or filter.
                      </td>
                    </tr>
                  ) : (
                    usersData.users.map((user) => {
                      const activityMeta = getActivityMeta(
                        user.currentActivity?.state || "offline",
                      );
                      const isOnline = Boolean(user.currentActivity);
                      return (
                        <tr
                          key={user.id}
                          className="transition-colors hover:bg-muted/30"
                        >
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-foreground">
                                {user.name}
                              </span>
                              {(user.role === "admin" ||
                                user.role === "superadmin") && (
                                <span className="font-mono text-[0.625rem] font-semibold tracking-[0.12em] text-primary uppercase">
                                  Admin
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {user.email}
                            </p>
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <div className="text-xs font-medium">
                              {user.isActive ? (
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  Active
                                </span>
                              ) : (
                                <span className="text-destructive">
                                  Deactivated
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-xs">
                              <span
                                className={`size-1.5 rounded-full ${activityMeta.dot}`}
                              />
                              <span className={activityMeta.tone}>
                                {isOnline
                                  ? activityMeta.label
                                  : `Seen ${formatRelativeTime(
                                      user.lastActiveAt || user.lastLoginAt,
                                    )}`}
                              </span>
                            </div>
                          </td>

                          <td className="px-4 py-3.5 text-right align-top font-mono text-sm font-semibold tabular-nums text-foreground">
                            {user.credits}
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <p className="font-mono text-xs tabular-nums text-foreground">
                              {user.profileCompleteness}% complete
                            </p>
                            <p className="mt-0.5 max-w-[180px] truncate text-xs text-muted-foreground">
                              {user.profile?.targetRole || "No target role"}
                            </p>
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <p className="font-mono text-xs tabular-nums text-foreground">
                              {user.referralCount} referred
                            </p>
                            <p className="mt-0.5 font-mono text-[0.6875rem] text-muted-foreground">
                              {user.referralCode || "—"}
                            </p>
                          </td>

                          <td className="px-4 py-3.5 text-right align-top font-mono text-sm tabular-nums text-foreground">
                            {user.interviewsCount}
                          </td>

                          <td className="px-4 py-3.5 text-right align-top">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedUser(user)}
                            >
                              Manage
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
              <span className="font-mono tabular-nums">
                Page {usersData.pagination.page} of{" "}
                {usersData.pagination.totalPages} · {usersData.pagination.total}{" "}
                users
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={usersPage <= 1 || usersLoading}
                  onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-3.5" aria-hidden="true" />
                  Prev
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    usersPage >= usersData.pagination.totalPages || usersLoading
                  }
                  onClick={() => setUsersPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: AUDIT LOG */}
      {activeTab === "audit" && (
        <section aria-label="Admin Audit Log" className="space-y-4">
          {auditError && (
            <Alert variant="destructive" role="alert">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertDescription>{auditError}</AlertDescription>
            </Alert>
          )}

          <div className="border border-border bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Admin</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Target User</th>
                    <th className="px-4 py-3">Change</th>
                    <th className="px-4 py-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {auditLoading && auditData.logs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-10 text-center text-xs text-muted-foreground"
                      >
                        Loading audit log…
                      </td>
                    </tr>
                  ) : auditData.logs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-10 text-center text-xs text-muted-foreground"
                      >
                        No administrative actions have been logged yet.
                      </td>
                    </tr>
                  ) : (
                    auditData.logs.map((entry) => (
                      <tr
                        key={entry.id}
                        className="transition-colors hover:bg-muted/30"
                      >
                        <td className="whitespace-nowrap px-4 py-3.5 align-top font-mono text-xs text-muted-foreground">
                          {formatTimestamp(entry.createdAt)}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="text-xs font-medium text-foreground">
                            {entry.admin?.name || "Admin"}
                          </p>
                          <p className="text-[0.6875rem] text-muted-foreground">
                            {entry.admin?.email || "—"}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 align-top font-mono text-xs font-semibold text-foreground">
                          {formatAuditAction(entry.action)}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="text-xs font-medium text-foreground">
                            {entry.targetUser?.name || "—"}
                          </p>
                          <p className="text-[0.6875rem] text-muted-foreground">
                            {entry.targetUser?.email || ""}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums text-foreground">
                          {summarizeAuditEntry(entry)}
                        </td>
                        <td className="max-w-[240px] px-4 py-3.5 align-top text-xs text-muted-foreground">
                          {entry.reason || "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
              <span className="font-mono tabular-nums">
                Page {auditData.pagination.page} of{" "}
                {auditData.pagination.totalPages} · {auditData.pagination.total}{" "}
                entries
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={auditPage <= 1 || auditLoading}
                  onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-3.5" aria-hidden="true" />
                  Prev
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    auditPage >= auditData.pagination.totalPages || auditLoading
                  }
                  onClick={() => setAuditPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Slide-Over User Management Drawer */}
      {selectedUser && (
        <UserDetailDrawer
          key={selectedUser.id}
          user={selectedUser}
          currentAdminId={currentUser?.id}
          onClose={() => setSelectedUser(null)}
          onUserUpdated={handleUserUpdated}
        />
      )}
    </div>
  );
}

export default AdminDashboard;

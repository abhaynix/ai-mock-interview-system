import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import api from "../api";
import { PageHeader } from "@/components/shared/PageHeader";
import { ErrorState, LoadingState } from "@/components/shared/StateBlocks";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";

export default function Profile() {
  const user = useSelector((state) => state.user.userData);
  const [stats, setStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(true);
  const [statsError, setStatsError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .get("/api/interview/dashboard")
      .then(({ data }) => {
        if (active) setStats(data);
      })
      .catch(() => {
        if (active) setStatsError("Could not load interview statistics.");
      })
      .finally(() => {
        if (active) setLoadingStats(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-10 space-y-6">
      <PageHeader kicker="Account" title="Profile" />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-5 pt-6">
          <Avatar className="size-16">
            <AvatarImage src={user?.picture || ""} alt={user?.name || "Profile picture"} />
            <AvatarFallback className="bg-foreground text-xl font-semibold text-background">
              {user?.name?.[0]?.toUpperCase() || "?"}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 space-y-1">
            <h2 className="font-montserrat text-xl font-semibold text-foreground truncate">
              {user?.name || "Candidate"}
            </h2>
            <p className="text-sm text-muted-foreground truncate">
              {user?.email || "Email unavailable"}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Account details</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Available credits
              </dt>
              <dd className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-foreground">
                {stats?.credits ?? user?.credits ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Account role
              </dt>
              <dd className="mt-1.5 text-sm font-medium capitalize text-foreground">
                {user?.role || "user"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Member since
              </dt>
              <dd className="mt-1.5 font-mono text-sm text-foreground">
                {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : "Unavailable"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Last sign in
              </dt>
              <dd className="mt-1.5 font-mono text-sm text-foreground">
                {user?.lastLoginAt
                  ? new Date(user.lastLoginAt).toLocaleDateString()
                  : "Unavailable"}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Interview statistics</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {loadingStats ? (
            <LoadingState label="Loading statistics…" className="border-0 py-6" />
          ) : statsError ? (
            <ErrorState message={statsError} />
          ) : stats ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Total started
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {stats.totalInterviews}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Completed
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {stats.completedInterviews}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Average score
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {stats.completedInterviews ? `${stats.averageScore}/10` : "No scores yet"}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Statistics unavailable.</p>
          )}

          <Separator />

          <div className="flex flex-wrap gap-6 text-xs font-semibold tracking-wider uppercase">
            <Link to="/history" className="text-link hover:underline">
              View interview history
            </Link>
            <Link to="/dashboard" className="text-link hover:underline">
              Go to dashboard
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

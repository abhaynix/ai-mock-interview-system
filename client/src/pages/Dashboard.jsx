import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { ArrowRight, Plus } from "lucide-react";
import api from "../api";
import { selectUser, setUserData } from "../redux/userSlice";
import { PageHeader } from "@/components/shared/PageHeader";
import { DashboardSkeleton, EmptyState, ErrorState } from "@/components/shared/StateBlocks";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Chip } from "@/components/ui/chip";

const formatMode = (mode) => {
  if (mode === "HR") return "Behavioral";
  if (mode === "SystemDesign") return "System Design";
  return mode || "Interview";
};

export default function Dashboard() {
  const user = useSelector(selectUser);
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const userId = user?.id || user?._id || null;

  useEffect(() => {
    let active = true;
    api
      .get("/api/interview/dashboard")
      .then(({ data: result }) => {
        if (!active) return;
        setData(result);
        const currentUser = userRef.current;
        if (currentUser && typeof result?.credits === "number" && result.credits !== currentUser.credits) {
          dispatch(setUserData({ ...currentUser, credits: result.credits }));
        }
      })
      .catch(() => {
        if (active) {
          setError("Could not load your interview summary. Refresh the page or try again.");
        }
      });
    return () => {
      active = false;
    };
  }, [dispatch, userId]);

  const handleResume = (interviewId) => {
    sessionStorage.setItem("activeInterviewId", interviewId);
    navigate("/interview");
  };

  return (
    <div className="wrap py-8 sm:py-10 space-y-8">
      <PageHeader
        kicker="Candidate dashboard"
        title={`Welcome, ${user?.name || "Candidate"}`}
        description="Track your available credits, completed sessions, and recent interview reports."
        actions={
          <Button
            render={
              <Link
                to="/interview"
                onClick={() => sessionStorage.removeItem("activeInterviewId")}
              />
            }
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Start interview
          </Button>
        }
      />

      {error ? (
        <ErrorState message={error} />
      ) : !data ? (
        <DashboardSkeleton label="Loading your dashboard…" />
      ) : (
        <div className="reveal space-y-8">
          <section aria-label="Key metrics" className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-[13px] font-medium tracking-normal text-muted-foreground">Available credits</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tracking-[-0.02em] tabular-nums text-foreground">
                  {data.credits ?? user?.credits ?? 0}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">50 credits per interview</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-[13px] font-medium tracking-normal text-muted-foreground">Completed interviews</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tracking-[-0.02em] tabular-nums text-foreground">
                  {data.completedInterviews}
                </p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  {data.totalInterviews} total started
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-[13px] font-medium tracking-normal text-muted-foreground">Average performance</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-semibold tracking-[-0.02em] tabular-nums text-foreground">
                  {data.completedInterviews ? `${data.averageScore}/10` : "No scores yet"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Across completed sessions</p>
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between border-b border-border">
              <CardTitle className="font-heading text-[17px] tracking-[-0.01em]">
                Recent interviews
              </CardTitle>
              <Link
                to="/history"
                className="text-[13px] font-medium text-link hover:underline"
              >
                View all history
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {data.recent.length ? (
                <ul className="divide-y divide-border">
                  {data.recent.map((item) => (
                    <li
                      key={item._id}
                      className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 transition-colors hover:bg-muted/30"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="min-w-0 break-words font-medium text-foreground">{item.role}</span>
                          <Chip>{formatMode(item.mode)}</Chip>
                        </div>
                        <p className="text-xs tabular-nums text-muted-foreground">
                          {new Date(item.createdAt).toLocaleDateString()} ·{" "}
                          <span className="capitalize">{item.status}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-4">
                        <Badge
                          variant={item.status === "complete" ? "outline" : "secondary"}
                          className="tabular-nums"
                        >
                          {item.status === "complete"
                            ? `${Number(item.finalScore).toFixed(1)}/10`
                            : "In progress"}
                        </Badge>
                        {item.status === "complete" ? (
                          <Button
                            variant="outline"
                            size="xs"
                            render={<Link to={`/report/${item._id}`} />}
                          >
                            View report
                            <ArrowRight className="size-3" aria-hidden="true" />
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="xs"
                            onClick={() => handleResume(item._id)}
                          >
                            Resume
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  title="No interviews yet"
                  description="Start a mock interview session to see your results and scores here."
                  className="border-0"
                  action={
                    <Button render={<Link to="/interview" />}>Start interview</Button>
                  }
                />
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

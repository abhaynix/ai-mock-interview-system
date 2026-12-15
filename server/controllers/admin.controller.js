import prisma from "../config/prisma.js";
import logger from "../config/logger.js";
import { isValidUuid } from "../config/token.js";
import { clearPresence, getPresenceSnapshot } from "../services/presence.service.js";
import {
  MAX_PROFILE_EDUCATION_LENGTH,
  MAX_PROFILE_LIST_ITEMS,
  MAX_PROFILE_SUMMARY_LENGTH,
  MAX_PROFILE_TEXT_LENGTH,
  cleanProfileList,
  cleanProfileText,
  computeProfileCompleteness,
  serializeProfile,
} from "../utils/profile.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CREDIT_DELTA = 10000;
const MAX_NAME_LENGTH = 120;
const MAX_REASON_LENGTH = 240;
const ALLOWED_ROLES = new Set(["user", "admin"]);
const ALLOWED_STATUS_FILTERS = new Set(["all", "active", "deactivated", "online"]);

function formatUtcDateKey(date) {
  const d = new Date(date);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildDailySeries(interviews, days, nowDate) {
  const endUtcMidnight = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate(),
  );
  const buckets = new Map();
  const orderedKeys = [];

  for (let offset = days - 1; offset >= 0; offset--) {
    const key = formatUtcDateKey(endUtcMidnight - offset * DAY_MS);
    orderedKeys.push(key);
    buckets.set(key, { date: key, started: 0, completed: 0 });
  }

  for (const item of interviews) {
    const key = formatUtcDateKey(item.createdAt);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.started += 1;
    if (item.status === "complete") {
      bucket.completed += 1;
    }
  }

  return orderedKeys.map((key) => buckets.get(key));
}

function serializeAdminUser(user, activity = null) {
  const profile = serializeProfile(user);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    profileImage: user.profileImage || "",
    credits: user.credits,
    role: user.role,
    isActive: user.isActive !== false,
    profile,
    profileCompleteness: computeProfileCompleteness(profile),
    referralCode: user.referralCode ?? null,
    referralCount: user.referralCount ?? 0,
    interviewsCount: user._count?.interviews ?? user.interviewsCount ?? 0,
    currentActivity: activity
      ? {
          state: activity.state,
          status: activity.status,
          path: activity.path,
          updatedAt: activity.updatedAtIso,
        }
      : null,
    lastActiveAt: user.lastActiveAt ?? null,
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: user.createdAt,
  };
}

/**
 * GET /api/admin/overview
 *
 * Window boundary convention:
 * - `today`: since 00:00:00.000 UTC of the current UTC calendar day.
 * - `last24h`: rolling 24 hours ending at request time.
 * - `last7d`: rolling 7 days (plus 7 UTC calendar-day buckets for charting).
 * - `last30d`: rolling 30 days (plus 30 UTC calendar-day buckets for charting).
 */
export const getAdminOverview = async (_req, res) => {
  try {
    const nowMs = Date.now();
    const nowDate = new Date(nowMs);
    const todayStart = new Date(
      Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()),
    );
    const last24hStart = new Date(nowMs - DAY_MS);
    const last7dStart = new Date(nowMs - 7 * DAY_MS);
    const last30dStart = new Date(nowMs - 30 * DAY_MS);
    const series30dStart = new Date(todayStart.getTime() - 29 * DAY_MS);
    const fetchSince = series30dStart < last30dStart ? series30dStart : last30dStart;

    const [
      presence,
      totalUsers,
      recentInterviews,
      startedUserRows,
      completedUserRows,
    ] = await Promise.all([
      getPresenceSnapshot(nowMs),
      prisma.user.count(),
      prisma.interview.findMany({
        where: { createdAt: { gte: fetchSince } },
        select: { id: true, userId: true, status: true, createdAt: true },
      }),
      prisma.interview.findMany({
        select: { userId: true },
        distinct: ["userId"],
      }),
      prisma.interview.findMany({
        where: { status: "complete" },
        select: { userId: true },
        distinct: ["userId"],
      }),
    ]);

    const activeUserIds = presence.activeList.map((item) => item.userId);
    const liveUserRecords =
      activeUserIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: activeUserIds } },
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              profileImage: true,
            },
          })
        : [];
    const userMap = new Map(liveUserRecords.map((u) => [u.id, u]));

    const liveUsers = presence.activeList
      .map((entry) => {
        const user = userMap.get(entry.userId);
        if (!user) return null;
        return {
          userId: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          profileImage: user.profileImage || "",
          state: entry.state,
          status: entry.status,
          path: entry.path,
          updatedAt: entry.updatedAtIso,
        };
      })
      .filter(Boolean);

    const summarizeWindow = (startDate) => {
      let started = 0;
      let completed = 0;
      for (const item of recentInterviews) {
        if (new Date(item.createdAt) >= startDate) {
          started += 1;
          if (item.status === "complete") completed += 1;
        }
      }
      return { started, completed };
    };

    const todayStats = summarizeWindow(todayStart);
    const last24hStats = summarizeWindow(last24hStart);
    const last7dStats = summarizeWindow(last7dStart);
    const last30dStats = summarizeWindow(last30dStart);

    const usersStartedInterview = new Set(startedUserRows.map((r) => r.userId)).size;
    const usersCompletedInterview = new Set(completedUserRows.map((r) => r.userId)).size;
    const completionRate =
      usersStartedInterview > 0
        ? Math.round((usersCompletedInterview / usersStartedInterview) * 1000) / 10
        : 0;

    return res.status(200).json({
      generatedAt: nowDate.toISOString(),
      windowTimezone: "UTC",
      livePresence: {
        activeNow: presence.activeNow,
        counts: presence.counts,
        users: liveUsers,
      },
      interviews: {
        today: todayStats,
        last24h: last24hStats,
        last7d: {
          ...last7dStats,
          daily: buildDailySeries(recentInterviews, 7, nowDate),
        },
        last30d: {
          ...last30dStats,
          daily: buildDailySeries(recentInterviews, 30, nowDate),
        },
      },
      funnel: {
        totalUsers,
        activeNow: presence.activeNow,
        usersStartedInterview,
        usersCompletedInterview,
        completionRate,
      },
    });
  } catch (error) {
    logger.error({ err: error }, "admin overview failed");
    return res.status(500).json({ message: "Failed to load admin overview." });
  }
};

export const getAdminUsers = async (req, res) => {
  try {
    const rawPage = Number.parseInt(String(req.query.page ?? "1"), 10);
    const rawLimit = Number.parseInt(String(req.query.limit ?? "20"), 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 20;
    const rawSearch = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
    const rawStatus = typeof req.query.status === "string" ? req.query.status.trim().toLowerCase() : "all";
    const status = ALLOWED_STATUS_FILTERS.has(rawStatus) ? rawStatus : "all";

    const presence = await getPresenceSnapshot();
    const whereClauses = [];

    if (status === "active") {
      whereClauses.push({ isActive: true });
    } else if (status === "deactivated") {
      whereClauses.push({ isActive: false });
    } else if (status === "online") {
      const onlineIds = Array.from(presence.onlineUserIds);
      if (onlineIds.length === 0) {
        return res.status(200).json({
          users: [],
          pagination: { page, limit, total: 0, totalPages: 1 },
        });
      }
      whereClauses.push({ id: { in: onlineIds } });
    }

    if (rawSearch) {
      whereClauses.push({
        OR: [
          { name: { contains: rawSearch, mode: "insensitive" } },
          { email: { contains: rawSearch, mode: "insensitive" } },
          { referralCode: { contains: rawSearch, mode: "insensitive" } },
        ],
      });
    }

    const where = whereClauses.length > 0 ? { AND: whereClauses } : {};
    const skip = (page - 1) * limit;

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          _count: {
            select: { interviews: true },
          },
        },
      }),
    ]);

    return res.status(200).json({
      users: users.map((user) =>
        serializeAdminUser(user, presence.entriesByUserId.get(user.id) || null),
      ),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    logger.error({ err: error }, "admin list users failed");
    return res.status(500).json({ message: "Failed to load users." });
  }
};

export const updateAdminUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ message: "Invalid user ID." });
    }

    const { name, role, isActive, profile, reason } = req.body || {};

    if (id === req.userId) {
      if (isActive === false) {
        return res.status(400).json({
          message: "You cannot deactivate your own admin account.",
        });
      }
      if (role !== undefined && role !== "admin" && role !== "superadmin") {
        return res.status(400).json({
          message: "You cannot demote your own admin role.",
        });
      }
    }

    const updateData = {};
    const changedFields = [];

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim() || name.trim().length > MAX_NAME_LENGTH) {
        return res.status(400).json({
          message: `Name must be a non-empty string under ${MAX_NAME_LENGTH} characters.`,
        });
      }
      updateData.name = name.trim();
      changedFields.push("name");
    }

    if (role !== undefined) {
      if (typeof role !== "string" || !ALLOWED_ROLES.has(role)) {
        return res.status(400).json({
          message: 'Role must be either "user" or "admin".',
        });
      }
      updateData.role = role;
      changedFields.push("role");
    }

    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        return res.status(400).json({ message: "isActive must be a boolean." });
      }
      updateData.isActive = isActive;
      changedFields.push("isActive");
    }

    if (profile !== undefined) {
      if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
        return res.status(400).json({ message: "Profile must be an object." });
      }

      const {
        targetRole,
        experienceLevel,
        skills,
        projects,
        education,
        resumeSummary,
      } = profile;

      if (
        targetRole !== undefined &&
        (typeof targetRole !== "string" || targetRole.trim().length > MAX_PROFILE_TEXT_LENGTH)
      ) {
        return res.status(400).json({
          message: `Target role must be a string under ${MAX_PROFILE_TEXT_LENGTH} characters.`,
        });
      }
      if (
        experienceLevel !== undefined &&
        (typeof experienceLevel !== "string" ||
          experienceLevel.trim().length > MAX_PROFILE_TEXT_LENGTH)
      ) {
        return res.status(400).json({
          message: `Experience level must be a string under ${MAX_PROFILE_TEXT_LENGTH} characters.`,
        });
      }
      if (
        skills !== undefined &&
        (!Array.isArray(skills) ||
          skills.length > MAX_PROFILE_LIST_ITEMS ||
          skills.some((s) => typeof s !== "string" || s.trim().length > MAX_PROFILE_TEXT_LENGTH))
      ) {
        return res.status(400).json({
          message: `Skills must be an array of up to ${MAX_PROFILE_LIST_ITEMS} strings (max ${MAX_PROFILE_TEXT_LENGTH} chars each).`,
        });
      }
      if (
        projects !== undefined &&
        (!Array.isArray(projects) ||
          projects.length > MAX_PROFILE_LIST_ITEMS ||
          projects.some((p) => typeof p !== "string" || p.trim().length > MAX_PROFILE_TEXT_LENGTH))
      ) {
        return res.status(400).json({
          message: `Projects must be an array of up to ${MAX_PROFILE_LIST_ITEMS} strings (max ${MAX_PROFILE_TEXT_LENGTH} chars each).`,
        });
      }
      if (
        education !== undefined &&
        (typeof education !== "string" || education.trim().length > MAX_PROFILE_EDUCATION_LENGTH)
      ) {
        return res.status(400).json({
          message: `Education must be a string under ${MAX_PROFILE_EDUCATION_LENGTH} characters.`,
        });
      }
      if (
        resumeSummary !== undefined &&
        (typeof resumeSummary !== "string" ||
          resumeSummary.trim().length > MAX_PROFILE_SUMMARY_LENGTH)
      ) {
        return res.status(400).json({
          message: `Resume summary must be a string under ${MAX_PROFILE_SUMMARY_LENGTH} characters.`,
        });
      }

      let profileTouched = false;
      if (targetRole !== undefined) {
        updateData.profileTargetRole = cleanProfileText(targetRole, MAX_PROFILE_TEXT_LENGTH);
        changedFields.push("profile.targetRole");
        profileTouched = true;
      }
      if (experienceLevel !== undefined) {
        updateData.profileExperienceLevel = cleanProfileText(
          experienceLevel,
          MAX_PROFILE_TEXT_LENGTH,
        );
        changedFields.push("profile.experienceLevel");
        profileTouched = true;
      }
      if (skills !== undefined) {
        updateData.profileSkills = cleanProfileList(
          skills,
          MAX_PROFILE_LIST_ITEMS,
          MAX_PROFILE_TEXT_LENGTH,
        );
        changedFields.push("profile.skills");
        profileTouched = true;
      }
      if (projects !== undefined) {
        updateData.profileProjects = cleanProfileList(
          projects,
          MAX_PROFILE_LIST_ITEMS,
          MAX_PROFILE_TEXT_LENGTH,
        );
        changedFields.push("profile.projects");
        profileTouched = true;
      }
      if (education !== undefined) {
        updateData.profileEducation = cleanProfileText(education, MAX_PROFILE_EDUCATION_LENGTH);
        changedFields.push("profile.education");
        profileTouched = true;
      }
      if (resumeSummary !== undefined) {
        updateData.profileResumeSummary = cleanProfileText(
          resumeSummary,
          MAX_PROFILE_SUMMARY_LENGTH,
        );
        changedFields.push("profile.resumeSummary");
        profileTouched = true;
      }
      if (profileTouched) {
        updateData.profileResumeUpdatedAt = new Date();
      }
    }

    if (changedFields.length === 0) {
      return res.status(400).json({ message: "No valid fields provided to update." });
    }

    const cleanReason =
      typeof reason === "string" && reason.trim()
        ? reason.trim().slice(0, MAX_REASON_LENGTH)
        : `Updated ${changedFields.join(", ")}`;

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: "User not found." });
    }

    const action =
      isActive === false && existing.isActive !== false
        ? "user_deactivated"
        : isActive === true && existing.isActive === false
          ? "user_reactivated"
          : "user_updated";

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: updateData,
      });

      if (isActive === false) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      const auditLog = await tx.adminAuditLog.create({
        data: {
          adminId: req.userId,
          targetUserId: id,
          action,
          reason: cleanReason,
          metadata: {
            changedFields,
            before: {
              name: existing.name,
              role: existing.role,
              isActive: existing.isActive !== false,
            },
            after: {
              name: updated.name,
              role: updated.role,
              isActive: updated.isActive !== false,
            },
          },
        },
      });

      const interviewsCount = await tx.interview.count({ where: { userId: id } });
      return { updated, auditLog, interviewsCount };
    });

    if (isActive === false) {
      await clearPresence(id);
    }

    const presence = await getPresenceSnapshot();
    const serialized = serializeAdminUser(
      { ...result.updated, interviewsCount: result.interviewsCount },
      presence.entriesByUserId.get(id) || null,
    );

    return res.status(200).json({
      user: serialized,
      auditLog: result.auditLog,
    });
  } catch (error) {
    logger.error({ err: error, targetUserId: req.params?.id }, "admin update user failed");
    return res.status(500).json({ message: "Failed to update user." });
  }
};

export const adjustUserCredits = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({ message: "Invalid user ID." });
    }

    const { delta, reason, type } = req.body || {};

    if (
      typeof delta !== "number" ||
      !Number.isInteger(delta) ||
      delta === 0 ||
      delta < -MAX_CREDIT_DELTA ||
      delta > MAX_CREDIT_DELTA
    ) {
      return res.status(400).json({
        message: `delta must be a non-zero integer between -${MAX_CREDIT_DELTA} and +${MAX_CREDIT_DELTA}.`,
      });
    }

    if (typeof reason !== "string" || !reason.trim() || reason.trim().length > MAX_REASON_LENGTH) {
      return res.status(400).json({
        message: `reason is required and must be under ${MAX_REASON_LENGTH} characters.`,
      });
    }

    const cleanReason = reason.trim();
    const isReferralBonus =
      type === "referral_bonus" ||
      (type === undefined && delta > 0 && /referral\s+bonus/i.test(cleanReason));
    const transactionType = isReferralBonus ? "referral_bonus" : "manual_adjustment";
    const auditAction = isReferralBonus ? "referral_bonus_granted" : "credits_adjusted";

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: "User not found." });
    }

    const result = await prisma.$transaction(async (tx) => {
      let updatedUser;
      if (delta < 0) {
        const deduct = Math.abs(delta);
        const updated = await tx.user.updateMany({
          where: { id, credits: { gte: deduct } },
          data: { credits: { decrement: deduct } },
        });
        if (updated.count === 0) {
          const err = new Error("INSUFFICIENT_CREDITS");
          err.code = "INSUFFICIENT_CREDITS";
          throw err;
        }
        updatedUser = await tx.user.findUnique({ where: { id } });
      } else {
        updatedUser = await tx.user.update({
          where: { id },
          data: { credits: { increment: delta } },
        });
      }

      await tx.creditTransaction.create({
        data: {
          userId: id,
          amount: delta,
          transactionType,
          description: cleanReason,
        },
      });

      const auditLog = await tx.adminAuditLog.create({
        data: {
          adminId: req.userId,
          targetUserId: id,
          action: auditAction,
          delta,
          reason: cleanReason,
          metadata: {
            previousCredits: existing.credits,
            newCredits: updatedUser.credits,
            transactionType,
          },
        },
      });

      const interviewsCount = await tx.interview.count({ where: { userId: id } });
      return { updatedUser, auditLog, interviewsCount };
    });

    const presence = await getPresenceSnapshot();
    const serialized = serializeAdminUser(
      { ...result.updatedUser, interviewsCount: result.interviewsCount },
      presence.entriesByUserId.get(id) || null,
    );

    return res.status(200).json({
      user: serialized,
      auditLog: result.auditLog,
    });
  } catch (error) {
    if (error?.code === "INSUFFICIENT_CREDITS") {
      return res.status(400).json({
        message: "Cannot deduct credits below 0.",
      });
    }
    logger.error({ err: error, targetUserId: req.params?.id }, "admin adjust credits failed");
    return res.status(500).json({ message: "Failed to adjust user credits." });
  }
};

export const getAdminAuditLogs = async (req, res) => {
  try {
    const rawPage = Number.parseInt(String(req.query.page ?? "1"), 10);
    const rawLimit = Number.parseInt(String(req.query.limit ?? "25"), 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 25;
    const skip = (page - 1) * limit;

    const [total, logs] = await Promise.all([
      prisma.adminAuditLog.count(),
      prisma.adminAuditLog.findMany({
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          admin: {
            select: { id: true, name: true, email: true },
          },
          targetUser: {
            select: { id: true, name: true, email: true },
          },
        },
      }),
    ]);

    return res.status(200).json({
      logs: logs.map((entry) => ({
        id: entry.id,
        action: entry.action,
        delta: entry.delta ?? null,
        reason: entry.reason ?? "",
        metadata: entry.metadata ?? {},
        createdAt: entry.createdAt,
        admin: entry.admin
          ? { id: entry.admin.id, name: entry.admin.name, email: entry.admin.email }
          : null,
        targetUser: entry.targetUser
          ? {
              id: entry.targetUser.id,
              name: entry.targetUser.name,
              email: entry.targetUser.email,
            }
          : null,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    logger.error({ err: error }, "admin audit logs failed");
    return res.status(500).json({ message: "Failed to load audit logs." });
  }
};

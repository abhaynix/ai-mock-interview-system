import prisma from "../config/prisma.js";
import logger from "../config/logger.js";
import { getCookieOptions } from "../config/cookies.js";
import { clearAuthCookies, getAdminAuth, serializeUser } from "./auth.controller.js";
import {
  REFERRAL_BONUS_CREDITS,
  ensureUserReferralCode,
  formatPrivacyName,
  isReferralCodeExpired,
} from "../utils/referral.js";
import { extractPdfText } from "../services/pdfText.js";
import { askAi, parseAiJson } from "../services/openRouter.service.js";
import { applyRetryAfter } from "../utils/retryAfter.js";
import { cacheResumeExtraction, getCachedResumeExtraction } from "../services/resumeCache.js";
import {
  MAX_PROFILE_EDUCATION_LENGTH,
  MAX_PROFILE_LIST_ITEMS,
  MAX_PROFILE_SUMMARY_LENGTH,
  MAX_PROFILE_TEXT_LENGTH,
  MAX_RESUME_EXTRACT_TEXT_LENGTH,
  cleanProfileList,
  cleanProfileText,
  computeProfileCompleteness,
  serializeProfile,
} from "../utils/profile.js";
import {
  VALID_ACTIVITY_STATES,
  isValidActivityState,
  clearPresence,
  recordActivity,
} from "../services/presence.service.js";

async function findActiveAuthenticatedUser(req, res) {
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
  });

  if (!user) {
    const cookieOpts = getCookieOptions();
    res.clearCookie("token", cookieOpts);
    res.clearCookie("refreshToken", cookieOpts);
    logger.warn({ userId: req.userId }, "user not found");
    res.status(401).json({ message: "Authentication required." });
    return null;
  }

  if (user.isActive === false) {
    await prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const cookieOpts = getCookieOptions();
    res.clearCookie("token", cookieOpts);
    res.clearCookie("refreshToken", cookieOpts);
    logger.warn({ userId: user.id }, "deactivated user blocked");
    res.status(401).json({ message: "Authentication required." });
    return null;
  }

  return user;
}

export const getCurrentUser = async (req, res) => {
  try {
    const user = await findActiveAuthenticatedUser(req, res);
    if (!user) return;

    return res.status(200).json(serializeUser(user));
  } catch (error) {
    logger.error({ err: error }, "get current user failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};

export const generateOrGetReferralCode = async (req, res) => {
  try {
    const user = await findActiveAuthenticatedUser(req, res);
    if (!user) return;

    const { referralCode, referralCodeExpiresAt } = await ensureUserReferralCode(prisma, user.id);
    return res.status(200).json({
      referralCode,
      referralCodeExpiresAt,
      referralCount: user.referralCount ?? 0,
    });
  } catch (error) {
    logger.error({ err: error }, "generate referral code failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};

export const getReferralDashboard = async (req, res) => {
  try {
    const user = await findActiveAuthenticatedUser(req, res);
    if (!user) return;

    const now = new Date();
    let activeCode = user.referralCode ?? null;
    let activeExpiresAt = user.referralCodeExpiresAt ?? null;

    if (activeCode && isReferralCodeExpired(activeExpiresAt, now)) {
      await prisma.user.updateMany({
        where: { id: user.id, referralCode: activeCode },
        data: { referralCode: null, referralCodeExpiresAt: null },
      });
      activeCode = null;
      activeExpiresAt = null;
    }

    const referralRecords = await prisma.referral.findMany({
      where: { referrerUserId: user.id },
      orderBy: { registeredAt: "desc" },
      include: {
        referredUser: {
          select: { name: true },
        },
      },
    });

    const referrals = referralRecords.map((item) => ({
      id: item.id,
      referredUserName: formatPrivacyName(item.referredUser?.name),
      status: item.status,
      rewardEarned: item.rewardCredits ?? REFERRAL_BONUS_CREDITS,
      registeredAt: item.registeredAt,
      rewardProcessedAt: item.rewardProcessedAt,
    }));

    const totalReferrals = referrals.length;
    const totalCreditsEarned = referrals.reduce((sum, item) => sum + item.rewardEarned, 0);

    return res.status(200).json({
      referralCode: activeCode,
      referralCodeExpiresAt: activeExpiresAt,
      referralCount: Math.max(user.referralCount ?? 0, totalReferrals),
      totalReferrals,
      totalCreditsEarned,
      credits: user.credits,
      rewardPerReferral: REFERRAL_BONUS_CREDITS,
      referrals,
    });
  } catch (error) {
    logger.error({ err: error }, "get referral dashboard failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};

export const uploadProfileResume = async (req, res) => {
  try {
    const user = await findActiveAuthenticatedUser(req, res);
    if (!user) return;

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ message: "Resume PDF is required." });
    }

    if (req.file.buffer.subarray(0, 5).toString("utf8") !== "%PDF-") {
      return res.status(400).json({ message: "Only PDF files are allowed." });
    }

    const resumeText = (await extractPdfText(req.file.buffer)).slice(
      0,
      MAX_RESUME_EXTRACT_TEXT_LENGTH,
    );
    if (!resumeText) {
      return res.status(422).json({ message: "Could not extract text from PDF." });
    }

    const messages = [
      {
        role: "system",
        content:
          "Extract structured candidate profile data from the resume. Return strictly valid JSON with no markdown or code fences: " +
          '{"targetRole": "string", "experienceLevel": "string", "skills": ["skill1"], "projects": ["project1"], "education": "string", "resumeSummary": "string"}. ' +
          'Rules: "targetRole" is a concise job title under 100 chars. "experienceLevel" is a short phrase like "3 years" or "Fresher" under 100 chars. ' +
          '"skills" and "projects" are each up to 15 concise strings under 100 chars each. ' +
          '"education" is degree/institution under 200 chars. "resumeSummary" is a concise 2-3 sentence summary under 1200 chars.',
      },
      {
        role: "user",
        content: resumeText,
      },
    ];

    let parsed = await getCachedResumeExtraction(resumeText, "profile");
    if (!parsed) {
      const aiResponse = await askAi(messages);
      parsed = parseAiJson(aiResponse);

      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return res.status(502).json({
          message: "Resume analysis service returned an invalid response. Please try again.",
        });
      }
      await cacheResumeExtraction(resumeText, parsed, "profile");
    }

    const targetRole = cleanProfileText(parsed.targetRole || parsed.role, MAX_PROFILE_TEXT_LENGTH);
    const experienceLevel = cleanProfileText(
      parsed.experienceLevel || parsed.experience,
      MAX_PROFILE_TEXT_LENGTH,
    );
    const skills = cleanProfileList(parsed.skills, MAX_PROFILE_LIST_ITEMS, MAX_PROFILE_TEXT_LENGTH);
    const projects = cleanProfileList(
      parsed.projects,
      MAX_PROFILE_LIST_ITEMS,
      MAX_PROFILE_TEXT_LENGTH,
    );
    const education = cleanProfileText(parsed.education, MAX_PROFILE_EDUCATION_LENGTH);
    const resumeSummary =
      cleanProfileText(parsed.resumeSummary, MAX_PROFILE_SUMMARY_LENGTH) ||
      cleanProfileText(resumeText.replace(/\s+/g, " "), 500);

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        profileTargetRole: targetRole,
        profileExperienceLevel: experienceLevel,
        profileSkills: skills,
        profileProjects: projects,
        profileEducation: education,
        profileResumeSummary: resumeSummary,
        profileResumeUpdatedAt: new Date(),
      },
    });

    const profile = serializeProfile(updatedUser);
    const completeness = computeProfileCompleteness(profile);

    return res.status(200).json({
      profile,
      completeness,
      user: serializeUser(updatedUser),
    });
  } catch (error) {
    logger.error({ err: error }, "upload profile resume failed");

    if (error?.name === "PdfBusyError") {
      return res.status(503).json({ message: "Server is busy. Please try again in a moment." });
    }
    if (
      ["InvalidPDFException", "PasswordException", "PdfTimeoutError"].includes(error?.name) ||
      /Invalid PDF/i.test(error?.message || "")
    ) {
      return res.status(422).json({ message: "Could not read the PDF. Please upload a valid PDF resume." });
    }
    if (error?.status === 429) {
      return res.status(429).json({ message: "AI quota exceeded. Please try again later." });
    }
    if (error?.status === 502 || error?.status === 503 || error?.status === 504 || error instanceof SyntaxError) {
      applyRetryAfter(res, error);
      return res.status(error?.status || 502).json({
        message: "Resume analysis service is unavailable. Please try again.",
      });
    }

    return res.status(500).json({ message: "Failed to analyze and save profile resume." });
  }
};

export const updateUserProfile = async (req, res) => {
  try {
    const user = await findActiveAuthenticatedUser(req, res);
    if (!user) return;

    const {
      targetRole,
      experienceLevel,
      skills,
      projects,
      education,
      resumeSummary,
    } = req.body || {};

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

    const updateData = {
      profileResumeUpdatedAt: new Date(),
    };
    if (targetRole !== undefined) {
      updateData.profileTargetRole = cleanProfileText(targetRole, MAX_PROFILE_TEXT_LENGTH);
    }
    if (experienceLevel !== undefined) {
      updateData.profileExperienceLevel = cleanProfileText(
        experienceLevel,
        MAX_PROFILE_TEXT_LENGTH,
      );
    }
    if (skills !== undefined) {
      updateData.profileSkills = cleanProfileList(
        skills,
        MAX_PROFILE_LIST_ITEMS,
        MAX_PROFILE_TEXT_LENGTH,
      );
    }
    if (projects !== undefined) {
      updateData.profileProjects = cleanProfileList(
        projects,
        MAX_PROFILE_LIST_ITEMS,
        MAX_PROFILE_TEXT_LENGTH,
      );
    }
    if (education !== undefined) {
      updateData.profileEducation = cleanProfileText(education, MAX_PROFILE_EDUCATION_LENGTH);
    }
    if (resumeSummary !== undefined) {
      updateData.profileResumeSummary = cleanProfileText(
        resumeSummary,
        MAX_PROFILE_SUMMARY_LENGTH,
      );
    }

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: updateData,
    });

    const profile = serializeProfile(updatedUser);
    const completeness = computeProfileCompleteness(profile);

    return res.status(200).json({
      profile,
      completeness,
      user: serializeUser(updatedUser),
    });
  } catch (error) {
    logger.error({ err: error }, "update user profile failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};

export const recordUserActivity = async (req, res) => {
  try {
    const { state, path } = req.body || {};

    if (!isValidActivityState(state)) {
      return res.status(400).json({
        message: `Invalid activity state. Expected one of: ${VALID_ACTIVITY_STATES.join(", ")}.`,
      });
    }

    if (path !== undefined && typeof path !== "string") {
      return res.status(400).json({ message: "Activity path must be a string." });
    }

    const { entry, shouldPersistLastActive } = await recordActivity(req.userId, {
      state,
      path: path || "/",
    });

    if (shouldPersistLastActive) {
      try {
        await prisma.user.updateMany({
          where: { id: req.userId, isActive: { not: false } },
          data: { lastActiveAt: new Date(entry.updatedAt) },
        });
      } catch (dbErr) {
        logger.warn({ err: dbErr, userId: req.userId }, "throttled lastActiveAt update failed");
      }
    }

    return res.status(200).json({
      ok: true,
      state: entry.state,
      path: entry.path,
      updatedAt: entry.updatedAtIso,
    });
  } catch (error) {
    logger.error({ err: error }, "record user activity failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};

const normalizeEmail = (value) => (typeof value === "string" ? value.trim().toLowerCase() : "");


// Irreversible. Removes the user and everything they own in one transaction.
// Every relation to User is ON DELETE CASCADE (or SET NULL for audit-log
// targets), so the explicit deletes below only make the order and intent clear.
export const deleteCurrentUserAccount = async (req, res) => {
  try {
    // The caller must retype the email on their account. It is checked against
    // the email stored for the authenticated session, never against a value
    // the client supplies about itself.
    const submittedEmail = normalizeEmail(req.body?.email);
    if (!submittedEmail) {
      return res
        .status(400)
        .json({ message: "Enter the email address on your account to confirm deletion." });
    }

    const userId = req.userId;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, firebaseUid: true, role: true },
    });

    if (!user) {
      clearAuthCookies(res);
      return res.status(404).json({ message: "Account not found." });
    }

    // Admin audit logs cascade from the acting admin, so deleting an admin
    // would erase the trail of what they did.
    if (user.role === "admin" || user.role === "superadmin") {
      return res
        .status(403)
        .json({ message: "Admin accounts cannot be deleted here. Contact another administrator." });
    }

    if (normalizeEmail(user.email) !== submittedEmail) {
      return res.status(400).json({ message: "Email does not match your current account." });
    }

    try {
      await prisma.$transaction(async (tx) => {
        await tx.refreshToken.deleteMany({ where: { userId } });
        await tx.creditTransaction.deleteMany({ where: { userId } });
        await tx.interview.deleteMany({ where: { userId } }); // questions + answers cascade
        await tx.resume.deleteMany({ where: { userId } });
        await tx.payment.deleteMany({ where: { userId } });
        await tx.referral.deleteMany({
          where: { OR: [{ referrerUserId: userId }, { referredUserId: userId }] },
        });
        await tx.user.delete({ where: { id: userId } });
      });
    } catch (err) {
      if (err?.code === "P2025") {
        // Deleted by a concurrent request: same outcome for the caller
        clearAuthCookies(res);
        return res.status(404).json({ message: "Account not found." });
      }
      throw err;
    }

    // The data is gone. Nothing below may turn this into a failed request.
    if (user.firebaseUid) {
      try {
        await getAdminAuth().deleteUser(user.firebaseUid);
      } catch (err) {
        const code = err?.code || err?.errorInfo?.code;
        if (code === "auth/user-not-found") {
          logger.info({ userId }, "firebase user already deleted");
        } else {
          logger.warn({ userId, code, err: err?.message }, "firebase user delete failed");
        }
      }
    } else {
      logger.warn({ userId }, "no firebase uid stored; firebase user not deleted");
    }

    try {
      await clearPresence(userId);
    } catch (err) {
      logger.warn({ userId, err: err?.message }, "presence cleanup failed after account delete");
    }

    clearAuthCookies(res);
    logger.info({ userId }, "account deleted");
    return res.status(200).json({ message: "Account deleted." });
  } catch (error) {
    logger.error({ err: error }, "delete account failed");
    return res.status(500).json({ message: "Could not delete your account. Please try again." });
  }
};

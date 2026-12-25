import crypto from "crypto";

function makeP2002(target) {
  const err = new Error(`Unique constraint failed on the fields: (${target})`);
  err.code = "P2002";
  err.meta = { target };
  return err;
}

function cloneState(state) {
  return structuredClone(state);
}

function matchWhere(row, where) {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (key === "OR" && Array.isArray(cond)) {
      if (!cond.some((sub) => matchWhere(row, sub))) return false;
      continue;
    }
    if (key === "AND" && Array.isArray(cond)) {
      if (!cond.every((sub) => matchWhere(row, sub))) return false;
      continue;
    }
    if (key === "userId_generationKey" && cond && typeof cond === "object") {
      if (row.userId !== cond.userId || row.generationKey !== cond.generationKey) return false;
      continue;
    }
    const val = row[key];
    if (cond && typeof cond === "object" && !Array.isArray(cond) && !(cond instanceof Date)) {
      if ("gt" in cond && !(val > cond.gt)) return false;
      if ("gte" in cond && !(val >= cond.gte)) return false;
      if ("lt" in cond && !(val < cond.lt)) return false;
      if ("lte" in cond && !(val <= cond.lte)) return false;
      if ("not" in cond && val === cond.not) return false;
      if ("in" in cond && Array.isArray(cond.in)) {
        if (!cond.in.includes(val)) return false;
      }
      if ("contains" in cond) {
        if (typeof val !== "string" || typeof cond.contains !== "string") return false;
        if (cond.mode === "insensitive") {
          if (!val.toLowerCase().includes(cond.contains.toLowerCase())) return false;
        } else if (!val.includes(cond.contains)) {
          return false;
        }
      }
      if ("equals" in cond) {
        if (cond.mode === "insensitive" && typeof val === "string" && typeof cond.equals === "string") {
          if (val.toLowerCase() !== cond.equals.toLowerCase()) return false;
        } else if (val !== cond.equals) {
          return false;
        }
      }
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function applySelect(row, select) {
  if (!row) return null;
  if (!select) return { ...row };
  const out = {};
  for (const [k, v] of Object.entries(select)) {
    if (v) out[k] = row[k];
  }
  return out;
}

export function createMockPrisma() {
  let state = {
    users: [],
    resumes: [],
    interviews: [],
    questions: [],
    answers: [],
    creditTransactions: [],
    referrals: [],
    payments: [],
    paymentEvents: [],
    refreshTokens: [],
    adminAuditLogs: [],
  };

  let healthOk = true;

  const hydrateInterview = (interview, include, stateRef) => {
    if (!interview) return null;
    const copy = { ...interview };
    if (include?.questions) {
      let qs = stateRef.questions.filter((q) => q.interviewId === interview.id);
      if (include.questions.orderBy?.questionOrder === "asc") {
        qs.sort((a, b) => a.questionOrder - b.questionOrder);
      }
      if (include.questions.include?.answer) {
        qs = qs.map((q) => ({
          ...q,
          answer: stateRef.answers.find((a) => a.questionId === q.id) || null,
        }));
      }
      copy.questions = qs;
    }
    return copy;
  };

  const buildClient = (getState) => ({
    user: {
      findUnique: async ({ where, select } = {}) => {
        const s = getState();
        const row = s.users.find((u) => matchWhere(u, where)) || null;
        return applySelect(row, select);
      },
      findFirst: async ({ where, select } = {}) => {
        const s = getState();
        const row = s.users.find((u) => matchWhere(u, where)) || null;
        return applySelect(row, select);
      },
      findMany: async ({ where, select, include, orderBy, skip = 0, take } = {}) => {
        const s = getState();
        let rows = s.users.filter((u) => matchWhere(u, where));
        if (orderBy?.createdAt === "desc") {
          rows = [...rows].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        } else if (orderBy?.createdAt === "asc") {
          rows = [...rows].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        }
        rows = rows.slice(skip, take !== undefined ? skip + take : undefined);
        return rows.map((u) => {
          const base = select ? applySelect(u, select) : { ...u };
          if (include?._count?.select?.interviews) {
            base._count = {
              interviews: s.interviews.filter((i) => i.userId === u.id).length,
            };
          }
          return base;
        });
      },
      count: async ({ where } = {}) => {
        const s = getState();
        return s.users.filter((u) => matchWhere(u, where)).length;
      },
      create: async ({ data }) => {
        const s = getState();
        const email = data.email.toLowerCase().trim();
        if (s.users.some((u) => u.email === email)) throw makeP2002("email");
        if (data.firebaseUid && s.users.some((u) => u.firebaseUid === data.firebaseUid)) {
          throw makeP2002("firebase_uid");
        }
        if (data.referralCode && s.users.some((u) => u.referralCode === data.referralCode)) {
          throw makeP2002("referral_code");
        }
        const credits = data.credits ?? 100;
        if (credits < 0) throw new Error("CHECK constraint failed: credits >= 0");
        const referralCount = data.referralCount ?? 0;
        if (referralCount < 0) throw new Error("CHECK constraint failed: referral_count >= 0");
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          firebaseUid: data.firebaseUid ?? null,
          name: data.name,
          email,
          profileImage: data.profileImage ?? null,
          credits,
          role: data.role || "user",
          isActive: data.isActive ?? true,
          referralCode: data.referralCode ?? null,
          referralCodeExpiresAt: data.referralCodeExpiresAt ?? null,
          referredById: data.referredById ?? null,
          referralCount,
          profileTargetRole: data.profileTargetRole ?? null,
          profileExperienceLevel: data.profileExperienceLevel ?? null,
          profileSkills: Array.isArray(data.profileSkills) ? data.profileSkills : [],
          profileProjects: Array.isArray(data.profileProjects) ? data.profileProjects : [],
          profileEducation: data.profileEducation ?? null,
          profileResumeSummary: data.profileResumeSummary ?? null,
          profileResumeUpdatedAt: data.profileResumeUpdatedAt ?? null,
          lastLoginAt: data.lastLoginAt ?? null,
          lastActiveAt: data.lastActiveAt ?? null,
          createdAt: data.createdAt ?? now,
          updatedAt: now,
        };
        s.users.push(row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const s = getState();
        const idx = s.users.findIndex((u) => matchWhere(u, where));
        if (idx === -1) throw new Error("Record not found");
        const next = { ...s.users[idx] };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === "object" && "decrement" in v) {
            next[k] = (next[k] || 0) - v.decrement;
          } else if (v && typeof v === "object" && "increment" in v) {
            next[k] = (next[k] || 0) + v.increment;
          } else {
            next[k] = v;
          }
        }
        if (
          next.referralCode &&
          s.users.some((u, i) => i !== idx && u.referralCode === next.referralCode)
        ) {
          throw makeP2002("referral_code");
        }
        if (next.credits < 0) throw new Error("CHECK constraint failed: credits >= 0");
        if (next.referralCount < 0) throw new Error("CHECK constraint failed: referral_count >= 0");
        next.updatedAt = new Date();
        s.users[idx] = next;
        return { ...next };
      },
      updateMany: async ({ where, data }) => {
        const s = getState();
        let count = 0;
        for (let i = 0; i < s.users.length; i++) {
          if (matchWhere(s.users[i], where)) {
            const next = { ...s.users[i] };
            for (const [k, v] of Object.entries(data)) {
              if (v && typeof v === "object" && "decrement" in v) {
                next[k] = (next[k] || 0) - v.decrement;
              } else if (v && typeof v === "object" && "increment" in v) {
                next[k] = (next[k] || 0) + v.increment;
              } else {
                next[k] = v;
              }
            }
            if (
              next.referralCode &&
              s.users.some((u, idx) => idx !== i && u.referralCode === next.referralCode)
            ) {
              throw makeP2002("referral_code");
            }
            if (next.credits < 0) throw new Error("CHECK constraint failed: credits >= 0");
            if (next.referralCount < 0) throw new Error("CHECK constraint failed: referral_count >= 0");
            next.updatedAt = new Date();
            s.users[i] = next;
            count += 1;
          }
        }
        return { count };
      },
      delete: async ({ where }) => {
        const s = getState();
        const idx = s.users.findIndex((u) => matchWhere(u, where));
        if (idx === -1) {
          const err = new Error("Record to delete does not exist.");
          err.code = "P2025";
          throw err;
        }
        const [removed] = s.users.splice(idx, 1);
        return { ...removed };
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.users.length;
        s.users = s.users.filter((row) => !matchWhere(row, where));
        return { count: before - s.users.length };
      },
    },
    resume: {
      create: async ({ data }) => {
        const s = getState();
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          userId: data.userId,
          originalFileName: data.originalFileName,
          fileType: data.fileType,
          fileSize: data.fileSize,
          storageKey: data.storageKey ?? null,
          extractedText: data.extractedText,
          extractedSkills: data.extractedSkills ?? [],
          experienceSummary: data.experienceSummary ?? null,
          projects: data.projects ?? [],
          analyzedRole: data.analyzedRole ?? null,
          createdAt: now,
          updatedAt: now,
        };
        s.resumes.push(row);
        return { ...row };
      },
      findUnique: async ({ where, select } = {}) => {
        const s = getState();
        const row = s.resumes.find((r) => matchWhere(r, where)) || null;
        return applySelect(row, select);
      },
      findMany: async ({ where } = {}) => {
        const s = getState();
        return s.resumes.filter((r) => matchWhere(r, where)).map((r) => ({ ...r }));
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.resumes.length;
        s.resumes = s.resumes.filter((row) => !matchWhere(row, where));
        return { count: before - s.resumes.length };
      },
    },
    interview: {
      findUnique: async ({ where, include } = {}) => {
        const s = getState();
        const row = s.interviews.find((i) => matchWhere(i, where)) || null;
        return hydrateInterview(row, include, s);
      },
      findMany: async ({ where, select, include, orderBy, distinct, skip = 0, take } = {}) => {
        const s = getState();
        let rows = s.interviews.filter((i) => matchWhere(i, where));
        if (orderBy?.createdAt === "desc") {
          rows = [...rows].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        }
        if (Array.isArray(distinct) && distinct.length > 0) {
          const seen = new Set();
          rows = rows.filter((r) => {
            const key = distinct.map((field) => String(r[field])).join("|");
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
        }
        rows = rows.slice(skip, take !== undefined ? skip + take : undefined);
        if (include) {
          return rows.map((r) => hydrateInterview(r, include, s));
        }
        return rows.map((r) => applySelect(r, select));
      },
      count: async ({ where } = {}) => {
        const s = getState();
        return s.interviews.filter((i) => matchWhere(i, where)).length;
      },
      aggregate: async ({ where } = {}) => {
        const s = getState();
        const rows = s.interviews.filter((i) => matchWhere(i, where));
        const avg = rows.length
          ? rows.reduce((sum, r) => sum + (Number(r.averageScore) || 0), 0) / rows.length
          : null;
        return {
          _count: { _all: rows.length },
          _avg: { averageScore: avg },
        };
      },
      create: async ({ data }) => {
        const s = getState();
        if (
          data.generationKey &&
          s.interviews.some(
            (i) => i.userId === data.userId && i.generationKey === data.generationKey,
          )
        ) {
          throw makeP2002("user_id_generation_key");
        }
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          userId: data.userId,
          resumeId: data.resumeId ?? null,
          role: data.role,
          experienceLevel: data.experienceLevel,
          interviewType: data.interviewType,
          status: data.status || "Incomplete",
          totalQuestions: data.totalQuestions ?? 5,
          answeredQuestions: data.answeredQuestions ?? 0,
          averageScore: data.averageScore ?? 0,
          totalScore: data.totalScore ?? 0,
          duration: data.duration ?? 0,
          generationKey: data.generationKey ?? null,
          skillsSnapshot: data.skillsSnapshot ?? [],
          projectsSnapshot: data.projectsSnapshot ?? [],
          startedAt: data.startedAt ?? now,
          completedAt: data.completedAt ?? null,
          createdAt: data.createdAt ?? now,
          updatedAt: now,
        };
        s.interviews.push(row);
        return { ...row };
      },
      update: async ({ where, data, include }) => {
        const s = getState();
        const idx = s.interviews.findIndex((i) => matchWhere(i, where));
        if (idx === -1) throw new Error("Interview not found");
        const next = { ...s.interviews[idx] };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === "object" && "increment" in v) {
            next[k] = (next[k] || 0) + v.increment;
          } else {
            next[k] = v;
          }
        }
        next.updatedAt = new Date();
        s.interviews[idx] = next;
        return hydrateInterview(next, include, s);
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.interviews.length;
        s.interviews = s.interviews.filter((row) => !matchWhere(row, where));
        return { count: before - s.interviews.length };
      },
    },
    question: {
      create: async ({ data }) => {
        const s = getState();
        if (
          s.questions.some(
            (q) => q.interviewId === data.interviewId && q.questionOrder === data.questionOrder,
          )
        ) {
          throw makeP2002("interview_id_question_order");
        }
        const row = {
          id: data.id || crypto.randomUUID(),
          interviewId: data.interviewId,
          questionText: data.questionText,
          difficulty: data.difficulty,
          timeLimit: data.timeLimit,
          questionOrder: data.questionOrder,
          category: data.category,
          createdAt: data.createdAt ?? new Date(),
        };
        s.questions.push(row);
        return { ...row };
      },
      findMany: async ({ where } = {}) => {
        const s = getState();
        return s.questions.filter((q) => matchWhere(q, where)).map((q) => ({ ...q }));
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.questions.length;
        s.questions = s.questions.filter((row) => !matchWhere(row, where));
        return { count: before - s.questions.length };
      },
    },
    answer: {
      create: async ({ data }) => {
        const s = getState();
        if (s.answers.some((a) => a.questionId === data.questionId)) {
          throw makeP2002("question_id");
        }
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          questionId: data.questionId,
          userId: data.userId,
          answerText: data.answerText ?? "",
          answerType: data.answerType ?? "text",
          score: data.score ?? 0,
          technicalAccuracy: data.technicalAccuracy ?? 0,
          relevance: data.relevance ?? 0,
          completeness: data.completeness ?? 0,
          communicationQuality: data.communicationQuality ?? 0,
          confidence: data.confidence ?? 0,
          feedback: data.feedback ?? "",
          strengths: data.strengths ?? [],
          weaknesses: data.weaknesses ?? [],
          suggestions: data.suggestions ?? [],
          suggestedAnswer: data.suggestedAnswer ?? "",
          status: data.status ?? "evaluated",
          submittedAt: data.submittedAt ?? now,
          createdAt: now,
          updatedAt: now,
        };
        s.answers.push(row);
        return { ...row };
      },
      findMany: async ({ where } = {}) => {
        const s = getState();
        return s.answers.filter((a) => matchWhere(a, where)).map((a) => ({ ...a }));
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.answers.length;
        s.answers = s.answers.filter((row) => !matchWhere(row, where));
        return { count: before - s.answers.length };
      },
    },
    creditTransaction: {
      create: async ({ data }) => {
        const s = getState();
        if (
          data.idempotencyKey &&
          s.creditTransactions.some((t) => t.idempotencyKey === data.idempotencyKey)
        ) {
          throw makeP2002("idempotency_key");
        }
        const row = {
          id: data.id || crypto.randomUUID(),
          userId: data.userId,
          interviewId: data.interviewId ?? null,
          referralId: data.referralId ?? null,
          amount: data.amount,
          transactionType: data.transactionType,
          description: data.description,
          idempotencyKey: data.idempotencyKey ?? null,
          createdAt: data.createdAt ?? new Date(),
        };
        s.creditTransactions.push(row);
        return { ...row };
      },
      findMany: async ({ where } = {}) => {
        const s = getState();
        return s.creditTransactions.filter((t) => matchWhere(t, where)).map((t) => ({ ...t }));
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.creditTransactions.length;
        s.creditTransactions = s.creditTransactions.filter((row) => !matchWhere(row, where));
        return { count: before - s.creditTransactions.length };
      },
    },
    referral: {
      create: async ({ data }) => {
        const s = getState();
        if (s.referrals.some((r) => r.referredUserId === data.referredUserId)) {
          throw makeP2002("referred_user_id");
        }
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          referrerUserId: data.referrerUserId,
          referredUserId: data.referredUserId,
          referralCodeUsed: data.referralCodeUsed,
          status: data.status || "completed",
          rewardCredits: data.rewardCredits ?? 200,
          registeredAt: data.registeredAt ?? now,
          rewardProcessedAt: data.rewardProcessedAt ?? now,
        };
        s.referrals.push(row);
        return { ...row };
      },
      findUnique: async ({ where, select } = {}) => {
        const s = getState();
        const row = s.referrals.find((r) => matchWhere(r, where)) || null;
        return applySelect(row, select);
      },
      findFirst: async ({ where, select } = {}) => {
        const s = getState();
        const row = s.referrals.find((r) => matchWhere(r, where)) || null;
        return applySelect(row, select);
      },
      findMany: async ({ where, orderBy, include } = {}) => {
        const s = getState();
        let rows = s.referrals.filter((r) => matchWhere(r, where)).map((r) => ({ ...r }));
        if (orderBy?.registeredAt === "desc") {
          rows.sort((a, b) => new Date(b.registeredAt) - new Date(a.registeredAt));
        }
        if (include?.referredUser) {
          rows = rows.map((r) => {
            const u = s.users.find((user) => user.id === r.referredUserId) || null;
            return {
              ...r,
              referredUser: u
                ? applySelect(u, include.referredUser.select)
                : null,
            };
          });
        }
        return rows;
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.referrals.length;
        s.referrals = s.referrals.filter((row) => !matchWhere(row, where));
        return { count: before - s.referrals.length };
      },
    },
    paymentTransaction: {
      create: async ({ data }) => {
        const s = getState();
        if (data.razorpayOrderId && s.payments.some((p) => p.razorpayOrderId === data.razorpayOrderId)) {
          throw makeP2002("razorpay_order_id");
        }
        if (
          data.razorpayPaymentId &&
          s.payments.some((p) => p.razorpayPaymentId === data.razorpayPaymentId)
        ) {
          throw makeP2002("razorpay_payment_id");
        }
        const now = new Date();
        const row = {
          id: data.id || crypto.randomUUID(),
          userId: data.userId,
          email: data.email ?? null,
          planId: data.planId,
          packName: data.packName ?? null,
          amountPaise: data.amountPaise,
          currency: data.currency || "INR",
          creditsToGrant: data.creditsToGrant,
          razorpayOrderId: data.razorpayOrderId ?? null,
          razorpayPaymentId: data.razorpayPaymentId ?? null,
          status: data.status || "created",
          errorCode: data.errorCode ?? null,
          failureReason: data.failureReason ?? null,
          creditedAt: data.creditedAt ?? null,
          lastEvent: data.lastEvent ?? null,
          eventMetadata: data.eventMetadata ?? {},
          createdAt: data.createdAt ?? now,
          updatedAt: now,
        };
        s.payments.push(row);
        return { ...row };
      },
      findUnique: async ({ where, select } = {}) => {
        const s = getState();
        const row = s.payments.find((p) => matchWhere(p, where)) || null;
        return applySelect(row, select);
      },
      findFirst: async ({ where, select } = {}) => {
        const s = getState();
        const row = s.payments.find((p) => matchWhere(p, where)) || null;
        return applySelect(row, select);
      },
      findMany: async ({ where, orderBy, take, include } = {}) => {
        const s = getState();
        let rows = s.payments.filter((p) => matchWhere(p, where)).map((p) => ({
          ...p,
          ...(include?.events
            ? { events: s.paymentEvents.filter((e) => e.paymentId === p.id) }
            : {}),
        }));
        if (orderBy?.createdAt === "desc") {
          rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        } else if (orderBy?.createdAt === "asc") {
          rows.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        }
        if (typeof take === "number") rows = rows.slice(0, take);
        return rows;
      },
      update: async ({ where, data }) => {
        const s = getState();
        const idx = s.payments.findIndex((p) => matchWhere(p, where));
        if (idx === -1) throw new Error("Payment not found");
        const next = { ...s.payments[idx], ...data, updatedAt: new Date() };
        if (
          next.razorpayPaymentId &&
          s.payments.some((p, i) => i !== idx && p.razorpayPaymentId === next.razorpayPaymentId)
        ) {
          throw makeP2002("razorpay_payment_id");
        }
        s.payments[idx] = next;
        return { ...next };
      },
      updateMany: async ({ where, data }) => {
        const s = getState();
        let count = 0;
        for (let i = 0; i < s.payments.length; i++) {
          if (matchWhere(s.payments[i], where)) {
            const next = { ...s.payments[i], ...data, updatedAt: new Date() };
            if (
              next.razorpayPaymentId &&
              s.payments.some((p, idx) => idx !== i && p.razorpayPaymentId === next.razorpayPaymentId)
            ) {
              throw makeP2002("razorpay_payment_id");
            }
            s.payments[i] = next;
            count += 1;
          }
        }
        return { count };
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.payments.length;
        s.payments = s.payments.filter((row) => !matchWhere(row, where));
        return { count: before - s.payments.length };
      },
    },
    paymentEvent: {
      findUnique: async ({ where } = {}) => {
        const s = getState();
        return s.paymentEvents.find((e) => matchWhere(e, where)) || null;
      },
      create: async ({ data }) => {
        const s = getState();
        if (data.webhookEventId && s.paymentEvents.some((e) => e.webhookEventId === data.webhookEventId)) {
          throw makeP2002("webhook_event_id");
        }
        const row = {
          id: data.id || crypto.randomUUID(),
          paymentId: data.paymentId ?? null,
          userId: data.userId,
          eventName: data.eventName,
          packId: data.packId,
          packName: data.packName,
          amountInr: data.amountInr,
          amountPaise: data.amountPaise,
          currency: data.currency || "INR",
          creditsAdded: data.creditsAdded ?? 0,
          razorpayOrderId: data.razorpayOrderId ?? null,
          razorpayPaymentId: data.razorpayPaymentId ?? null,
          status: data.status,
          errorCode: data.errorCode ?? null,
          errorReason: data.errorReason ?? null,
          webhookEventId: data.webhookEventId ?? null,
          createdAt: data.createdAt ?? new Date(),
        };
        s.paymentEvents.push(row);
        return { ...row };
      },
      findMany: async ({ where, orderBy } = {}) => {
        const s = getState();
        const rows = s.paymentEvents.filter((e) => matchWhere(e, where)).map((e) => ({ ...e }));
        if (orderBy?.createdAt === "desc") {
          rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        }
        return rows;
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.paymentEvents.length;
        s.paymentEvents = s.paymentEvents.filter((row) => !matchWhere(row, where));
        return { count: before - s.paymentEvents.length };
      },
    },
    refreshToken: {
      create: async ({ data }) => {
        const s = getState();
        if (s.refreshTokens.some((t) => t.tokenHash === data.tokenHash)) {
          throw makeP2002("token_hash");
        }
        const row = {
          id: data.id || crypto.randomUUID(),
          userId: data.userId,
          tokenHash: data.tokenHash,
          expiresAt: data.expiresAt,
          revokedAt: data.revokedAt ?? null,
          createdAt: data.createdAt ?? new Date(),
        };
        s.refreshTokens.push(row);
        return { ...row };
      },
      findUnique: async ({ where, include } = {}) => {
        const s = getState();
        const row = s.refreshTokens.find((t) => matchWhere(t, where)) || null;
        if (!row) return null;
        const copy = { ...row };
        if (include?.user) {
          copy.user = s.users.find((u) => u.id === row.userId) || null;
        }
        return copy;
      },
      findMany: async ({ where } = {}) => {
        const s = getState();
        return s.refreshTokens.filter((t) => matchWhere(t, where)).map((t) => ({ ...t }));
      },
      updateMany: async ({ where, data }) => {
        const s = getState();
        let count = 0;
        for (let i = 0; i < s.refreshTokens.length; i++) {
          if (matchWhere(s.refreshTokens[i], where)) {
            s.refreshTokens[i] = { ...s.refreshTokens[i], ...data };
            count += 1;
          }
        }
        return { count };
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.refreshTokens.length;
        s.refreshTokens = s.refreshTokens.filter((row) => !matchWhere(row, where));
        return { count: before - s.refreshTokens.length };
      },
    },
    adminAuditLog: {
      create: async ({ data }) => {
        const s = getState();
        const row = {
          id: data.id || crypto.randomUUID(),
          adminId: data.adminId,
          targetUserId: data.targetUserId ?? null,
          action: data.action,
          delta: data.delta ?? null,
          reason: data.reason ?? null,
          metadata: data.metadata ?? {},
          createdAt: data.createdAt ?? new Date(),
        };
        s.adminAuditLogs.push(row);
        return { ...row };
      },
      findMany: async ({ where, orderBy, include, skip = 0, take } = {}) => {
        const s = getState();
        let rows = s.adminAuditLogs.filter((l) => matchWhere(l, where));
        if (orderBy?.createdAt === "desc") {
          rows = [...rows].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        }
        rows = rows.slice(skip, take !== undefined ? skip + take : undefined);
        return rows.map((l) => {
          const copy = { ...l };
          if (include?.admin) {
            const adminUser = s.users.find((u) => u.id === l.adminId) || null;
            copy.admin = adminUser ? applySelect(adminUser, include.admin.select) : null;
          }
          if (include?.targetUser) {
            const target = l.targetUserId
              ? s.users.find((u) => u.id === l.targetUserId) || null
              : null;
            copy.targetUser = target ? applySelect(target, include.targetUser.select) : null;
          }
          return copy;
        });
      },
      count: async ({ where } = {}) => {
        const s = getState();
        return s.adminAuditLogs.filter((l) => matchWhere(l, where)).length;
      },
      deleteMany: async ({ where } = {}) => {
        const s = getState();
        const before = s.adminAuditLogs.length;
        s.adminAuditLogs = s.adminAuditLogs.filter((row) => !matchWhere(row, where));
        return { count: before - s.adminAuditLogs.length };
      },
    },
  });

  const root = buildClient(() => state);

  root.$transaction = async (fn) => {
    const snapshot = cloneState(state);
    const tx = buildClient(() => state);
    try {
      return await fn(tx);
    } catch (err) {
      state = snapshot;
      throw err;
    }
  };

  root.$connect = async () => {};
  root.$disconnect = async () => {};
  root.$queryRaw = async () => {
    if (!healthOk) throw new Error("Database connection lost");
    return [{ "?column?": 1 }];
  };

  root.__reset = () => {
    state = {
      users: [],
      resumes: [],
      interviews: [],
      questions: [],
      answers: [],
      creditTransactions: [],
      referrals: [],
      payments: [],
      paymentEvents: [],
      refreshTokens: [],
      adminAuditLogs: [],
    };
    healthOk = true;
  };
  root.__setHealth = (ok) => {
    healthOk = ok;
  };

  return root;
}

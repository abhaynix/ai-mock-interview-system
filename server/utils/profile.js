export const MAX_PROFILE_TEXT_LENGTH = 100;
export const MAX_PROFILE_LIST_ITEMS = 15;
export const MAX_PROFILE_EDUCATION_LENGTH = 200;
export const MAX_PROFILE_SUMMARY_LENGTH = 1500;
export const MAX_RESUME_EXTRACT_TEXT_LENGTH = 100000;

export function cleanProfileText(value, maxLen = MAX_PROFILE_TEXT_LENGTH) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

export function cleanProfileList(
  value,
  maxItems = MAX_PROFILE_LIST_ITEMS,
  maxLen = MAX_PROFILE_TEXT_LENGTH,
) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, maxLen);
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function serializeProfile(user) {
  return {
    targetRole: typeof user?.profileTargetRole === "string" ? user.profileTargetRole : "",
    experienceLevel:
      typeof user?.profileExperienceLevel === "string" ? user.profileExperienceLevel : "",
    skills: Array.isArray(user?.profileSkills) ? user.profileSkills : [],
    projects: Array.isArray(user?.profileProjects) ? user.profileProjects : [],
    education: typeof user?.profileEducation === "string" ? user.profileEducation : "",
    resumeSummary:
      typeof user?.profileResumeSummary === "string" ? user.profileResumeSummary : "",
    resumeUpdatedAt: user?.profileResumeUpdatedAt ?? null,
  };
}

export function computeProfileCompleteness(profile) {
  if (!profile || typeof profile !== "object") return 0;
  let score = 0;
  if (typeof profile.targetRole === "string" && profile.targetRole.trim()) score += 20;
  if (typeof profile.experienceLevel === "string" && profile.experienceLevel.trim()) score += 20;
  if (Array.isArray(profile.skills) && profile.skills.length > 0) score += 20;
  if (Array.isArray(profile.projects) && profile.projects.length > 0) score += 15;
  if (typeof profile.education === "string" && profile.education.trim()) score += 10;
  if (typeof profile.resumeSummary === "string" && profile.resumeSummary.trim()) score += 15;
  return Math.min(100, score);
}

// Validates the optional profile fields of an update request. Returns the
// 400 error message for the first invalid field, or null when all are valid.
export function validateProfileInput({
  targetRole,
  experienceLevel,
  skills,
  projects,
  education,
  resumeSummary,
}) {
  const isBadText = (value, max) =>
    value !== undefined && (typeof value !== "string" || value.trim().length > max);
  const isBadList = (value) =>
    value !== undefined &&
    (!Array.isArray(value) ||
      value.length > MAX_PROFILE_LIST_ITEMS ||
      value.some((v) => typeof v !== "string" || v.trim().length > MAX_PROFILE_TEXT_LENGTH));

  if (isBadText(targetRole, MAX_PROFILE_TEXT_LENGTH)) {
    return `Target role must be a string under ${MAX_PROFILE_TEXT_LENGTH} characters.`;
  }
  if (isBadText(experienceLevel, MAX_PROFILE_TEXT_LENGTH)) {
    return `Experience level must be a string under ${MAX_PROFILE_TEXT_LENGTH} characters.`;
  }
  if (isBadList(skills)) {
    return `Skills must be an array of up to ${MAX_PROFILE_LIST_ITEMS} strings (max ${MAX_PROFILE_TEXT_LENGTH} chars each).`;
  }
  if (isBadList(projects)) {
    return `Projects must be an array of up to ${MAX_PROFILE_LIST_ITEMS} strings (max ${MAX_PROFILE_TEXT_LENGTH} chars each).`;
  }
  if (isBadText(education, MAX_PROFILE_EDUCATION_LENGTH)) {
    return `Education must be a string under ${MAX_PROFILE_EDUCATION_LENGTH} characters.`;
  }
  if (isBadText(resumeSummary, MAX_PROFILE_SUMMARY_LENGTH)) {
    return `Resume summary must be a string under ${MAX_PROFILE_SUMMARY_LENGTH} characters.`;
  }
  return null;
}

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

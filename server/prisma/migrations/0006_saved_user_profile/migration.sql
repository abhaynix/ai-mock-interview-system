-- AlterTable
ALTER TABLE "users"
ADD COLUMN "profile_target_role" TEXT,
ADD COLUMN "profile_experience_level" TEXT,
ADD COLUMN "profile_skills" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "profile_projects" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "profile_education" TEXT,
ADD COLUMN "profile_resume_summary" TEXT,
ADD COLUMN "profile_resume_updated_at" TIMESTAMPTZ(6);

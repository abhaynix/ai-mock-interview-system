# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Software and tech candidates preparing for job interviews, working through realistic practice sessions on desktop or mobile web before real technical, HR, or system design rounds.

## Product Purpose
InterviewIQ.AI helps candidates practice interviews end to end: configuring a target role, experience level, and interview category, optionally uploading a PDF resume for tailored questions, completing a timed text or voice interview, and reviewing per-question and aggregate performance reports.

## Positioning
Combines resume-tailored AI question generation, timed voice and text interview simulation (with browser speech synthesis and speech recognition), and structured per-question plus overall scoring in a single self-serve flow.

## Operating Context
- Web application accessed during focused interview prep sessions.
- Supports both voice-enabled sessions (microphone + speaker) and text-only responses.
- Uses a credit-based model with Google Sign-In and optional Razorpay credit pack purchases.

## Capabilities and Constraints
- **Core flow:** Home (`/`) → Auth (`/auth`) → 3-step Interview (`/interview`: Setup → Live Interview → Performance Report), plus Dashboard (`/dashboard`), Interview History, Profile, Account Settings, Connect, and legal policy pages.
- **Technical stack:** React 19, Vite, Tailwind CSS v4, Redux Toolkit, React Router 7 frontend; Express, Neon Serverless PostgreSQL (Prisma), Firebase Auth, Google Gemini, Multer/`pdfjs-dist`, and Razorpay backend.
- **Constraints:** Preserve the existing interview flow (role/experience/category setup, PDF resume upload, timed Q&A, report generation) and credit/auth flows.

## Brand Commitments
- **Product name:** InterviewIQ.AI
- **Scope:** Keep the existing InterviewIQ.AI identity and core interview/credit workflows intact.

## Evidence on Hand
- Implemented frontend pages and components in `client/src/pages/` and `client/src/components/` (`Home.jsx`, `Dashboard.jsx`, `InterviewPage.jsx`, `Step1SetUp.jsx`, `Step2Interview.jsx`, `Step3Report.jsx`, `InterviewHistory.jsx`, `Profile.jsx`, `AccountSettings.jsx`, `BuyCreditsModal.jsx`).
- Do not fabricate user testimonials, placement statistics, or company logos.

## Product Principles
1. **Clarity under pressure:** Keep interview setup, timers, and voice/text controls unmistakable so candidates can focus on their answers.
2. **Tailored over generic:** Ground questions and feedback in the candidate's target role, experience, and uploaded resume.
3. **Actionable feedback:** Pair overall scores with clear per-question breakdowns candidates can act on immediately.
4. **Accessible participation:** Support both voice and text workflows cleanly without locking candidates into a single input mode.

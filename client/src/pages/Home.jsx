import React, { useState } from "react";
import { useSelector } from "react-redux";
import { motion } from "motion/react";
import {
  BsRobot,
  BsMic,
  BsClock,
} from "react-icons/bs";
import AuthModel from "../components/AuthModel";
import { useNavigate } from "react-router-dom";
import evalImg from "../assets/ai-ans.png";
import resumeImg from "../assets/resume.png";
import pdfImg from "../assets/pdf.png";
import analyticsImg from "../assets/history.png";
import hrImg from "../assets/HR.png";
import techImg from "../assets/tech.png";
import confidenceImg from "../assets/confi.png";
import creditImg from "../assets/credit.png";
function Home() {
  const { userData } = useSelector((state) => state.user);
  const [showAuth, setShowAuth] = useState(false);
  const navigate = useNavigate();

  const steps = [
    {
      icon: <BsRobot size={20} />,
      step: "1. Choose Role",
      title: "Configure your session",
      description: "Pick a target role, experience level, and interview mode, or upload your PDF resume."
    },
    {
      icon: <BsMic size={20} />,
      step: "2. Answer Questions",
      title: "Practice with voice or text",
      description: "Respond to tailored AI questions under a realistic timer with instant evaluation."
    },
    {
      icon: <BsClock size={20} />,
      step: "3. Track Progress",
      title: "Review your report",
      description: "Inspect per-question scores, strengths, and areas to improve, or export a PDF."
    }
  ];

  const capabilities = [
    {
      img: evalImg,
      title: "AI Evaluation",
      description:
        "Smart AI analyzes every response and provides structured feedback, scoring, and coaching."
    },
    {
      img: resumeImg,
      title: "Resume Analysis",
      description:
        "Extract your target role, skills, and projects from a PDF resume to tailor interview questions."
    },
    {
      img: pdfImg,
      title: "PDF Export",
      description:
        "Download formatted PDF reports with interview scores, answers, and recommendations."
    },
    {
      img: analyticsImg,
      title: "Performance Analytics",
      description:
        "Track completed sessions, average scores, and progress over time from your dashboard."
    }
  ];

  const modes = [
    {
      img: hrImg,
      title: "Behavioral (HR) Mode",
      description:
        "Practice behavioral and situational questions with structured AI feedback and clear improvement tips."
    },
    {
      img: techImg,
      title: "Technical Interview Mode",
      description:
        "Tackle role-specific technical questions covering coding concepts, problem-solving, and architecture."
    },
    {
      img: confidenceImg,
      title: "Voice & Delivery Coaching",
      description:
        "Answer aloud with speech recognition or type your response, and get feedback on clarity and completeness."
    },
    {
      img: creditImg,
      title: "Flexible Credit Packs",
      description:
        "Start with free credits and top up anytime with one-time credit packs—50 credits per interview session."
    }
  ];

  return (
    <div className="min-h-screen bg-[#f3f3f3] dark:bg-gray-950 flex flex-col overflow-x-hidden">
      <div className="flex-1 px-6 py-16 md:py-20">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-24 md:mb-28">
            <motion.h1
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="text-4xl md:text-6xl font-semibold leading-tight text-gray-900 dark:text-gray-100 max-w-4xl mx-auto"
            >
              Practice Interviews with{" "}
              <span className="relative inline-block">
                <span className="bg-green-100 dark:bg-emerald-900/40 text-green-700 dark:text-emerald-400 px-5 py-1 rounded-full">
                  AI Intelligence
                </span>
              </span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8 }}
              className="text-gray-600 dark:text-gray-400 mt-6 max-w-2xl mx-auto text-lg leading-relaxed"
            >
              Role-based mock interviews with AI-generated questions, real-time feedback,
              and performance tracking to help you ace your next interview.
            </motion.p>

            <div className="flex flex-wrap justify-center gap-4 mt-10">
              <motion.button
                type="button"
                onClick={() => {
                  if (!userData) {
                    setShowAuth(true);
                    return;
                  }
                  navigate("/interview");
                }}
                whileHover={{ opacity: 0.9, scale: 1.03 }}
                whileTap={{ opacity: 1, scale: 0.98 }}
                className="bg-black dark:bg-emerald-600 text-white px-10 py-3 rounded-full hover:opacity-90 transition shadow-md cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-950"
              >
                Start Interview
              </motion.button>
              <motion.button
                type="button"
                onClick={() => {
                  if (!userData) {
                    setShowAuth(true);
                    return;
                  }
                  navigate("/history");
                }}
                whileHover={{ opacity: 0.9, scale: 1.03 }}
                whileTap={{ opacity: 1, scale: 0.98 }}
                className="border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 px-10 py-3 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-950"
              >
                View History
              </motion.button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-24">
            {steps.map((item, index) => (
              <div
                key={index}
                className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 p-7 shadow-xs"
              >
                <div className="flex items-center gap-3 mb-4">
                  <div className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                    {item.icon}
                  </div>
                  <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold tracking-wide uppercase">
                    {item.step}
                  </span>
                </div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">{item.title}</h3>
                <p className="text-gray-600 dark:text-gray-400 text-sm leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>

          <div className="mb-24">
            <h2 className="text-3xl md:text-4xl font-semibold text-center text-gray-900 dark:text-gray-100 mb-12">
              Advanced AI{" "}
              <span className="text-green-600 dark:text-emerald-400">Capabilities</span>
            </h2>
            <div className="grid md:grid-cols-2 gap-8">
              {capabilities.map((item, index) => (
                <div
                  className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-6 sm:p-8 shadow-xs"
                  key={index}
                >
                  <div className="flex flex-col md:flex-row items-center gap-6">
                    <div className="w-full md:w-1/2 flex justify-center">
                      {/* PERFORMANCE OPTIMIZATION: Use native loading="lazy" for below-the-fold images to prevent fetching heavy assets (~1.3MB) on initial render, improving FCP and TTI. */}
                      <img
                        src={item.img}
                        alt={item.title}
                        loading="lazy"
                        className="w-full h-auto object-contain max-h-56"
                      />
                    </div>
                    <div className="w-full md:w-1/2">
                      <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-2.5 text-xl">
                        {item.title}
                      </h3>
                      <p className="text-gray-600 dark:text-gray-400 text-sm leading-relaxed">{item.description}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mb-16">
            <h2 className="text-3xl md:text-4xl font-semibold text-center text-gray-900 dark:text-gray-100 mb-12">
              Multiple Interview{" "}
              <span className="text-green-600 dark:text-emerald-400">Modes</span>
            </h2>
            <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl divide-y divide-gray-200 dark:divide-gray-800 shadow-xs">
              {modes.map((item, index) => (
                <div
                  className="flex flex-col sm:flex-row items-center gap-6 p-6 sm:p-8"
                  key={index}
                >
                  <div className="w-full sm:w-40 shrink-0 flex justify-center">
                    {/* PERFORMANCE OPTIMIZATION: Use native loading="lazy" for below-the-fold images to prevent fetching heavy assets (~1.3MB) on initial render, improving FCP and TTI. */}
                    <img
                      src={item.img}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-auto object-contain max-h-28"
                    />
                  </div>
                  <div className="flex-1 text-center sm:text-left">
                    <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-2 text-lg">{item.title}</h3>
                    <p className="text-gray-600 dark:text-gray-400 text-sm leading-relaxed max-w-2xl">{item.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {showAuth && <AuthModel onClose={() => setShowAuth(false)} />}
        </div>
      </div>
    </div>
  );
}

export default Home;


import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Coins,
  Gift,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Terminal,
  User,
  X,
} from "lucide-react";

import api from "../api";
import { appConfig } from "../config";
import { selectUser, setUserData } from "../redux/userSlice";
import { isAdminUser } from "../utils/adminFormat";
import AuthModel from "./AuthModel";
import BuyCreditsModal from "./BuyCreditsModal";

import { ThemeToggle } from "@/components/theme-switcher";
import { SoundToggle } from "@/components/sound-toggle";
import { Button } from "@/components/ui/button";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/interview", label: "Interview" },
  { to: "/history", label: "History" },
];

function NavBar() {
  const userData = useSelector(selectUser);
  const isAdmin = isAdminUser(userData);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();

  const [showAuth, setShowAuth] = useState(false);
  const [showBuyCredits, setShowBuyCredits] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = isAdmin
    ? [...NAV_ITEMS, { to: "/admin", label: "Admin Panel" }]
    : NAV_ITEMS;

  const handleLogout = async () => {
    try {
      await api.post("/api/auth/logout");
    } catch (error) {
      console.error("Error during logout:", error);
    } finally {
      sessionStorage.removeItem("activeInterviewId");
      dispatch(setUserData(null));
      setCreditsOpen(false);
      setMobileMenuOpen(false);
      navigate("/auth");
    }
  };

  const handleNavigation = (path) => {
    if (path === "/interview") {
      sessionStorage.removeItem("activeInterviewId");
    }

    setMobileMenuOpen(false);
  };

  const navLinkClass = (path) =>
    `inline-flex h-8 items-center rounded-[var(--radius-xs)] px-2.5 text-[13px] font-medium tracking-normal transition-colors ${
      location.pathname === path
        ? "bg-[var(--surface-grouped)] text-foreground"
        : "text-muted-foreground hover:bg-[var(--surface-grouped)]/60 hover:text-foreground"
    }`;

  return (
    <header className="glass-surface sticky top-0 z-40 border-b border-border">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">

        {/* Brand and Desktop Navigation */}
        <div className="flex items-center gap-6">
          <Link
            to="/"
            aria-label={`${appConfig.brandName} — Go to home page`}
            className="flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-[var(--radius-sm)]"
          >
            <span className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] bg-foreground text-background shadow-[var(--shadow-sm)]">
              <Terminal className="size-4" aria-hidden="true" />
            </span>

            <span className="font-heading text-base font-semibold tracking-[-0.015em] text-foreground">
              {appConfig.brandName}
            </span>
          </Link>

          {userData && (
            <nav
              aria-label="Primary"
              className="hidden items-center gap-5 md:flex"
            >
              {navItems.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={
                    location.pathname === item.to ? "page" : undefined
                  }
                  onClick={() => handleNavigation(item.to)}
                  className={navLinkClass(item.to)}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          )}
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          <SoundToggle className="mr-1 hidden lg:inline-flex" />
          <ThemeToggle />

          {userData ? (
            <>
              {/* Credits */}
              <Popover
                open={creditsOpen}
                onOpenChange={setCreditsOpen}
              >
                <PopoverTrigger
                  render={
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Credits: ${userData?.credits ?? 0}. View details`}
                      className="font-mono tabular-nums"
                    />
                  }
                >
                  <Coins
                    className="size-3.5 text-primary"
                    aria-hidden="true"
                  />
                  <span>{userData?.credits ?? 0}</span>
                </PopoverTrigger>

                <PopoverContent
                  align="end"
                  className="w-72 space-y-4 p-4"
                >
                  <div className="space-y-3">
                    <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                      Available credits
                    </p>

                    <div>
                      <p className="font-mono text-2xl font-semibold leading-none tabular-nums text-foreground">
                        {userData?.credits ?? 0}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Credits available
                      </p>
                    </div>

                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Each AI mock interview session uses 50 credits.
                    </p>
                  </div>

                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => {
                        setCreditsOpen(false);
                        navigate("/dashboard");
                      }}
                    >
                      Open Dashboard
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      onClick={() => {
                        setCreditsOpen(false);
                        setShowBuyCredits(true);
                      }}
                    >
                      Buy Credits
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>

              {/* User Account Menu */}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`User menu for ${userData?.name || "user"}`}
                      className="flex size-9 items-center justify-center rounded-full ring-1 ring-border transition hover:ring-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  }
                >
                  <Avatar className="size-9">
                    {userData?.picture ? (
                      <AvatarImage
                        src={userData.picture}
                        alt={userData?.name || ""}
                      />
                    ) : null}

                    <AvatarFallback className="bg-foreground text-xs font-semibold text-background">
                      {userData?.name
                        ? userData.name.slice(0, 1).toUpperCase()
                        : "U"}
                    </AvatarFallback>
                  </Avatar>
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="truncate font-sans text-xs font-semibold normal-case tracking-normal text-foreground">
                      {userData?.name || "Candidate"}
                    </DropdownMenuLabel>

                    <DropdownMenuSeparator />

                    <DropdownMenuItem onClick={() => navigate("/profile")}>
                      <User className="size-3.5" aria-hidden="true" />
                      Profile
                    </DropdownMenuItem>

                    <DropdownMenuItem onClick={() => navigate("/settings")}>
                      <Settings className="size-3.5" aria-hidden="true" />
                      Account settings
                    </DropdownMenuItem>

                    <DropdownMenuItem onClick={() => navigate("/referrals")}>
                      <Gift className="size-3.5" aria-hidden="true" />
                      Referrals
                    </DropdownMenuItem>

                    {isAdmin && (
                      <DropdownMenuItem onClick={() => navigate("/admin")}>
                        <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                        Admin Panel
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuGroup>

                  <DropdownMenuSeparator />

                  <DropdownMenuItem
                    onClick={handleLogout}
                    className="text-destructive focus:text-destructive"
                  >
                    <LogOut className="size-3.5" aria-hidden="true" />
                    Logout
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Mobile Menu Toggle */}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={
                  mobileMenuOpen
                    ? "Close navigation menu"
                    : "Open navigation menu"
                }
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="md:hidden"
              >
                {mobileMenuOpen ? (
                  <X className="size-4" />
                ) : (
                  <Menu className="size-4" />
                )}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={() => setShowAuth(true)}
            >
              Sign in
            </Button>
          )}
        </div>
      </div>

      {/* Mobile Navigation */}
      {userData && mobileMenuOpen && (
        <div className="border-t border-border bg-card px-4 py-4 md:hidden">
          <nav
            aria-label="Mobile navigation"
            className="flex flex-col gap-1"
          >
            {navItems.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                aria-current={
                  location.pathname === item.to ? "page" : undefined
                }
                onClick={() => handleNavigation(item.to)}
                className={`px-3 py-2.5 text-xs font-semibold tracking-widest uppercase transition-colors ${
                  location.pathname === item.to
                    ? "border-l-2 border-primary bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
            <SoundToggle />

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setMobileMenuOpen(false);
                setShowBuyCredits(true);
              }}
            >
              Buy credits
            </Button>
          </div>
        </div>
      )}

      {/* Modals */}
      {showAuth && (
        <AuthModel onClose={() => setShowAuth(false)} />
      )}

      {showBuyCredits && (
        <BuyCreditsModal onClose={() => setShowBuyCredits(false)} />
      )}
    </header>
  );
}

export default NavBar;
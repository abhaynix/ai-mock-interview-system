import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Coins, LogOut, Menu, Settings, Terminal, User, X } from "lucide-react";
import api from "../api";
import { appConfig } from "../config";
import { selectUser, setUserData } from "../redux/userSlice";
import AuthModel from "./AuthModel";
import BuyCreditsModal from "./BuyCreditsModal";
import { ThemeToggle } from "@/components/theme-switcher";
import { SoundToggle } from "@/components/sound-toggle";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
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
  const [showAuth, setShowAuth] = useState(false);
  const [showBuyCredits, setShowBuyCredits] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();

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

  const navLinkClass = (path) =>
    `inline-flex h-9 items-center border-b-2 px-1 text-xs font-semibold tracking-widest uppercase transition-colors ${
      location.pathname === path
        ? "border-primary text-foreground"
        : "border-transparent text-muted-foreground hover:text-foreground"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-xs">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            to="/"
            aria-label={`${appConfig.brandName} — Go to home page`}
            className="flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-8 items-center justify-center bg-foreground text-background">
              <Terminal className="size-4" aria-hidden="true" />
            </span>
            <span className="font-montserrat text-base font-bold tracking-tight text-foreground">
              {appConfig.brandName}
            </span>
          </Link>

          {userData && (
            <nav aria-label="Primary" className="hidden md:flex items-center gap-5">
              {NAV_ITEMS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => {
                    if (item.to === "/interview") {
                      sessionStorage.removeItem("activeInterviewId");
                    }
                  }}
                  className={navLinkClass(item.to)}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <SoundToggle className="hidden lg:inline-flex mr-1" />
          <ThemeToggle />

          {userData ? (
            <>
              <Popover open={creditsOpen} onOpenChange={setCreditsOpen}>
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
                  <Coins className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{userData?.credits ?? 0}</span>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-68 space-y-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold tracking-wider text-foreground uppercase">
                      Available credits:{" "}
                      <span className="font-mono tabular-nums text-primary">
                        {userData?.credits ?? 0}
                      </span>
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Each AI mock interview session uses 50 credits. Top up anytime with a one-time pack.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      onClick={() => {
                        setCreditsOpen(false);
                        setShowBuyCredits(true);
                      }}
                    >
                      Buy credits
                    </Button>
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
                      Open dashboard
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowBuyCredits(true)}
                className="hidden sm:inline-flex"
              >
                Buy credits
              </Button>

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
                    <AvatarImage src={userData?.picture || ""} alt={userData?.name || ""} />
                    <AvatarFallback className="bg-foreground text-xs font-semibold text-background">
                      {userData?.name ? userData.name.slice(0, 1).toUpperCase() : "U"}
                    </AvatarFallback>
                  </Avatar>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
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

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="md:hidden"
              >
                {mobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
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

      {userData && mobileMenuOpen && (
        <div className="border-t border-border bg-card px-4 py-4 md:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => {
                  if (item.to === "/interview") {
                    sessionStorage.removeItem("activeInterviewId");
                  }
                  setMobileMenuOpen(false);
                }}
                className={`px-3 py-2.5 text-xs font-semibold tracking-widest uppercase transition-colors ${
                  location.pathname === item.to
                    ? "bg-muted text-foreground border-l-2 border-primary"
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

      {showAuth && <AuthModel onClose={() => setShowAuth(false)} />}
      {showBuyCredits && <BuyCreditsModal onClose={() => setShowBuyCredits(false)} />}
    </header>
  );
}

export default NavBar;

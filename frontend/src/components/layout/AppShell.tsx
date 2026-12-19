import { useLayoutEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { ChevronsUpDown, LogOut, Menu, X } from "lucide-react";

import { ParselMark } from "@/components/brand/ParselMark";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { prefetchDashboardOverview } from "@/lib/dashboardQuery";
import { initialsFromProfile } from "@/lib/profile";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "./ThemeToggle";

type ShellNavItem = {
  to: string;
  label: string;
  icon: React.ReactNode;
};

const ICON_CLASS = "h-[18px] w-[18px] shrink-0";

function HomeIcon() {
  return (
    <svg className={ICON_CLASS} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 4h7v7H4V4zm9 0h7v7h-7V4zM4 13h7v7H4v-7zm9 0h7v7h-7v-7z" />
    </svg>
  );
}

function LedgerIcon() {
  return (
    <svg className={ICON_CLASS} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 4h12v16H6V4z" />
      <path strokeLinecap="round" d="M9 8h6M9 12h6M9 16h4" />
    </svg>
  );
}

function ImportIcon() {
  return (
    <svg className={ICON_CLASS} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V6m0 0l-3.5 3.5M12 6l3.5 3.5" />
      <path strokeLinecap="round" d="M5 18h14" />
    </svg>
  );
}

function SettingsIcon(): JSX.Element {
  return (
    <svg className={ICON_CLASS} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path strokeLinecap="round" d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <path strokeLinejoin="round" d="M13 5h4v4h-4V5zM7 15h4v4H7v-4z" />
    </svg>
  );
}

const NAV_ITEMS: ShellNavItem[] = [
  { to: "/overview", label: "Home", icon: <HomeIcon /> },
  { to: "/ledger/search", label: "Ledger", icon: <LedgerIcon /> },
  { to: "/ledger/add", label: "Import Data", icon: <ImportIcon /> },
  {
    to: "/chat",
    label: "Ask Parsel",
    icon: <ParselMark fit="fitted" strokeWidth={1.25} className="h-[13px] w-[15px]" />,
  },
];

function NavUser({
  side,
  open,
  onOpenChange,
}: {
  side: "top" | "right";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { username, email, firstName, lastName, logout } = useAuth();
  const navigate = useNavigate();
  const primaryLabel = firstName?.trim() || username || email || "Signed in";
  const secondaryLabel = email ?? username ?? "";
  const initials = initialsFromProfile(firstName, lastName, username ?? email);
  const fullName = [firstName, lastName].filter(Boolean).join(" ") || primaryLabel;

  function handleLogout() {
    logout();
    navigate("/", { replace: true });
  }

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Account menu, ${primaryLabel}`}
          className="press flex w-full items-center gap-2.5 rounded-none border border-parsel-border bg-parsel-soft p-2.5 text-left [--press:0.98] hover:bg-parsel-surface focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-parsel-primary"
        >
          <Avatar className="h-8 w-8 rounded-none" aria-hidden>
            <AvatarFallback className="rounded-none bg-parsel-avatar-bg text-xs font-semibold text-parsel-secondary">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium leading-tight" title={primaryLabel}>
              {primaryLabel}
            </p>
            {secondaryLabel ? (
              <p className="truncate text-xs leading-tight text-parsel-muted" title={secondaryLabel}>
                {secondaryLabel}
              </p>
            ) : null}
          </div>
          <ChevronsUpDown className="size-4 shrink-0 text-parsel-muted" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={side}
        align="end"
        sideOffset={8}
        className="w-56 min-w-[13.5rem]"
      >
        <DropdownMenuLabel className="font-normal normal-case tracking-normal text-parsel-text">
          <div className="flex items-center gap-2.5 py-0.5">
            <Avatar className="h-8 w-8 rounded-none">
              <AvatarFallback className="rounded-none bg-parsel-avatar-bg text-xs font-semibold text-parsel-secondary">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{fullName}</p>
              {email ? <p className="truncate text-xs text-parsel-muted">{email}</p> : null}
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-parsel-danger-text focus:bg-parsel-danger-bg focus:text-parsel-danger-text"
          onSelect={handleLogout}
        >
          <LogOut />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// min-h-11 gives 44px tap targets in the phone menu; the desktop rail keeps its compact rows.
// The active fill is the sliding indicator in ShellNav, so the link itself stays transparent.
function navLinkClass({ isActive }: { isActive: boolean }): string {
  return `press relative z-10 flex min-h-11 items-center gap-2.5 rounded-none px-2.5 py-2 text-sm font-medium [--press:0.98] md:min-h-0 ${
    isActive ? "text-parsel-nav-active-text" : "text-parsel-muted hover:bg-parsel-soft hover:text-parsel-text"
  }`;
}

/** One ink block slides to the active link (240ms), so the rail reads as a single indicator moving. */
function useNavIndicator(pathname: string) {
  const containerRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const placedRef = useRef(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const indicator = indicatorRef.current;
    if (!container || !indicator) return;
    const place = (): void => {
      const active = container.querySelector<HTMLElement>('a[aria-current="page"]');
      indicator.style.opacity = active ? "1" : "0";
      if (!active) return;
      // The first placement jumps there; later route changes slide.
      indicator.style.transition = placedRef.current ? "" : "none";
      indicator.style.transform = `translateY(${active.offsetTop}px)`;
      indicator.style.height = `${active.offsetHeight}px`;
      placedRef.current = true;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(container);
    return () => observer.disconnect();
  }, [pathname]);

  return { containerRef, indicatorRef };
}

function ShellNav({ onNavigate, account }: { onNavigate?: () => void; account: React.ReactNode }): JSX.Element {
  const { pathname } = useLocation();
  const { containerRef, indicatorRef } = useNavIndicator(pathname);
  return (
    <div ref={containerRef} className="relative flex min-h-0 w-full flex-1 flex-col">
      <span
        ref={indicatorRef}
        aria-hidden="true"
        className="absolute inset-x-0 top-0 bg-parsel-nav-active-bg opacity-0 transition-transform duration-[240ms] ease-[cubic-bezier(0.77,0,0.175,1)] motion-reduce:transition-none"
      />
      <nav aria-label="Main" className="space-y-0.5">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            onMouseEnter={item.to === "/overview" ? () => void prefetchDashboardOverview() : undefined}
            className={navLinkClass}
          >
            {item.icon}
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto">
        <NavLink to="/settings" onClick={onNavigate} className={navLinkClass}>
          <SettingsIcon />
          <span>Settings</span>
        </NavLink>
        <div className="mt-3 border-t border-parsel-border pt-3">
          {account}
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  // Chat is a full-bleed main pane; other Operate screens keep canvas gutters.
  const flushMain = pathname === "/chat";

  return (
    <div className="flex h-dvh w-full flex-col bg-parsel-bg text-parsel-text">
      <header className="flex w-full shrink-0 items-center justify-between gap-3 border-b border-parsel-border px-4 py-2">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[0.08em] uppercase text-parsel-primary md:text-[28px]">
            Parsel
          </h1>
          <p className="hidden text-xs text-parsel-muted md:block">Your personal finance tracker</p>
        </div>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Drawer open={menuOpen} onOpenChange={setMenuOpen}>
            <DrawerTrigger asChild>
              <Button variant="outline" size="icon" className="h-11 w-11 md:hidden" aria-label="Open menu" aria-expanded={menuOpen}>
                <Menu className="!size-5" aria-hidden />
              </Button>
            </DrawerTrigger>
            <DrawerContent
              className="w-[290px] max-w-[85vw] gap-3 p-3"
              showCloseButton={false}
              aria-describedby={undefined}
              onEscapeKeyDown={(event) => {
                // shortcut: @radix-ui/react-menu ships its own copy of react-dismissable-layer, so the drawer and the
                // account menu keep separate layer stacks and one Escape would close both (leaving <body> stuck with
                // pointer-events: none). Close only the menu here; dedupe that package to drop this guard.
                if (!accountMenuOpen) return;
                event.preventDefault();
                setAccountMenuOpen(false);
              }}
            >
              <DrawerTitle className="sr-only">Menu</DrawerTitle>
              <DrawerClose asChild>
                <Button variant="outline" size="icon" className="h-11 w-11 shrink-0 self-end" aria-label="Close menu">
                  <X className="!size-5" aria-hidden />
                </Button>
              </DrawerClose>
              <ShellNav
                onNavigate={() => setMenuOpen(false)}
                // The drawer sits at the screen edge, so the account menu opens upward here.
                account={<NavUser side="top" open={accountMenuOpen} onOpenChange={setAccountMenuOpen} />}
              />
            </DrawerContent>
          </Drawer>
        </div>
      </header>
      <div className="flex min-h-0 w-full flex-1">
        <aside className="hidden w-[220px] shrink-0 border-r border-parsel-border bg-parsel-surface md:flex">
          <div className="flex min-h-0 w-full flex-col px-3 py-3">
            <ShellNav account={<NavUser side="right" />} />
          </div>
        </aside>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-parsel-canvas">
          <div
            className={cn(
              "flex h-full w-full min-h-0 flex-col overflow-hidden",
              flushMain ? "p-0" : "px-4 py-3",
            )}
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

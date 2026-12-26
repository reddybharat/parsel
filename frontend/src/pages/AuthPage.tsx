import { FormEvent, useState, type ComponentProps, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";

import { ParselMark } from "@/components/brand/ParselMark";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { PASSWORD_RULES, passwordStrengthError } from "@/lib/password";

type Mode = "login" | "register";

const ERROR_ID = "auth-error";
const USERNAME_HINT_ID = "username-hint";
const PASSWORD_RULES_ID = "password-rules";
const RESET_HELP_ID = "reset-help";
const DEFAULT_NEXT = "/overview";

/** The ?next= path to open after sign-in; same-site paths only ("//host", "/\\host" and tab tricks leave the app). */
function safeNext(requested: string | null): string {
  return requested && /^\/(?![/\\])[^\t\n\r\\]*$/.test(requested) ? requested : DEFAULT_NEXT;
}
const FIELD = "mb-4 grid gap-1.5";
const ALT_LINK = "tlink font-semibold text-parsel-primary";

/** How to run the local reset script on this computer's OS. */
function resetScript(): { action: string; command: string } {
  if (/Win/.test(navigator.userAgent)) {
    return { action: "double-click", command: "run-parsel\\windows\\reset-password.bat" };
  }
  if (/Mac/.test(navigator.userAgent)) {
    return { action: "double-click", command: "run-parsel/macos/reset-password.command" };
  }
  return { action: "run", command: "bash run-parsel/linux/reset-password.sh" };
}

/** Opens to its content's own height. Closed content is hidden from assistive tech; callers disable its inputs. */
function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="collapse" data-open={open} aria-hidden={!open}>
      <div>{children}</div>
    </div>
  );
}

function PasswordInput({
  id,
  visible,
  onToggleVisible,
  ...props
}: Omit<ComponentProps<typeof Input>, "type"> & {
  visible: boolean;
  onToggleVisible: () => void;
}) {
  return (
    <div className="relative">
      <Input id={id} type={visible ? "text" : "password"} className="pr-10" {...props} />
      <button
        type="button"
        className="absolute inset-y-0 right-0 flex items-center px-3 text-parsel-muted transition-colors hover:text-parsel-text"
        onClick={onToggleVisible}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-controls={id}
        disabled={props.disabled}
      >
        <span className="swap" data-on={visible} aria-hidden>
          <Eye className="size-4" />
          <EyeOff className="size-4" />
        </span>
      </button>
    </div>
  );
}

/** Each rule's box fills green and its tick draws in as the rule is met. */
function PasswordRules({ password }: { password: string }) {
  return (
    <ul id={PASSWORD_RULES_ID} className="grid gap-1 pt-1 text-xs text-parsel-muted">
      {PASSWORD_RULES.map((rule) => {
        const met = rule.test(password);
        return (
          <li
            key={rule.label}
            className={cn("flex items-center gap-2 transition-colors duration-200", met && "text-parsel-inflow")}
          >
            <span
              aria-hidden="true"
              className={cn(
                "grid size-3 shrink-0 place-items-center border transition-colors duration-200",
                met ? "border-parsel-inflow bg-parsel-inflow" : "border-parsel-border",
              )}
            >
              <svg viewBox="0 0 10 10" className="size-[9px] fill-none stroke-parsel-surface" strokeWidth={3}>
                <path
                  d="M1.5 5.2l2.2 2.2L8.5 2.6"
                  strokeDasharray={14}
                  strokeDashoffset={met ? 0 : 14}
                  className="transition-[stroke-dashoffset] duration-200 ease-[var(--ease-out)]"
                />
              </svg>
            </span>
            {rule.label}
            <span className="sr-only">{met ? "(done)" : "(missing)"}</span>
          </li>
        );
      })}
    </ul>
  );
}

function ResetHelp() {
  const { action, command } = resetScript();
  return (
    <div className="mb-4 grid gap-2 border border-parsel-border bg-parsel-soft p-3 text-xs text-parsel-muted">
      <p className="text-[13px] font-semibold text-parsel-text">Reset it on this computer</p>
      <p>Parsel has no email server, so there's no reset link. In your Parsel folder, {action}:</p>
      <code className="border border-parsel-border bg-parsel-surface px-2 py-1.5 text-parsel-text [overflow-wrap:anywhere]">
        {command}
      </code>
      <p>It asks for your username or email and a new password. Your transactions and settings are kept.</p>
    </div>
  );
}

/** Sign in and Register share one card and morph in place: extra fields open to their height, the title crossfades. */
export function AuthPage({ mode }: { mode: Mode }) {
  const { isAuthenticated, login, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetHelpOpen, setResetHelpOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [errorMode, setErrorMode] = useState<Mode>(mode);

  if (isAuthenticated) {
    return <Navigate to={safeNext(searchParams.get("next"))} replace />;
  }

  const isRegister = mode === "register";
  // An error belongs to the form it came from; switching mode folds it away.
  const shownError = errorMode === mode ? error : null;
  const errorId = shownError ? ERROR_ID : undefined;
  const passwordsMatch = password !== "" && password === confirmPassword;

  function showError(message: string): void {
    setError(message);
    setLastError(message);
    setErrorMode(mode);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (isRegister) {
      const strengthError = passwordStrengthError(password);
      if (strengthError) {
        showError(strengthError);
        return;
      }
      if (password !== confirmPassword) {
        showError("Passwords do not match.");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (isRegister) {
        await register(username.trim(), email.trim(), password, confirmPassword);
      } else {
        await login(loginId.trim(), password);
      }
      navigate(safeNext(searchParams.get("next")), { replace: true });
    } catch (err) {
      showError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col bg-parsel-canvas text-parsel-text">
      <header className="flex items-center justify-between px-4 py-3 sm:px-6">
        <Link
          to="/"
          className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-[0.08em] text-parsel-primary"
        >
          <ParselMark fit="fitted" className="h-2.5 w-3" />
          Parsel
        </Link>
        <ThemeToggle />
      </header>

      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-none border border-parsel-border bg-parsel-surface p-6 shadow-none">
          <p className="flex items-center gap-2.5 text-[28px] font-semibold uppercase tracking-[0.08em] text-parsel-primary">
            <ParselMark fit="fitted" className="h-5 w-6" />
            Parsel
          </p>
          <div className="relative mt-1.5 h-[26px]">
            {(["login", "register"] as const).map((titleMode) => (
              <h1
                key={titleMode}
                aria-hidden={titleMode !== mode}
                className={cn(
                  "absolute inset-0 text-xl font-semibold transition-[opacity,transform,filter] duration-200 ease-[var(--ease-out)] motion-reduce:transform-none",
                  titleMode === mode ? "opacity-100" : "translate-y-1.5 opacity-0 blur-[2px]",
                )}
              >
                {titleMode === "register" ? "Create your account" : "Sign in"}
              </h1>
            ))}
          </div>
          <p className="mb-[22px] mt-1.5 min-h-[2.6em] text-[13px] text-parsel-muted">
            {isRegister
              ? "Pick a username, email, and password to create your account."
              : "Sign in with your username or email, and password."}
          </p>

          <form onSubmit={onSubmit}>
            <Collapse open={isRegister}>
              <div className={FIELD}>
                <FieldLabel htmlFor="username">Username</FieldLabel>
                <Input
                  id="username"
                  type="text"
                  autoComplete="username"
                  required
                  disabled={!isRegister}
                  minLength={3}
                  maxLength={32}
                  pattern="[A-Za-z0-9_]{3,32}"
                  title="3–32 characters: letters, numbers, and underscores"
                  aria-describedby={[USERNAME_HINT_ID, errorId].filter(Boolean).join(" ")}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
                <p id={USERNAME_HINT_ID} className="text-xs text-parsel-muted">
                  3–32 characters: letters, numbers and underscores. You sign in with this.
                </p>
              </div>
              <div className={FIELD}>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  disabled={!isRegister}
                  aria-describedby={errorId}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </Collapse>
            <Collapse open={!isRegister}>
              <div className={FIELD}>
                <FieldLabel htmlFor="login">Username or email</FieldLabel>
                <Input
                  id="login"
                  type="text"
                  autoComplete="username"
                  required
                  disabled={isRegister}
                  aria-describedby={errorId}
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                />
              </div>
            </Collapse>
            <div className={FIELD}>
              <div className="flex items-baseline justify-between gap-3">
                <FieldLabel htmlFor="password">Password</FieldLabel>
                {isRegister ? null : (
                  <button
                    type="button"
                    className={cn(ALT_LINK, "text-xs")}
                    aria-expanded={resetHelpOpen}
                    aria-controls={RESET_HELP_ID}
                    onClick={() => setResetHelpOpen((v) => !v)}
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <PasswordInput
                id="password"
                autoComplete={isRegister ? "new-password" : "current-password"}
                required
                minLength={isRegister ? 8 : 1}
                aria-describedby={[isRegister ? PASSWORD_RULES_ID : undefined, errorId].filter(Boolean).join(" ") || undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                visible={showPassword}
                onToggleVisible={() => setShowPassword((v) => !v)}
              />
              <Collapse open={isRegister}>
                <PasswordRules password={password} />
              </Collapse>
            </div>
            <div id={RESET_HELP_ID}>
              <Collapse open={!isRegister && resetHelpOpen}>
                <ResetHelp />
              </Collapse>
            </div>
            <Collapse open={isRegister}>
              <div className={FIELD}>
                <FieldLabel htmlFor="confirm-password">Confirm password</FieldLabel>
                <PasswordInput
                  id="confirm-password"
                  autoComplete="new-password"
                  required
                  disabled={!isRegister}
                  minLength={8}
                  aria-describedby={errorId}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  visible={showConfirmPassword}
                  onToggleVisible={() => setShowConfirmPassword((v) => !v)}
                />
                <p
                  aria-live="polite"
                  className={cn(
                    "text-xs text-parsel-inflow transition-[opacity,transform] duration-200 ease-[var(--ease-out)]",
                    passwordsMatch ? "opacity-100" : "-translate-y-0.5 opacity-0",
                  )}
                >
                  {passwordsMatch ? "Passwords match" : " "}
                </p>
              </div>
            </Collapse>

            {/* Errors open below the fields; no shaking. */}
            <Collapse open={Boolean(shownError)}>
              <p id={ERROR_ID} role="alert" className="mb-1 bg-parsel-danger-bg px-3 py-2 text-sm text-parsel-danger-text">
                {shownError ?? lastError}
              </p>
            </Collapse>

            <Button type="submit" className="mt-1 h-10 w-full" busy={submitting}>
              {submitting ? (isRegister ? "Creating account…" : "Signing in…") : isRegister ? "Create account" : "Sign in"}
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-parsel-muted">
            {isRegister ? (
              <>
                Already have an account?{" "}
                <Link className={ALT_LINK} to="/login">
                  Sign in
                </Link>
              </>
            ) : (
              <>
                Need an account?{" "}
                <Link className={ALT_LINK} to="/register">
                  Register
                </Link>
              </>
            )}
          </p>
          <p className="mt-2.5 text-center text-sm text-parsel-muted">
            <Link className={ALT_LINK} to="/">
              ← Back to home
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

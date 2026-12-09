import { useState } from "react";
import { useUser } from "../lib/context/user";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";

export function Login() {
  const user = useUser();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      await user.login(email, password);
    } catch (error) {
      console.error("Login error:", error);
      toast.error(error.message || "Invalid email or password");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="auth-page flex min-h-screen flex-col bg-td-bg text-td-text">
      <main className="flex flex-1 items-center justify-center px-5 py-12">
        <div className="w-full max-w-[360px]">
          {/* Wordmark */}
          <div className="mb-12 flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-td-text">
              <svg
                className="h-4 w-4 text-white"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M13 2 4.5 13.5H11l-1 8.5L18.5 10.5H12l1-8.5Z" />
              </svg>
            </div>
            <span className="text-td-sm font-medium tracking-tight">
              4292 Falcons
            </span>
          </div>

          {/* Heading */}
          <div className="mb-8">
            <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
            <p className="mt-1.5 text-td-sm text-td-muted">
              Sign in to continue to your workspace.
            </p>
          </div>

          <form className="space-y-5" onSubmit={handleLogin}>
            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-td-xs font-medium text-td-muted"
              >
                Email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="block w-full rounded-md border border-td-border bg-td-bg px-3 py-2.5 text-td-base text-td-text placeholder:text-td-faint transition-colors hover:border-td-border-strong disabled:opacity-60"
                placeholder="you@example.com"
                disabled={isLoading}
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-td-xs font-medium text-td-muted"
              >
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="block w-full rounded-md border border-td-border bg-td-bg px-3 py-2.5 text-td-base text-td-text placeholder:text-td-faint transition-colors hover:border-td-border-strong disabled:opacity-60"
                placeholder="Enter your password"
                disabled={isLoading}
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              aria-busy={isLoading}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-td-text px-3 text-td-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isLoading ? (
                <>
                  <span
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                    aria-hidden="true"
                  />
                  Signing in…
                </>
              ) : (
                "Sign in"
              )}
            </button>
          </form>

          <p className="mt-6 text-td-sm text-td-muted">
            New here?{" "}
            <Link
              to="/register"
              className="font-medium text-td-text underline decoration-td-border-strong underline-offset-[3px] transition-colors hover:decoration-td-text"
            >
              Create an account
            </Link>
          </p>
        </div>
      </main>

      <footer className="pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center text-td-xs text-td-faint">
        4292 Falcons
      </footer>
    </div>
  );
}

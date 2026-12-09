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
    <div className="auth-page bg-td-bg text-td-text">
      <main className="flex min-h-dvh items-center justify-center px-5 py-10 sm:px-6 sm:py-16">
        <div className="w-full max-w-[400px]">
          {/* Heading */}
          <div className="mb-8">
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight">
              Welcome back
            </h1>
            <p className="mt-2 text-sm text-td-muted">
              Sign in to continue to your workspace.
            </p>
          </div>

          <form className="space-y-5" onSubmit={handleLogin}>
            <div>
              <label
                htmlFor="email"
                className="mb-2 block text-sm font-medium text-td-muted"
              >
                Email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck="false"
                enterKeyHint="next"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="block min-h-[48px] w-full rounded-md border border-td-border bg-td-bg px-3.5 py-3 text-base text-td-text placeholder:text-td-faint transition-colors hover:border-td-border-strong disabled:opacity-60 sm:min-h-[44px] sm:px-3 sm:py-2.5"
                placeholder="you@example.com"
                disabled={isLoading}
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-2 block text-sm font-medium text-td-muted"
              >
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                enterKeyHint="go"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="block min-h-[48px] w-full rounded-md border border-td-border bg-td-bg px-3.5 py-3 text-base text-td-text placeholder:text-td-faint transition-colors hover:border-td-border-strong disabled:opacity-60 sm:min-h-[44px] sm:px-3 sm:py-2.5"
                placeholder="Enter your password"
                disabled={isLoading}
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              aria-busy={isLoading}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-md bg-td-text px-3 text-base font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-[44px]"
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

          <Link
            to="/register"
            className="mt-3 flex min-h-[48px] w-full items-center justify-center rounded-md border border-td-border bg-td-bg px-3 text-base font-medium text-td-text transition-colors hover:border-td-border-strong hover:bg-td-hover sm:min-h-[44px]"
          >
            Create an account
          </Link>
        </div>
      </main>
    </div>
  );
}

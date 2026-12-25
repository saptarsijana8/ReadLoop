'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, MailCheck, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getBrowserClient, isBrowserSupabaseConfigured } from '@/lib/supabase/client';
import { apiErrorBodySchema, loginSchema, signupSchema } from '@/lib/validation';
import { sanitizeRedirectPath } from '@/lib/utils';

interface AuthFormProps {
  mode: 'login' | 'signup';
  next?: string;
  callbackError?: boolean;
  /** Only true when DEMO_EMAIL and DEMO_PASSWORD are set on the server. */
  demoAvailable?: boolean;
}

function mapAuthError(error: { message?: string; code?: string; name?: string }): string {
  const message = error.message ?? '';
  const code = error.code ?? '';
  const lower = message.toLowerCase();

  if (
    code === 'invalid_credentials' ||
    lower.includes('invalid login credentials') ||
    lower.includes('invalid credentials')
  ) {
    return 'Incorrect email or password. Please try again.';
  }
  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    lower.includes('already registered') ||
    lower.includes('already exists')
  ) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (
    code === 'weak_password' ||
    lower.includes('password should be at least') ||
    lower.includes('password is too weak') ||
    lower.includes('weak password')
  ) {
    return 'Password is too weak. Use at least 8 characters.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address first. Check your inbox for the confirmation link.';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (lower.includes('unable to validate email') || lower.includes('invalid email')) {
    return 'Enter a valid email address.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Network error. Check your connection and try again.';
  }
  return fallbackAuthError(code);
}

function fallbackAuthError(code: string): string {
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  return 'Something went wrong while signing you in. Please try again.';
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3.01h3.88c2.27-2.09 3.58-5.17 3.58-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.72-4.95H1.27v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.62H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.38l4.01-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.62l4.01 3.1C6.22 6.88 8.87 4.77 12 4.77Z"
      />
    </svg>
  );
}

export function AuthForm({
  mode,
  next,
  callbackError = false,
  demoAvailable = false,
}: AuthFormProps) {
  const router = useRouter();
  const isLogin = mode === 'login';
  const safeNext = sanitizeRedirectPath(next, '/today');
  const configured = isBrowserSupabaseConfigured();

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [errors, setErrors] = React.useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = React.useState<string | null>(
    callbackError
      ? 'That sign-in link is invalid or has expired. Please try again.'
      : null,
  );
  const [pending, setPending] = React.useState<'email' | 'google' | 'demo' | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = React.useState<string | null>(null);

  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  async function handleEmailAuth(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setFormError(null);
    const schema = isLogin ? loginSchema : signupSchema;
    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors;
      const nextErrors = {
        email: fieldErrors.email?.[0],
        password: fieldErrors.password?.[0],
      };
      setErrors(nextErrors);
      if (nextErrors.email) emailRef.current?.focus();
      else if (nextErrors.password) passwordRef.current?.focus();
      return;
    }

    setErrors({});
    setPending('email');

    try {
      const supabase = getBrowserClient();

      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({
          email: parsed.data.email,
          password: parsed.data.password,
        });
        if (error) {
          setFormError(mapAuthError(error));
          setPending(null);
          return;
        }
        toast.success('Welcome back!');
        router.push(safeNext);
        router.refresh();
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/today`,
        },
      });
      if (error) {
        setFormError(mapAuthError(error));
        setPending(null);
        return;
      }

      if (data.session) {
        toast.success('Account created. Welcome to ReadLoop!');
        router.push('/today');
        router.refresh();
        return;
      }

      // Email confirmation is enabled in Supabase.
      setNeedsConfirmation(parsed.data.email);
      setPending(null);
    } catch (error) {
      const mapped =
        error instanceof Error && error.message.includes('not configured')
          ? error.message
          : 'Network error. Check your connection and try again.';
      setFormError(mapped);
      setPending(null);
    }
  }

  async function handleDemo() {
    if (pending) return;
    setFormError(null);
    setPending('demo');
    try {
      const response = await fetch('/auth/demo', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!response.ok) {
        const parsed = apiErrorBodySchema.safeParse(await response.json().catch(() => null));
        setFormError(
          parsed.success
            ? parsed.data.error.message
            : 'Could not start the demo session. Please try again.',
        );
        setPending(null);
        return;
      }
      toast.success('Welcome to the ReadLoop demo!');
      router.push(safeNext);
      router.refresh();
    } catch {
      setFormError('Network error. Check your connection and try again.');
      setPending(null);
    }
  }

  async function handleGoogle() {
    if (pending) return;
    setFormError(null);
    setPending('google');
    try {
      const supabase = getBrowserClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) {
        setFormError(mapAuthError(error));
        setPending(null);
      }
      // On success the browser is redirected to Google.
    } catch (error) {
      setFormError(
        error instanceof Error && error.message.includes('not configured')
          ? error.message
          : 'Could not start Google sign-in. Please try again.',
      );
      setPending(null);
    }
  }

  if (needsConfirmation) {
    return (
      <main className="relative flex min-h-screen flex-col items-center justify-center px-4 py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[420px]"
          style={{
            background:
              'radial-gradient(60% 60% at 50% 0%, rgba(32,184,205,0.12), transparent 70%)',
          }}
        />
        <div className="relative w-full max-w-[420px]">
          <div className="mb-8 flex justify-center">
            <Logo href="/login" />
          </div>
          <div className="rounded-xl border border-border bg-surface p-6 text-center sm:p-8">
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-success/25 bg-success/10 text-success">
              <MailCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="text-xl font-semibold tracking-tight">Check your inbox</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
              We sent a confirmation link to{' '}
              <span className="font-medium text-foreground">{needsConfirmation}</span>. Click it to
              activate your account, then sign in.
            </p>
            <Button asChild className="mt-6 w-full" size="lg">
              <Link href="/login">Back to sign in</Link>
            </Button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px]"
        style={{
          background: 'radial-gradient(60% 60% at 50% 0%, rgba(32,184,205,0.12), transparent 70%)',
        }}
      />

      <div className="relative w-full max-w-[420px]">
        <div className="mb-8 flex justify-center">
          <Logo href={isLogin ? '/login' : '/signup'} />
        </div>

        <div className="rounded-xl border border-border bg-surface p-6 sm:p-8">
          <div className="mb-6 text-center">
            <h1 className="text-2xl font-semibold tracking-tight">
              {isLogin ? 'Welcome back' : 'Create your ReadLoop account'}
            </h1>
            <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
              {isLogin
                ? 'Sign in to your shelf, lessons and reviews.'
                : 'Read more, remember more. It takes less than a minute to start.'}
            </p>
          </div>

          {!configured ? (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-3 text-sm leading-relaxed text-warning"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and
                NEXT_PUBLIC_SUPABASE_ANON_KEY to <code>.env.local</code> and restart the dev
                server.
              </span>
            </div>
          ) : null}

          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="w-full"
            onClick={handleGoogle}
            disabled={pending !== null || !configured}
          >
            {pending === 'google' ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <GoogleIcon />
            )}
            Continue with Google
          </Button>

          <div className="my-5 flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-border" />
            <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              or
            </span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <AnimatePresence initial={false}>
            {formError ? (
              <motion.div
                key="form-error"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-3 text-sm leading-relaxed text-danger"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <form onSubmit={handleEmailAuth} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                ref={emailRef}
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                }}
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={errors.email ? 'email-error' : undefined}
                disabled={pending !== null}
                required
              />
              {errors.email ? (
                <p id="email-error" className="text-[13px] text-danger">
                  {errors.email}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="password">Password</Label>
                <span className="text-xs text-muted-foreground">At least 8 characters</span>
              </div>
              <div className="relative">
                <Input
                  ref={passwordRef}
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                  placeholder={isLogin ? 'Your password' : 'Create a password'}
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                  }}
                  aria-invalid={errors.password ? true : undefined}
                  aria-describedby={errors.password ? 'password-error' : undefined}
                  disabled={pending !== null}
                  className="pr-11"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password ? (
                <p id="password-error" className="text-[13px] text-danger">
                  {errors.password}
                </p>
              ) : null}
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={pending !== null || !configured}>
              {pending === 'email' ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden="true" />
                  {isLogin ? 'Signing in...' : 'Creating account...'}
                </>
              ) : (
                <>
                  <CheckCircle2 aria-hidden="true" />
                  {isLogin ? 'Sign in' : 'Create account'}
                </>
              )}
            </Button>
          </form>

          {isLogin && demoAvailable ? (
            <div className="mt-5 border-t border-border pt-5">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                onClick={() => void handleDemo()}
                disabled={pending !== null || !configured}
                aria-busy={pending === 'demo'}
              >
                {pending === 'demo' ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles aria-hidden="true" />
                )}
                {pending === 'demo' ? 'Opening demo...' : 'Try the demo'}
              </Button>
              <p className="mt-2 text-center text-xs leading-relaxed text-muted-foreground">
                Explore a shared sample shelf with notes, lessons and reviews. Deleting data and
                account changes are disabled, and lesson generations are limited.
              </p>
            </div>
          ) : null}

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {isLogin ? (
              <>
                New to ReadLoop?{' '}
                <Link
                  href="/signup"
                  className="rounded-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  Create an account
                </Link>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <Link
                  href="/login"
                  className="rounded-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  Sign in
                </Link>
              </>
            )}
          </p>
        </div>

        <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
          ReadLoop turns your notes into five-slide lessons and quizzes you on day 1, 7 and 30.
        </p>
      </div>
    </main>
  );
}

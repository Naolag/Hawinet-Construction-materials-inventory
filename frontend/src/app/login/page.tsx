import Link from "next/link";
import LoginForm from "@/components/auth/login-form";

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; signup?: string }>;
}) {
  return <LoginPageContent searchParams={searchParams} />;
}

async function LoginPageContent({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; signup?: string }>;
}) {
  const { error, signup } = await searchParams;
  const configurationError =
    error === "configuration" ||
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-heading">
          <span className="auth-brand-mark">H</span>
          <p className="auth-eyebrow">HAWINET INVENTORY</p>
          <h1>Sign in</h1>
          <p>Use your manager or worker account.</p>
        </div>
        {configurationError && (
          <p className="auth-alert" role="alert">
            Supabase is not configured. Add the project URL and publishable key
            to the frontend environment, then restart the app.
          </p>
        )}
        {signup && (
          <p role="status" className="access-notice">
            {signup === "confirm"
              ? "Check your email for a confirmation link before signing in. "
              : ""}
            A manager must approve your account before you can access sales.
          </p>
        )}
        <LoginForm />
        <p className="auth-footnote">
          New worker? <Link href="/signup">Sign up</Link>
        </p>
      </section>
    </main>
  );
}

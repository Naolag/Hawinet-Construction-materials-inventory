import LoginForm from "@/components/auth/login-form";

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return <LoginPageContent searchParams={searchParams} />;
}

async function LoginPageContent({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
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
          <h1>Manager sign in</h1>
          <p>Sign in with your authorized manager account to continue.</p>
        </div>
        {configurationError && (
          <p className="auth-alert" role="alert">
            Supabase is not configured. Add the project URL and publishable key to the frontend environment, then restart the app.
          </p>
        )}
        <LoginForm />
        <p className="auth-footnote">Access is limited to manager accounts.</p>
      </section>
    </main>
  );
}

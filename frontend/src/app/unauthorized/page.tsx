import Link from "next/link";

export default function UnauthorizedPage() {
  return (
    <main className="auth-page">
      <section className="auth-card auth-message-card">
        <span className="auth-brand-mark">H</span>
        <p className="auth-eyebrow">ACCESS RESTRICTED</p>
        <h1>Manager access required</h1>
        <p>This account is not authorized to use the manager workspace.</p>
        <Link className="auth-secondary-link" href="/login">Return to sign in</Link>
      </section>
    </main>
  );
}

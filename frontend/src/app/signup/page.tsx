"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";

export default function Signup() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function signup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const name = String(form.get("name")).trim();
    const password = String(form.get("password"));
    if (!name) return setError("Enter your full name.");
    if (password !== form.get("confirm"))
      return setError("The passwords don’t match.");
    setBusy(true);
    setError("");
    try {
      // Registration never installs an app session. Workers sign in separately.
      const auth = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        },
      ).auth;
      const { data, error } = await auth.signUp({
        email: String(form.get("email")).trim(),
        password,
        options: {
          data: { full_name: name, hawinet_signup: "worker" },
        },
      });
      if (error) {
        setError(
          error.status === 429
            ? "Too many attempts. Wait a few minutes and try again."
            : error.message,
        );
        return;
      }
      if (!data.session) {
        setError("Account sign-up could not be activated. If you already registered, sign in. Otherwise contact your manager.");
        return;
      }
      window.location.replace("/login?signup=pending");
    } catch {
      setError("Could not reach sign-up. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-heading">
          <span className="auth-brand-mark">H</span>
          <p className="auth-eyebrow">HAWINET INVENTORY</p>
          <h1>Worker sign up</h1>
          <p>
            Create your account to request sales access. A manager will review
            your request.
          </p>
        </div>
        <form className="auth-form" onSubmit={signup}>
          <label htmlFor="name">Full name</label>
          <input
            id="name"
            name="name"
            autoComplete="name"
            maxLength={100}
            required
          />
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            placeholder="At least 8 characters"
            required
          />
          <label htmlFor="confirm">Confirm password</label>
          <input
            id="confirm"
            name="confirm"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
          {error && (
            <p role="alert" className="auth-alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy}>
            {busy ? "Creating account…" : "Sign up"}
          </button>
        </form>
        <p className="auth-footnote">
          Already registered? <Link href="/login">Sign in</Link>
        </p>
      </section>
    </main>
  );
}

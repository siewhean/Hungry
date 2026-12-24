"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import styles from "../../console/console.module.css";

export default function MerchantResetPasswordPage() {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const password = new FormData(event.currentTarget).get("password");
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/merchant/reset-password", {
        body: JSON.stringify({ password }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error ?? "Unable to update your password.");
      }
      setDone(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to update your password.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className={styles.loginShell} id="main-content" tabIndex={-1}>
      <div className={styles.loginLeft}>
        <div className={styles.loginCard}>
          <div className={styles.loginLogo}>Hungry</div>
          <div className={styles.loginBadge}>Merchant Mode</div>
          <h1 className={styles.loginTitle}>Choose a new password</h1>
          {done ? (
            <p role="status">Your password was updated. <Link href="/merchant/login">Sign in</Link>.</p>
          ) : (
            <>
              <form onSubmit={submit}>
                  <div className={styles.formRow}>
                    <label className={styles.formLabel} htmlFor="merchant-new-password">New password</label>
                    <input id="merchant-new-password" name="password" type="password"
                      className={styles.formInput} autoComplete="new-password" minLength={10} maxLength={1024} required />
                  </div>
                  <button type="submit" className={styles.loginSubmitBtn} disabled={pending}>
                    {pending ? "Updating…" : "Update password"}
                  </button>
              </form>
              {error ? <p className={styles.formHelpText} role="alert">{error}</p> : null}
              <Link className={styles.authTextLink} href="/merchant/forgot-password">Request a new link</Link>
            </>
          )}
        </div>
      </div>
      <div className={styles.loginRight}>
        <div>
          <h2 className={styles.loginHeroTitle}>Secure account recovery.</h2>
          <p className={styles.loginHeroSub}>
            Choose a new password in the browser where you requested your reset link.
            Then sign in to the Merchant Portal with your new password.
          </p>
        </div>
      </div>
    </main>
  );
}

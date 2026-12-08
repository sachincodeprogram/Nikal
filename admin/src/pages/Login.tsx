import { ConfirmationResult } from "firebase/auth";
import { FormEvent, useState } from "react";
import { useAuth } from "../auth";

const FIREBASE_ERRORS: Record<string, string> = {
  "auth/popup-closed-by-user": "Google ki window band ho gayi. Dobara try karo.",
  "auth/unauthorized-domain": "Ye website Firebase me authorized nahi hai (Authentication → Settings → Authorized domains).",
  "auth/invalid-phone-number": "Phone number +91 ke saath poora daalo.",
  "auth/invalid-verification-code": "OTP galat hai.",
  "auth/too-many-requests": "Bahut zyada try hue. Thodi der baad karo.",
};

const message = (e: any) => FIREBASE_ERRORS[e?.code] ?? e?.message ?? "Login nahi hua";

export default function Login() {
  const { loginWithGoogle, sendOtp, confirmOtp } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phone, setPhone] = useState("+91");
  const [code, setCode] = useState("");
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);

  async function attempt(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  function onPhoneSubmit(e: FormEvent) {
    e.preventDefault();
    attempt(async () => {
      if (!confirmation) setConfirmation(await sendOtp(phone.replace(/\s/g, ""), "recaptcha"));
      else await confirmOtp(confirmation, code.trim());
    });
  }

  return (
    <div className="login">
      <div className="login-card">
        <div className="brand brand-lg">
          <span className="brand-mark">N</span>
          <div>
            <strong>Nikal</strong>
            <span>Admin panel</span>
          </div>
        </div>
        <p className="muted">Sirf admin accounts andar aa sakte hain.</p>

        <button className="btn btn-google" disabled={busy} onClick={() => attempt(loginWithGoogle)}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
            <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
          </svg>
          Google se login karo
        </button>

        <div className="divider">
          <span>ya phone OTP se</span>
        </div>

        <form onSubmit={onPhoneSubmit} className="login-form">
          {!confirmation ? (
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              autoComplete="tel"
            />
          ) : (
            <input
              autoFocus
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="6-digit OTP"
              maxLength={6}
            />
          )}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Ruko…" : confirmation ? "OTP verify karo" : "OTP bhejo"}
          </button>
        </form>
        <div id="recaptcha" />
        {error && <p className="form-error">{error}</p>}
      </div>
    </div>
  );
}

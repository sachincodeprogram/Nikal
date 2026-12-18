import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "../api";
import { formatDate, formatFull, formatTime, lastSeen } from "../format";
import { Paginated } from "../types";

/* ---------- Dates ---------- */

// A date on one line and its time underneath, with the full moment on hover.
export function When({ iso, prefix }: { iso?: string | null; prefix?: string }) {
  if (!iso) return <span className="muted">—</span>;
  return (
    <span className="when" title={formatFull(iso)}>
      {prefix && <span className="when-label">{prefix}</span>}
      <span>{formatDate(iso)}</span>
      <span className="muted small">{formatTime(iso)}</span>
    </span>
  );
}

// "● Abhi online" / "● 3 ghante pehle": how recently a user used the app.
export function LastSeen({ iso }: { iso?: string | null }) {
  const s = lastSeen(iso);
  if (s.tone === "none") return <span className="muted small">Abhi tak nahi</span>;
  return (
    <span className={`seen seen-${s.tone}`} title={formatFull(iso)}>
      <i aria-hidden />
      {s.label}
    </span>
  );
}

/* ---------- Badge ---------- */

const TONES: Record<string, string> = {
  pending: "warn",
  open: "warn",
  reviewing: "warn",
  verified: "good",
  paid: "good",
  confirmed: "good",
  completed: "neutral",
  resolved: "good",
  active: "info",
  started: "info",
  full: "info",
  rejected: "bad",
  cancelled: "bad",
  expired: "neutral",
  banned: "bad",
  dismissed: "neutral",
  unsubmitted: "neutral",
};

export function Badge({ status, label }: { status: string; label?: string }) {
  return <span className={`badge badge-${TONES[status] ?? "neutral"}`}>{label ?? status}</span>;
}

/* ---------- Avatar ---------- */

/**
 * Profile photo, or the name's first letter when there is none or it fails
 * to load. Google profile photos often refuse requests that carry a
 * Referer, hence no-referrer.
 */
export function Avatar({ name, src, size }: { name: string; src?: string | null; size?: "sm" | "xl" }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  const cls = size ? `avatar ${size}` : "avatar";
  if (!src || broken) {
    return (
      <div className={cls} aria-hidden="true">
        {(name.trim()[0] ?? "?").toUpperCase()}
      </div>
    );
  }
  return <img className={cls} src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
}

/** Text with a small "copy" button, for ids and phone numbers. */
export function Copyable({ text, mono }: { text: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="copyable">
      <span className={mono ? "mono" : undefined}>{text}</span>
      <button
        type="button"
        className="copy-btn"
        title="Copy karo"
        onClick={() =>
          navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          })
        }
      >
        {copied ? "✓" : "⧉"}
      </button>
    </span>
  );
}

/* ---------- Page header & tabs ---------- */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number }[];
}) {
  return (
    <div className="tabs" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          className={value === o.value ? "tab active" : "tab"}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined && <span className="tab-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------- Paginated list loading ---------- */

export function usePaginated<T>(path: string, params: Record<string, unknown>) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paginated<T> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(params);

  // A new filter starts again from page 1.
  useEffect(() => setPage(1), [key]);

  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .get<Paginated<T>>(path, { ...JSON.parse(key), page, limit: 20 })
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [path, key, page]);

  useEffect(reload, [reload]);
  return { data, loading, error, page, setPage, reload };
}

export function Pagination({ page, pages, total, onChange }: { page: number; pages: number; total: number; onChange: (p: number) => void }) {
  return (
    <div className="pagination">
      <span className="muted">{total} total</span>
      <div className="pagination-buttons">
        <button className="btn btn-ghost" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          ← Pichhla
        </button>
        <span>
          Page {page} / {pages}
        </span>
        <button className="btn btn-ghost" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          Agla →
        </button>
      </div>
    </div>
  );
}

export function ListState({ loading, error, empty }: { loading: boolean; error: string | null; empty: boolean }) {
  if (error) return <div className="state state-error">⚠ {error}</div>;
  if (loading) return <div className="state">Load ho raha hai…</div>;
  if (empty) return <div className="state">Yahan abhi kuch nahi hai.</div>;
  return null;
}

/* ---------- Photos with a full-screen viewer ---------- */

export interface Photo {
  label: string;
  url?: string | null;
}

export function PhotoStrip({ photos, size = "md" }: { photos: Photo[]; size?: "md" | "lg" }) {
  const shown = photos.filter((p): p is { label: string; url: string } => !!p.url);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight") setOpen((i) => (i === null ? i : (i + 1) % shown.length));
      if (e.key === "ArrowLeft") setOpen((i) => (i === null ? i : (i - 1 + shown.length) % shown.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, shown.length]);

  if (shown.length === 0) return <p className="muted small">Koi photo nahi</p>;
  return (
    <>
      <div className={`photo-strip photo-strip-${size}`}>
        {shown.map((p, i) => (
          <button key={p.label} className="photo" onClick={() => setOpen(i)} title={`${p.label} — bada karke dekho`}>
            <img src={p.url} alt={p.label} loading="lazy" />
            <span>{p.label}</span>
          </button>
        ))}
      </div>
      {open !== null && (
        <div className="lightbox" onClick={() => setOpen(null)}>
          <div className="lightbox-head" onClick={(e) => e.stopPropagation()}>
            <span>
              {shown[open].label} · {open + 1}/{shown.length}
            </span>
            <a href={shown[open].url} target="_blank" rel="noreferrer">
              Nayi tab me kholo ↗
            </a>
            <button className="btn btn-ghost-dark" onClick={() => setOpen(null)}>
              Band karo (Esc)
            </button>
          </div>
          <img src={shown[open].url} alt={shown[open].label} onClick={(e) => e.stopPropagation()} />
          {shown.length > 1 && <p className="lightbox-hint">← → se agli/pichhli photo</p>}
        </div>
      )}
    </>
  );
}

/* ---------- Dialogs ---------- */

export function Dialog({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Asks for a reason (reject, block…): preset choices, or a custom one. */
export function RejectDialog({
  title,
  reasons,
  onConfirm,
  onClose,
  note = "User ko yahi reason dikhega aur notification jayega.",
  warning,
  confirmLabel = "Reject karo",
}: {
  title: string;
  reasons: string[];
  onConfirm: (reason: string) => Promise<unknown>;
  onClose: () => void;
  note?: string;
  warning?: string;
  confirmLabel?: string;
}) {
  const [choice, setChoice] = useState(reasons[0]);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const reason = choice === "__custom" ? custom.trim() : choice;

  async function submit() {
    if (!reason) return;
    setBusy(true);
    try {
      await onConfirm(reason);
      onClose();
    } catch {
      // the action already showed an error toast; keep the dialog open
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={title} onClose={onClose}>
      {warning && <p className="reject-note">{warning}</p>}
      <p className="muted">{note}</p>
      <div className="radio-list">
        {[...reasons, "__custom"].map((r) => (
          <label key={r} className="radio">
            <input type="radio" checked={choice === r} onChange={() => setChoice(r)} />
            {r === "__custom" ? "Apna reason likho" : r}
          </label>
        ))}
      </div>
      {choice === "__custom" && (
        <textarea autoFocus value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Reason…" rows={3} />
      )}
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-danger" disabled={!reason || busy} onClick={submit}>
          {busy ? "Ho raha hai…" : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

/** Confirm with a checklist the admin must tick first. */
export function ConfirmDialog({
  title,
  checklist = [],
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  checklist?: string[];
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}) {
  const [ticked, setTicked] = useState<boolean[]>(checklist.map(() => false));
  const [busy, setBusy] = useState(false);
  const ready = ticked.every(Boolean);

  async function submit() {
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } catch {
      // the action already showed an error toast; keep the dialog open
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={title} onClose={onClose}>
      {checklist.length > 0 && (
        <div className="radio-list">
          {checklist.map((c, i) => (
            <label key={c} className="radio">
              <input
                type="checkbox"
                checked={ticked[i]}
                onChange={() => setTicked((t) => t.map((v, j) => (j === i ? !v : v)))}
              />
              {c}
            </label>
          ))}
        </div>
      )}
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button className={danger ? "btn btn-danger" : "btn btn-primary"} disabled={!ready || busy} onClick={submit}>
          {busy ? "Ho raha hai…" : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

/* ---------- Toasts ---------- */

type Toast = { id: number; text: string; tone: "good" | "bad" };
const ToastContext = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = useCallback((text: string, tone: Toast["tone"] = "good") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

/** Runs an admin action, toasts the outcome, and reloads the list. */
export function useAction(reload: () => void) {
  const toast = useToast();
  return useCallback(
    async (fn: () => Promise<unknown>, success: string) => {
      try {
        await fn();
        toast(success);
        reload();
      } catch (e: any) {
        toast(e?.message ?? "Kuch galat ho gaya", "bad");
        throw e;
      }
    },
    [reload, toast]
  );
}

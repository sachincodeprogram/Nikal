import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { Dialog, ListState, PageHeader, Pagination, Tabs, useAction, usePaginated, useToast } from "../components/ui";
import { contact, formatDateTime, formatInr, timeAgo } from "../format";
import { PriceState, PriceSuggestion, PricingInfo, PricingSettings, RidePrice } from "../types";

const FIELDS: { key: keyof PricingSettings; label: string; unit: string; help: string; step: number }[] = [
  {
    key: "ratePerKm",
    label: "Recommended rate",
    unit: "₹ / seat / km",
    help: "Driver ko isi se 'Recommended price' dikhta hai. 4 ho to 100 km = ₹400 per seat.",
    step: 0.5,
  },
  {
    key: "rangePct",
    label: "Theek price ki range",
    unit: "± %",
    help: "Recommended se itne % upar-neeche tak price 'theek' mana jata hai.",
    step: 1,
  },
  {
    key: "minFare",
    label: "Minimum kiraya",
    unit: "₹ / seat",
    help: "Chhoti doori par bhi passenger kam se kam itna dega (ride ke poore price se zyada nahi).",
    step: 5,
  },
  {
    key: "maxRatePerKm",
    label: "Maximum rate (limit)",
    unit: "₹ / seat / km",
    help: "Driver isse mehenga price nahi rakh payega. 0 = koi limit nahi.",
    step: 0.5,
  },
];

const STATE_LABEL: Record<PriceState, { label: string; tone: string }> = {
  good: { label: "Theek", tone: "good" },
  high: { label: "Mehenga", tone: "warn" },
  low: { label: "Sasta", tone: "info" },
  over_cap: { label: "Limit se upar", tone: "bad" },
};

// Same maths as the server (services/pricing.js), for the live preview.
const roundTo = (v: number, step = 5) => Math.max(step, Math.round(v / step) * step);
function suggest(km: number, p: PricingSettings): PriceSuggestion {
  const recommended = Math.max(p.minFare, roundTo(km * p.ratePerKm));
  const cap = p.maxRatePerKm ? Math.max(p.minFare, roundTo(km * p.maxRatePerKm)) : null;
  const band = roundTo(recommended * (1 + p.rangePct / 100));
  return {
    distanceKm: km,
    recommended,
    min: roundTo(recommended * (1 - p.rangePct / 100)),
    max: cap != null ? Math.min(band, cap) : band,
    cap,
  };
}

export default function Pricing() {
  const [info, setInfo] = useState<PricingInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api
      .get<PricingInfo>("/admin/pricing")
      .then(setInfo)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const [state, setState] = useState<"" | PriceState>("");
  const list = usePaginated<RidePrice>("/admin/pricing/rides", { state });
  const reloadAll = useCallback(() => {
    load();
    list.reload();
  }, [load, list.reload]);

  const [editing, setEditing] = useState<RidePrice | null>(null);

  if (error) return <div className="state state-error">⚠ {error}</div>;
  if (!info) return <div className="state">Load ho raha hai…</div>;
  const s = info.summary;
  const attention = s.high + s.overCap;

  return (
    <>
      <PageHeader title="Pricing" subtitle="Abhi rides kis price par chal rahi hain, kiraya kaise banta hai, aur price badlo." />

      <div className="tiles">
        <Tile label="Khuli rides" value={String(s.openRides)} sub="booking ke liye available" />
        <Tile
          label="Average rate"
          value={s.avgPerKm != null ? `₹${s.avgPerKm}` : "—"}
          unit="/ seat / km"
          sub={`Recommended ₹${info.settings.ratePerKm}/km`}
        />
        <Tile
          label="Dhyan chahiye"
          value={String(attention)}
          tone={attention ? "warn" : undefined}
          sub={s.overCap ? `${s.overCap} limit se upar, ${s.high} mehengi` : "mehengi rides"}
        />
        <Tile label="Sasti rides" value={String(s.low)} sub="recommended se kam" />
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Live prices</h2>
            <span className="muted small">Har khuli ride ka price uske route ki doori se compare</span>
          </div>
          <HealthBar summary={s} />
        </div>
        <Tabs
          value={state}
          onChange={setState}
          options={[
            { value: "", label: "Sab", count: s.openRides },
            { value: "over_cap", label: "Limit se upar", count: s.overCap },
            { value: "high", label: "Mehenga", count: s.high },
            { value: "low", label: "Sasta", count: s.low },
            { value: "good", label: "Theek", count: s.good },
          ]}
        />
        <ListState loading={list.loading && !list.data} error={list.error} empty={!!list.data && list.data.items.length === 0} />
        {list.data && list.data.items.length > 0 && (
          <div className="table-wrap">
            <table className="table price-table">
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Driver</th>
                  <th className="num">Price / seat</th>
                  <th>Recommended range ke mukable</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((r) => {
                  const st = STATE_LABEL[r.verdict.state];
                  const lastEdit = r.priceEdits?.[r.priceEdits.length - 1];
                  return (
                    <tr key={r._id}>
                      <td className="route">
                        {r.from.name} <span className="muted">→</span> {r.to.name}
                        <span className="muted small block nowrap">
                          {formatDateTime(r.departureAt)} · {r.distanceKm} km · {r.seatsTotal - r.seatsLeft}/{r.seatsTotal} booked
                        </span>
                      </td>
                      <td className="nowrap">
                        {r.driverId?.name ?? "—"}
                        <span className="muted small block">{contact(r.driverId)}</span>
                      </td>
                      <td className="num nowrap">
                        <span className="price-big">{formatInr(r.pricePerSeat)}</span>
                        <span className="muted small block">
                          {r.verdict.perKm != null ? `₹${r.verdict.perKm}/km` : ""}
                        </span>
                        {lastEdit && (
                          <span className="edited-note" title={lastEdit.note || undefined}>
                            Admin ne {formatInr(lastEdit.from)} se badla · {timeAgo(lastEdit.at)}
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="meter-row">
                          <PriceMeter price={r.pricePerSeat} v={r.verdict} />
                          <span className={`badge badge-${st.tone}`}>{st.label}</span>
                        </div>
                        <span className="muted small block">
                          {formatInr(r.verdict.min)} – {formatInr(r.verdict.max)}
                          {r.verdict.cap != null ? ` · limit ${formatInr(r.verdict.cap)}` : ""}
                        </span>
                      </td>
                      <td className="row-actions">
                        <button
                          className={r.verdict.state === "good" ? "btn btn-sm btn-ghost" : "btn btn-sm btn-primary"}
                          onClick={() => setEditing(r)}
                        >
                          Price badlo
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {list.data && list.data.total > 0 && (
          <Pagination page={list.page} pages={list.data.pages} total={list.data.total} onChange={list.setPage} />
        )}
      </section>

      <SettingsCard
        info={info}
        onSaved={(next) => {
          setInfo(next);
          list.reload();
        }}
      />

      {editing && <EditRidePrice ride={editing} onClose={() => setEditing(null)} onSaved={reloadAll} />}
    </>
  );
}

// Where a price sits against the fair range: a track with the range shaded,
// the recommended price as a tick, the limit as a red tick, and a dot for
// the price. The scale runs from half to double the recommended price.
function PriceMeter({ price, v }: { price: number; v: PriceSuggestion }) {
  const lo = v.recommended * 0.5;
  const hi = Math.max(v.recommended * 2, v.cap ?? 0, price) || 1;
  const pos = (n: number) => `${Math.min(100, Math.max(0, ((n - lo) / (hi - lo)) * 100))}%`;
  const state = v.cap != null && price > v.cap ? "bad" : price > v.max ? "warn" : price < v.min ? "info" : "good";
  return (
    <div className="meter" aria-label={`₹${price}, theek range ₹${v.min}–₹${v.max}`}>
      <div className="meter-band" style={{ left: pos(v.min), width: `calc(${pos(v.max)} - ${pos(v.min)})` }} />
      <div className="meter-tick" style={{ left: pos(v.recommended) }} title={`Recommended ₹${v.recommended}`} />
      {v.cap != null && <div className="meter-tick meter-cap" style={{ left: pos(v.cap) }} title={`Limit ₹${v.cap}`} />}
      <div className={`meter-dot meter-dot-${state}`} style={{ left: pos(price) }} />
    </div>
  );
}

// Share of open rides in each state, as one stacked bar.
function HealthBar({ summary: s }: { summary: PricingInfo["summary"] }) {
  if (!s.openRides) return null;
  const parts: [string, number, string][] = [
    ["good", s.good, "Theek"],
    ["info", s.low, "Sasta"],
    ["warn", s.high, "Mehenga"],
    ["bad", s.overCap, "Limit se upar"],
  ];
  return (
    <div className="health">
      <div className="health-bar">
        {parts.map(([tone, n]) =>
          n ? <span key={tone} className={`health-${tone}`} style={{ flex: n }} /> : null
        )}
      </div>
      <span className="muted small">
        {Math.round((s.good / s.openRides) * 100)}% rides ka price theek hai
      </span>
    </div>
  );
}

function SettingsCard({ info, onSaved }: { info: PricingInfo; onSaved: (next: PricingInfo) => void }) {
  const toast = useToast();
  const [form, setForm] = useState<Record<keyof PricingSettings, string>>(() => toForm(info.settings));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setForm(toForm(info.settings)), [info.settings]);

  const parsed = useMemo(() => {
    const out = {} as PricingSettings;
    for (const f of FIELDS) out[f.key] = Number(form[f.key]);
    return out;
  }, [form]);
  const fieldError = (key: keyof PricingSettings) => {
    const [min, max, whole] = info.limits[key];
    const n = parsed[key];
    if (form[key] === "" || !Number.isFinite(n)) return "Number likho";
    if (n < min || n > max) return `${min} se ${max} ke beech`;
    if (whole && !Number.isInteger(n)) return "Poora number";
    if (key === "maxRatePerKm" && n > 0 && n < parsed.ratePerKm) return "Recommended rate se kam nahi";
    return null;
  };
  const valid = FIELDS.every((f) => !fieldError(f.key));
  const dirty = FIELDS.some((f) => parsed[f.key] !== info.settings[f.key]);
  const examples = info.examples.map((e) => ({ now: e, next: valid ? suggest(e.distanceKm, parsed) : e }));

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const next = await api.patch<PricingInfo>("/admin/pricing", parsed);
      toast("Pricing save ho gayi. Nayi rides aur nayi bookings par lagegi.");
      onSaved(next);
    } catch (e: any) {
      setErr(e?.message ?? "Save nahi hua");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Pricing ke niyam</h2>
          <span className="muted small">
            {info.updatedAt
              ? `Aakhri badlav: ${info.updatedBy ?? "Admin"}, ${timeAgo(info.updatedAt)}`
              : "Abhi default values chal rahi hain"}
          </span>
        </div>
      </div>

      <div className="pricing-grid">
        {FIELDS.map((f) => {
          const [min, max] = info.limits[f.key];
          const changed = !fieldError(f.key) && parsed[f.key] !== info.settings[f.key];
          const fe = fieldError(f.key);
          return (
            <label key={f.key} className={fe ? "pricing-field has-error" : changed ? "pricing-field changed" : "pricing-field"}>
              <span className="pricing-label">
                {f.label}
                {changed && <span className="badge badge-warn plain">pehle {info.settings[f.key]}</span>}
              </span>
              <span className="pricing-input">
                <input
                  type="number"
                  inputMode="decimal"
                  min={min}
                  max={max}
                  step={f.step}
                  value={form[f.key]}
                  onChange={(e) => setForm((v) => ({ ...v, [f.key]: e.target.value }))}
                />
                <span className="muted small">{f.unit}</span>
              </span>
              <span className={fe ? "field-error small" : "muted small"}>{fe ?? f.help}</span>
            </label>
          );
        })}
      </div>

      <h3 className="pricing-sub">{dirty ? "Badlav ke baad driver ko kya dikhega" : "Driver ko kya dikhta hai"}</h3>
      <div className="example-grid">
        {examples.map(({ now, next }) => {
          const moved = next.recommended !== now.recommended;
          return (
            <div key={now.distanceKm} className="example">
              <span className="example-km">{now.distanceKm} km</span>
              <span className="example-price">
                {formatInr(next.recommended)}
                {moved && <s className="muted small">{formatInr(now.recommended)}</s>}
              </span>
              <span className="muted small">
                {formatInr(next.min)} – {formatInr(next.max)}
              </span>
              <span className="muted small">{next.cap != null ? `Limit ${formatInr(next.cap)}` : "Koi limit nahi"}</span>
            </div>
          );
        })}
      </div>

      {err && <div className="form-error">{err}</div>}
      <div className="pricing-actions">
        <span className="muted small">
          Badlav turant nayi rides, search aur nayi bookings par lagenge. Jo seats pehle se book hain, unka kiraya nahi
          badlega.
        </span>
        <button className="btn btn-ghost" disabled={!dirty || busy} onClick={() => setForm(toForm(info.settings))}>
          Reset
        </button>
        <button className="btn btn-primary" disabled={!dirty || !valid || busy} onClick={save}>
          {busy ? "Save ho raha hai…" : "Save karo"}
        </button>
      </div>
    </section>
  );
}

function toForm(p: PricingSettings) {
  return {
    ratePerKm: String(p.ratePerKm),
    rangePct: String(p.rangePct),
    minFare: String(p.minFare),
    maxRatePerKm: String(p.maxRatePerKm),
  };
}

function EditRidePrice({ ride, onClose, onSaved }: { ride: RidePrice; onClose: () => void; onSaved: () => void }) {
  const run = useAction(onSaved);
  const v = ride.verdict;
  const [value, setValue] = useState(String(v.state === "good" ? ride.pricePerSeat : v.recommended));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const price = Number(value);
  const ok = Number.isInteger(price) && price >= 1 && price <= 100000 && price !== ride.pricePerSeat;
  const booked = ride.seatsTotal - ride.seatsLeft;
  const perKm = ride.distanceKm ? Math.round((price / ride.distanceKm) * 100) / 100 : null;
  const diff = ok ? price - ride.pricePerSeat : 0;

  async function submit() {
    setBusy(true);
    try {
      await run(
        () => api.patch(`/admin/rides/${ride._id}/price`, { pricePerSeat: price, note }),
        `Price ${formatInr(ride.pricePerSeat)} se ${formatInr(price)} kar diya. Driver ko bata diya.`
      );
      onClose();
    } catch {
      // the toast already showed the error
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Ride ka price badlo" onClose={onClose}>
      <p className="muted">
        {ride.from.name} → {ride.to.name}
        <br />
        {formatDateTime(ride.departureAt)} · {ride.distanceKm} km · {ride.driverId?.name ?? "Driver"}
      </p>

      <div className="price-compare">
        <div>
          <span className="muted small">Abhi</span>
          <strong>{formatInr(ride.pricePerSeat)}</strong>
        </div>
        <span className="muted">→</span>
        <div>
          <span className="muted small">Naya</span>
          <strong>{ok ? formatInr(price) : "—"}</strong>
        </div>
        {ok && (
          <span className={diff < 0 ? "badge badge-good plain" : "badge badge-warn plain"}>
            {diff < 0 ? "−" : "+"}
            {formatInr(Math.abs(diff))}
          </span>
        )}
      </div>

      <PriceMeter price={ok ? price : ride.pricePerSeat} v={v} />
      <p className="muted small">
        Theek range {formatInr(v.min)} – {formatInr(v.max)}, recommended {formatInr(v.recommended)}
        {v.cap != null ? `, limit ${formatInr(v.cap)}` : ""}
      </p>

      <div className="price-quick">
        {[
          ["Kam", v.min],
          ["Recommended", v.recommended],
          ["Zyada", v.max],
        ].map(([label, n]) => (
          <button
            key={label}
            className={Number(value) === n ? "btn btn-sm btn-primary" : "btn btn-sm btn-ghost"}
            onClick={() => setValue(String(n))}
          >
            {label} · {formatInr(n as number)}
          </button>
        ))}
      </div>

      <label className="pricing-field">
        <span className="pricing-label">Naya price (₹ / seat)</span>
        <span className="pricing-input">
          <input type="number" min={1} step={5} value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
          {perKm != null && ok && <span className="muted small">₹{perKm}/km</span>}
        </span>
      </label>
      <textarea
        rows={2}
        maxLength={200}
        placeholder="Wajah (driver ko dikhegi), jaise: Is route ke liye price bahut zyada tha"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <ul className="impact-list">
        <li>Driver ko notification jayega{note.trim() ? ", wajah ke saath" : ""}.</li>
        <li>Naya price search aur nayi bookings par turant lagega.</li>
        {booked > 0 && <li>{booked} seat pehle se book hai, unka kiraya nahi badlega.</li>}
      </ul>
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!ok || busy} onClick={submit}>
          {busy ? "Ho raha hai…" : ok ? `${formatInr(price)} set karo` : "Price set karo"}
        </button>
      </div>
    </Dialog>
  );
}

function Tile({ label, value, unit, sub, tone }: { label: string; value: string; unit?: string; sub: string; tone?: "warn" }) {
  return (
    <div className={tone ? `tile tile-${tone}` : "tile"}>
      <span className="tile-label">{label}</span>
      <span className="tile-value">
        {value}
        {unit && <span className="tile-unit">{unit}</span>}
      </span>
      <span className="tile-sub">{tone && <span className="dot-warn" />}{sub}</span>
    </div>
  );
}

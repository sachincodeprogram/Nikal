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
    help: "Isi se driver ko 'Recommended price' dikhta hai. Jaise 4 ho to 100 km ka ₹400 per seat.",
    step: 0.5,
  },
  {
    key: "rangePct",
    label: "Theek price ki range",
    unit: "± %",
    help: "Recommended price ke itne % upar-neeche tak price 'theek' mana jayega.",
    step: 1,
  },
  {
    key: "minFare",
    label: "Minimum kiraya",
    unit: "₹ / seat",
    help: "Chhoti doori ke liye bhi passenger kam se kam itna dega (ride ke poore price se zyada kabhi nahi).",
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
  return {
    distanceKm: km,
    recommended,
    min: roundTo(recommended * (1 - p.rangePct / 100)),
    max: roundTo(recommended * (1 + p.rangePct / 100)),
    cap: p.maxRatePerKm ? Math.max(p.minFare, roundTo(km * p.maxRatePerKm)) : null,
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

  return (
    <>
      <PageHeader
        title="Pricing"
        subtitle="Kiraya kaise banta hai, abhi rides kis price par chal rahi hain, aur price badlo."
      />

      <div className="tiles">
        <Tile label="Khuli rides" value={String(s.openRides)} sub="booking ke liye available" />
        <Tile
          label="Average rate"
          value={s.avgPerKm != null ? `₹${s.avgPerKm}/km` : "—"}
          sub={`Recommended ₹${info.settings.ratePerKm}/km`}
        />
        <Tile label="Mehengi rides" value={String(s.high + s.overCap)} sub={`${s.overCap} limit se upar`} />
        <Tile label="Sasti rides" value={String(s.low)} sub="recommended se kam" />
      </div>

      <SettingsCard info={info} onSaved={(next) => {
        setInfo(next);
        list.reload();
      }} />

      <section className="card">
        <div className="card-head">
          <h2>Abhi chal rahi rides ke price</h2>
          <span className="muted small">Har ride ka price uske route ki doori se compare</span>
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
            <table className="table">
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Departure</th>
                  <th>Driver</th>
                  <th className="num">Doori</th>
                  <th className="num">Price/seat</th>
                  <th className="num">₹/km</th>
                  <th>Recommended</th>
                  <th>Halat</th>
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
                        <span className="muted small block">
                          {r.seatsTotal - r.seatsLeft}/{r.seatsTotal} seats booked
                        </span>
                      </td>
                      <td>{formatDateTime(r.departureAt)}</td>
                      <td>
                        {r.driverId?.name ?? "—"}
                        <span className="muted small block">{contact(r.driverId)}</span>
                      </td>
                      <td className="num">{r.distanceKm} km</td>
                      <td className="num">
                        <strong>{formatInr(r.pricePerSeat)}</strong>
                        {lastEdit && (
                          <span className="muted small block" title={lastEdit.note}>
                            Admin: {formatInr(lastEdit.from)} se, {timeAgo(lastEdit.at)}
                          </span>
                        )}
                      </td>
                      <td className="num">{r.verdict.perKm != null ? `₹${r.verdict.perKm}` : "—"}</td>
                      <td className="nowrap">
                        {formatInr(r.verdict.min)} – {formatInr(r.verdict.max)}
                        {r.verdict.cap != null && <span className="muted small block">limit {formatInr(r.verdict.cap)}</span>}
                      </td>
                      <td>
                        <span className={`badge badge-${st.tone}`}>{st.label}</span>
                      </td>
                      <td className="row-actions">
                        <button className="btn btn-sm btn-ghost" onClick={() => setEditing(r)}>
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

      {editing && <EditRidePrice ride={editing} onClose={() => setEditing(null)} onSaved={reloadAll} />}
    </>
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
  const valid = FIELDS.every((f) => {
    const [min, max] = info.limits[f.key];
    return form[f.key] !== "" && Number.isFinite(parsed[f.key]) && parsed[f.key] >= min && parsed[f.key] <= max;
  });
  const dirty = FIELDS.some((f) => parsed[f.key] !== info.settings[f.key]);
  const examples = valid ? info.examples.map((e) => suggest(e.distanceKm, parsed)) : info.examples;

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
        <h2>Pricing ke niyam</h2>
        <span className="muted small">
          {info.updatedAt ? `Aakhri badlav: ${info.updatedBy ?? "Admin"}, ${timeAgo(info.updatedAt)}` : "Abhi default values chal rahi hain"}
        </span>
      </div>

      <div className="pricing-grid">
        {FIELDS.map((f) => {
          const [min, max] = info.limits[f.key];
          const changed = parsed[f.key] !== info.settings[f.key];
          return (
            <label key={f.key} className="pricing-field">
              <span className="pricing-label">
                {f.label}
                {changed && <span className="badge badge-warn plain">badla</span>}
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
              <span className="muted small">
                {f.help} ({min}–{max}, default {info.defaults[f.key]})
              </span>
            </label>
          );
        })}
      </div>

      <h3 className="pricing-sub">Is hisaab se driver ko kya dikhega</h3>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th className="num">Doori</th>
              <th className="num">Recommended</th>
              <th>Theek range</th>
              <th className="num">Limit</th>
              <th className="num">Min kiraya</th>
            </tr>
          </thead>
          <tbody>
            {examples.map((e) => (
              <tr key={e.distanceKm}>
                <td className="num">{e.distanceKm} km</td>
                <td className="num">
                  <strong>{formatInr(e.recommended)}</strong>
                </td>
                <td>
                  {formatInr(e.min)} – {formatInr(e.max)}
                </td>
                <td className="num">{e.cap != null ? formatInr(e.cap) : "Koi nahi"}</td>
                <td className="num">{formatInr(valid ? parsed.minFare : info.settings.minFare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {err && <div className="form-error">{err}</div>}
      <div className="pricing-actions">
        <span className="muted small">
          Badlav turant nayi rides, search aur nayi bookings par lagenge. Jo seats pehle se book hain, unka kiraya nahi badlega.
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
  const [value, setValue] = useState(String(ride.verdict.state === "good" ? ride.pricePerSeat : ride.verdict.recommended));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const price = Number(value);
  const ok = Number.isInteger(price) && price >= 1 && price !== ride.pricePerSeat;
  const booked = ride.seatsTotal - ride.seatsLeft;
  const v = ride.verdict;
  const perKm = ride.distanceKm ? Math.round((price / ride.distanceKm) * 100) / 100 : null;

  async function submit() {
    setBusy(true);
    try {
      await run(
        () => api.patch(`/admin/rides/${ride._id}/price`, { pricePerSeat: price, note }),
        `Price ${formatInr(ride.pricePerSeat)} se ${formatInr(price)} kar diya. Driver ko bata diya.`
      );
      onClose();
    } catch {
      // toast already shown
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Ride ka price badlo" onClose={onClose}>
      <p className="muted">
        {ride.from.name} → {ride.to.name} · {formatDateTime(ride.departureAt)} · {ride.distanceKm} km
      </p>
      <div className="price-facts">
        <span>Abhi ka price</span>
        <strong>{formatInr(ride.pricePerSeat)} / seat</strong>
        <span>Recommended</span>
        <span>
          {formatInr(v.recommended)} ({formatInr(v.min)} – {formatInr(v.max)})
          {v.cap != null ? ` · limit ${formatInr(v.cap)}` : ""}
        </span>
      </div>
      <div className="price-quick">
        {[v.min, v.recommended, v.max].map((n) => (
          <button key={n} className="btn btn-sm btn-ghost" onClick={() => setValue(String(n))}>
            {formatInr(n)}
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
      <p className="muted small">
        Driver ko notification jayega.
        {booked > 0 ? ` ${booked} seat pehle se book hai, unka kiraya nahi badlega.` : ""} Naya price nayi bookings par lagega.
      </p>
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!ok || busy} onClick={submit}>
          {busy ? "Ho raha hai…" : `${formatInr(ok ? price : ride.pricePerSeat)} set karo`}
        </button>
      </div>
    </Dialog>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className="tile-value">{value}</span>
      <span className="tile-sub">{sub}</span>
    </div>
  );
}

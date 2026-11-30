import { Check, CircleAlert, Loader2, Pencil, UserMinus, X, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import LevelSelect from "../../../../components/LevelSelect";

const card = { background: "var(--color-surface)", border: "1px solid var(--color-brand-court)", borderRadius: "var(--radius-card)" };
const label = { fontSize: 13.5, fontWeight: 600, color: "var(--color-text-dark)" };
const muted = { fontSize: 13, color: "var(--color-text-muted)" };

/** The host edits the session: name, levels, cap, fee, notes. */
const EditForm = ({ form, error, onField, onSave, onCancel, isSaving }) => (
  <form onSubmit={onSave} className="space-y-3" noValidate>
    <label className="block space-y-1.5">
      <span style={label}>Name</span>
      <Input className="h-11" maxLength={100} value={form.title} onChange={(e) => onField("title", e.target.value)} />
    </label>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="block space-y-1.5">
        <span style={label}>Lowest level</span>
        <LevelSelect value={form.minLevel} onChange={(v) => onField("minLevel", v)} label="Lowest level" />
      </label>
      <label className="block space-y-1.5">
        <span style={label}>Highest level</span>
        <LevelSelect value={form.maxLevel} onChange={(v) => onField("maxLevel", v)} label="Highest level" />
      </label>
      <label className="block space-y-1.5">
        <span style={label}>Most players</span>
        <Input className="h-11" inputMode="numeric" value={form.capacity} onChange={(e) => onField("capacity", e.target.value.replace(/\D/g, ""))} />
      </label>
      <label className="block space-y-1.5">
        <span style={label}>Fee per player (₱, optional)</span>
        <Input className="h-11" inputMode="decimal" value={form.fee} onChange={(e) => onField("fee", e.target.value)} placeholder="Free" />
      </label>
    </div>
    <label className="block space-y-1.5">
      <span style={label}>Notes for players (optional)</span>
      <Textarea rows={2} maxLength={500} value={form.description} onChange={(e) => onField("description", e.target.value)} />
    </label>
    {error && (
      <p role="alert" className="m-0 flex items-start gap-2" style={{ fontSize: 13.5, color: "var(--color-error)" }}>
        <CircleAlert className="size-4 shrink-0 mt-0.5" />
        {error}
      </p>
    )}
    <div className="flex gap-2">
      <Button type="submit" disabled={isSaving}>
        {isSaving && <Loader2 className="animate-spin" />}
        Save
      </Button>
      <Button type="button" variant="outline" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  </form>
);

/** PLAN-009: players asking to join — the host confirms or declines each. */
const Requests = ({ requests, open, onAnswer, answeringCode }) => (
  <div className="p-3 -mx-1 rounded-xl" style={{ background: "var(--color-surface-sunken)" }}>
    <div className="mb-1.5 px-1" style={label}>
      Asking to join ({requests.length})
    </div>
    <ul className="m-0 p-0 list-none space-y-1">
      {requests.map((p) => {
        const busy = answeringCode === p.signupCode;
        return (
          <li key={p.signupCode} className="flex items-center gap-3 px-1 py-1.5 flex-wrap">
            <span className="min-w-0 flex-1">
              <span className="block truncate" style={{ fontSize: 14, fontWeight: 500, color: "var(--color-text-dark)" }}>
                {p.name}
              </span>
              <span style={muted}>
                {p.level ? `${p.level} · ` : ""}asked {p.asked}
              </span>
            </span>
            {open && (
              <span className="flex gap-2 shrink-0">
                <Button size="sm" onClick={() => onAnswer(p, true)} disabled={busy} aria-label={`Confirm ${p.name}`}>
                  {busy ? <Loader2 className="animate-spin" /> : <Check />}
                  Confirm
                </Button>
                <Button size="sm" variant="outline" onClick={() => onAnswer(p, false)} disabled={busy} aria-label={`Decline ${p.name}`}>
                  <X />
                  Decline
                </Button>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  </div>
);

/**
 * PLAN-009 — on the page of a session the player hosts on their booking: the
 * requests to join (confirm or decline), the players by full name (take one
 * off), edit the session, or cancel it. The court booking stays theirs either way.
 */
const HostPanel = ({
  open,
  fee,
  players,
  requests,
  onAnswer,
  answeringCode,
  editing,
  editError,
  onEditStart,
  onEditCancel,
  onEditField,
  onEditSave,
  isSavingEdit,
  onRemove,
  removingCode,
  onCancelSession,
  isCancellingSession,
}) => (
  <section className="p-4 space-y-4" style={card}>
    <div>
      <div style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 600, color: "var(--color-text-dark)" }}>You're hosting</div>
      <div style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
        {fee
          ? `Players ask to join and you confirm them. Collect ${fee} from each at the court — the app doesn't take payment.`
          : "It's free. Share the link — players ask to join and you confirm them."}
      </div>
    </div>

    {editing ? (
      <EditForm form={editing} error={editError} onField={onEditField} onSave={onEditSave} onCancel={onEditCancel} isSaving={isSavingEdit} />
    ) : (
      <>
        {requests.length > 0 && <Requests requests={requests} open={open} onAnswer={onAnswer} answeringCode={answeringCode} />}
        <div>
          <div className="mb-1.5" style={label}>
            Players ({players.length})
          </div>
          {players.length === 0 ? (
            <p className="m-0" style={muted}>
              Nobody confirmed yet.
            </p>
          ) : (
            <ul className="m-0 p-0 list-none divide-y" style={{ borderColor: "var(--color-line)" }}>
              {players.map((p) => (
                <li key={p.signupCode} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" style={{ fontSize: 14, color: "var(--color-text-dark)" }}>
                      {p.name}
                    </span>
                    {p.level && <span style={muted}>{p.level}</span>}
                  </span>
                  {open && (
                    <Button size="sm" variant="ghost" onClick={() => onRemove(p)} disabled={removingCode === p.signupCode} aria-label={`Take ${p.name} off the list`}>
                      {removingCode === p.signupCode ? <Loader2 className="animate-spin" /> : <UserMinus />}
                      Take off
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        {open && (
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" onClick={onEditStart}>
              <Pencil />
              Edit session
            </Button>
            <Button variant="outline" onClick={onCancelSession} disabled={isCancellingSession} style={{ color: "var(--color-error)" }}>
              {isCancellingSession ? <Loader2 className="animate-spin" /> : <XCircle />}
              Cancel session
            </Button>
          </div>
        )}
      </>
    )}
  </section>
);

export default HostPanel;

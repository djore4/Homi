"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { db } from "@/lib/db";
import { ago } from "@/lib/notices";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Note, NoteColor } from "@/lib/types";
import { useAsync } from "@/lib/useAsync";
import { useHousehold } from "./AppShell";
import { Avatar } from "./Avatar";
import { ConfirmButton } from "./DeleteButton";
import { Icon } from "./Icons";
import { Modal } from "./Modal";
import { ErrorCard, Skeleton } from "./Skeleton";
import { useToast } from "./Toast";

/* ---------- cores (post-its) ---------- */

export const NOTE_COLORS: Record<NoteColor, { label: string; hex: string }> = {
  yellow: { label: "Amarelo", hex: "#f5c542" },
  pink: { label: "Rosa", hex: "#f08bb0" },
  green: { label: "Verde", hex: "#7fd19b" },
  blue: { label: "Azul", hex: "#7fb4f0" },
  purple: { label: "Lilás", hex: "#b59cf2" },
  gray: { label: "Cinza", hex: "#b4bcc6" },
};

const noteBg = (c: NoteColor) => `color-mix(in srgb, ${NOTE_COLORS[c].hex} 34%, var(--card))`;
const noteBorder = (c: NoteColor) => `color-mix(in srgb, ${NOTE_COLORS[c].hex} 55%, var(--line))`;

/* ---------- prazo ---------- */

const EXPIRY: { key: string; label: string; at: () => string | null }[] = [
  { key: "none", label: "Sem prazo", at: () => null },
  {
    key: "today",
    label: "Hoje",
    at: () => {
      const d = new Date();
      d.setHours(23, 59, 59, 0);
      return d.toISOString();
    },
  },
  { key: "3d", label: "3 dias", at: () => new Date(Date.now() + 3 * 864e5).toISOString() },
  { key: "7d", label: "1 semana", at: () => new Date(Date.now() + 7 * 864e5).toISOString() },
];

function expiryLabel(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  const h = ms / 36e5;
  if (h < 1) return "desaparece já";
  const end = new Date(iso);
  const today = new Date();
  if (end.toDateString() === today.toDateString()) return "desaparece hoje";
  const days = Math.ceil(h / 24);
  return days === 1 ? "desaparece amanhã" : `desaparece em ${days} dias`;
}

/* ---------- markdown mínimo ---------- */

const INLINE = /(\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\s][^*\n]*\*|https?:\/\/[^\s)]+)/g;

function Inline({ text }: { text: string }) {
  const parts = text.split(INLINE);
  return (
    <>
      {parts.map((p, i) => {
        if (!p) return null;
        if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <strong key={i}>{p.slice(2, -2)}</strong>;
        if (p.startsWith("~~") && p.endsWith("~~") && p.length > 4) return <s key={i} className="opacity-70">{p.slice(2, -2)}</s>;
        if (p.startsWith("*") && p.endsWith("*") && p.length > 2) return <em key={i}>{p.slice(1, -1)}</em>;
        if (/^https?:\/\//.test(p))
          return (
            <a key={i} href={p} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="break-all underline underline-offset-2">
              {p.replace(/^https?:\/\/(www\.)?/, "")}
            </a>
          );
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

const CHECK = /^(\s*)(?:- )?\[( |x|X)\] ?(.*)$/;

/** Texto da nota formatado. `onToggle(linha)` marca/desmarca uma caixa `[ ]`. */
export function NoteText({ body, onToggle }: { body: string; onToggle?: (line: number) => void }) {
  const lines = body.split("\n");
  return (
    <div className="space-y-1 text-[0.95rem] leading-snug [overflow-wrap:anywhere]">
      {lines.map((line, i) => {
        const chk = line.match(CHECK);
        if (chk) {
          const on = chk[2] !== " ";
          return (
            <div key={i} className="flex items-start gap-2">
              <button
                type="button"
                aria-label={on ? "Desmarcar" : "Marcar"}
                disabled={!onToggle}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggle?.(i);
                }}
                className={`mt-[0.1rem] grid h-[1.1rem] w-[1.1rem] shrink-0 place-items-center rounded-md border-2 transition active:scale-90 ${
                  on ? "border-transparent bg-ink/70 text-card" : "border-ink/35"
                }`}
              >
                {on && <Icon name="check" className="h-3 w-3" strokeWidth={3.2} />}
              </button>
              <span className={on ? "line-through opacity-55" : ""}>
                <Inline text={chk[3]} />
              </span>
            </div>
          );
        }
        const h = line.match(/^(#{1,2}) (.*)$/);
        if (h) return <p key={i} className={`font-bold tracking-tight ${h[1].length === 1 ? "text-lg" : "text-base"}`}><Inline text={h[2]} /></p>;
        const li = line.match(/^\s*[-•] (.*)$/);
        if (li)
          return (
            <div key={i} className="flex gap-2 pl-0.5">
              <span className="mt-[0.55rem] h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-60" />
              <span><Inline text={li[1]} /></span>
            </div>
          );
        const ol = line.match(/^\s*(\d+)[.)] (.*)$/);
        if (ol)
          return (
            <div key={i} className="flex gap-1.5">
              <span className="shrink-0 font-semibold tabular-nums opacity-70">{ol[1]}.</span>
              <span><Inline text={ol[2]} /></span>
            </div>
          );
        if (!line.trim()) return <div key={i} className="h-2" />;
        return <p key={i}><Inline text={line} /></p>;
      })}
    </div>
  );
}

function toggleLine(body: string, line: number): string {
  const lines = body.split("\n");
  lines[line] = lines[line].replace(/\[( |x|X)\]/, (_m, c) => (c === " " ? "[x]" : "[ ]"));
  return lines.join("\n");
}

/* ---------- editor ---------- */

const BLOCK_PREFIX = /^(\s*)(- \[[ xX]\] |\[[ xX]\] |- |• |\d+[.)] )/;

function Editor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<[number, number] | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 420)}px`;
    if (pending.current) {
      el.setSelectionRange(...pending.current);
      pending.current = null;
    }
  }, [value]);

  function apply(next: string, selStart: number, selEnd = selStart) {
    pending.current = [selStart, selEnd];
    onChange(next);
    ref.current?.focus();
  }

  /** **negrito**, *itálico*, ~~riscado~~ à volta da seleção (ou tira, se já lá estiver). */
  function wrap(mark: string) {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const before = value.slice(0, a);
    const sel = value.slice(a, b);
    const after = value.slice(b);
    if (before.endsWith(mark) && after.startsWith(mark)) {
      apply(before.slice(0, -mark.length) + sel + after.slice(mark.length), a - mark.length, b - mark.length);
    } else {
      apply(before + mark + sel + mark + after, a + mark.length, b + mark.length);
    }
  }

  /** Prefixo no início das linhas selecionadas (# título, - lista, [ ] caixa). Repetir tira. */
  function prefix(p: string) {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const start = value.lastIndexOf("\n", a - 1) + 1;
    const endIdx = value.indexOf("\n", b);
    const end = endIdx === -1 ? value.length : endIdx;
    const lines = value.slice(start, end).split("\n");
    const all = lines.every((l) => l.startsWith(p));
    const changed = lines.map((l) => (all ? l.slice(p.length) : p + l.replace(BLOCK_PREFIX, "$1").replace(/^#{1,2} /, ""))).join("\n");
    const next = value.slice(0, start) + changed + value.slice(end);
    apply(next, start + changed.length);
  }

  /** Enter numa lista continua a lista; Enter numa linha de lista vazia termina-a. */
  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    const el = e.currentTarget;
    const a = el.selectionStart;
    if (a !== el.selectionEnd) return;
    const start = value.lastIndexOf("\n", a - 1) + 1;
    const line = value.slice(start, a);
    const m = line.match(BLOCK_PREFIX);
    if (!m) return;
    e.preventDefault();
    if (line.trim() === m[0].trim()) {
      // linha só com o marcador: termina a lista
      apply(value.slice(0, start) + value.slice(a), start);
      return;
    }
    let p = m[0];
    const num = p.match(/^(\s*)(\d+)([.)]) $/);
    if (num) p = `${num[1]}${Number(num[2]) + 1}${num[3]} `;
    p = p.replace(/\[[xX]\]/, "[ ]");
    apply(value.slice(0, a) + "\n" + p + value.slice(a), a + 1 + p.length);
  }

  const tools: { label: string; title: string; run: () => void; cls?: string }[] = [
    { label: "B", title: "Negrito", run: () => wrap("**"), cls: "font-extrabold" },
    { label: "I", title: "Itálico", run: () => wrap("*"), cls: "italic font-serif" },
    { label: "S", title: "Riscado", run: () => wrap("~~"), cls: "line-through" },
    { label: "T", title: "Título", run: () => prefix("# "), cls: "font-bold" },
    { label: "•", title: "Lista", run: () => prefix("- ") },
    { label: "☐", title: "Caixa para marcar", run: () => prefix("[ ] ") },
  ];

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-card focus-within:border-accent focus-within:shadow-[0_0_0_4px_var(--accent-soft)]">
      <div className="flex gap-1 border-b border-line bg-soft/60 p-1.5" role="toolbar" aria-label="Formatação">
        {tools.map((t) => (
          <button
            key={t.title}
            type="button"
            title={t.title}
            aria-label={t.title}
            onMouseDown={(e) => e.preventDefault()} // mantém a seleção no texto
            onClick={t.run}
            className={`grid h-9 w-9 place-items-center rounded-xl text-[0.95rem] text-muted transition hover:bg-card hover:text-ink active:scale-95 ${t.cls ?? ""}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        autoFocus
        rows={5}
        placeholder={"Escreve aqui…\n\n[ ] coisas para marcar\n- listas, **negrito**, *itálico*"}
        aria-label="Texto da nota"
        className="block w-full resize-none bg-transparent px-4 py-3 text-base leading-snug outline-none placeholder:text-muted/60"
      />
    </div>
  );
}

/* ---------- janela de criar/editar ---------- */

function NoteModal({
  note,
  open,
  onClose,
  onSaved,
}: {
  note: Note | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [body, setBody] = useState("");
  const [color, setColor] = useState<NoteColor>("yellow");
  const [pinned, setPinned] = useState(false);
  const [expiry, setExpiry] = useState("keep");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBody(note?.body ?? "");
    setColor(note?.color ?? "yellow");
    setPinned(note?.pinned ?? false);
    setExpiry(note ? "keep" : "none");
  }, [open, note]);

  async function save() {
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      const exp = EXPIRY.find((x) => x.key === expiry);
      const expiresAt = exp ? exp.at() : undefined; // "keep" = não mexer
      if (note) await db.updateNote(note.id, { body: body.trimEnd(), color, pinned, ...(expiresAt !== undefined ? { expiresAt } : {}) });
      else await db.addNote({ body: body.trimEnd(), color, pinned, expiresAt: expiresAt ?? null });
      toast(note ? "Nota guardada" : "Nota afixada 📌");
      onSaved();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Não foi possível guardar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={note ? "Editar nota" : "Nova nota"}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
        }}
        className="space-y-4"
      >
        <Editor value={body} onChange={setBody} />

        <div>
          <p className="label">Cor</p>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(NOTE_COLORS) as NoteColor[]).map((c) => (
              <button
                key={c}
                type="button"
                aria-label={NOTE_COLORS[c].label}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={`h-9 w-9 rounded-full border-2 transition hover:scale-105 ${color === c ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""}`}
                style={{ background: noteBg(c), borderColor: noteBorder(c) }}
              />
            ))}
          </div>
        </div>

        <div>
          <p className="label">Apagar sozinha</p>
          <div className="seg" role="group" aria-label="Prazo da nota">
            {note && (
              <button type="button" aria-pressed={expiry === "keep"} onClick={() => setExpiry("keep")}>
                {note.expiresAt ? "Manter" : "Sem prazo"}
              </button>
            )}
            {EXPIRY.filter((x) => !(note && !note.expiresAt && x.key === "none")).map((x) => (
              <button key={x.key} type="button" aria-pressed={expiry === x.key} onClick={() => setExpiry(x.key)}>
                {x.label}
              </button>
            ))}
          </div>
          {note?.expiresAt && expiry === "keep" && <p className="mt-1.5 px-1 text-xs text-muted">{expiryLabel(note.expiresAt)}</p>}
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-2xl bg-soft px-4 py-3">
          <span className="text-sm font-semibold">📌 Fixar no topo</span>
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
        </label>

        <button className="btn w-full" disabled={!body.trim() || busy}>
          {note ? "Guardar" : "Afixar nota"}
        </button>
      </form>

      {note && (
        <>
          <div className="my-5 h-px bg-line" />
          <ConfirmButton
            title="Apagar nota?"
            message="A nota sai da parede para os dois. Não dá para desfazer."
            action={async () => {
              await db.removeNote(note.id);
              toast("Nota apagada");
              onSaved();
              onClose();
            }}
            className="btn btn-ghost-danger w-full"
          >
            <Icon name="trash" className="h-4 w-4" /> Apagar nota
          </ConfirmButton>
        </>
      )}
    </Modal>
  );
}

/* ---------- parede ---------- */

export function NotesWall() {
  const toast = useToast();
  const { users } = useHousehold();
  const { data: notes, error, reload } = useAsync(() => db.notes(), []);
  const [editing, setEditing] = useState<Note | null>(null);
  const [open, setOpen] = useState(false);
  const [local, setLocal] = useState<Record<string, string>>({}); // caixas marcadas antes de o servidor responder

  // tempo real: o que a outra pessoa escreve aparece logo
  useEffect(() => {
    const s = supabaseBrowser();
    const ch = s
      .channel("casa-notes")
      .on("postgres_changes", { event: "*", schema: "public", table: "casa_notes" }, () => reload())
      .subscribe();
    return () => {
      s.removeChannel(ch);
    };
  }, [reload]);

  useEffect(() => setLocal({}), [notes]);

  if (error)
    return (
      <ErrorCard
        message={/casa_notes/.test(error) ? "As notas ainda não estão ativas na base de dados (falta a migração casa_notes)." : error}
      />
    );

  const openNew = () => {
    setEditing(null);
    setOpen(true);
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={openNew}
        className="card flex w-full items-center gap-3 p-4 text-left text-muted transition hover:-translate-y-0.5 hover:border-accent/40"
      >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent">
          <Icon name="plus" className="h-5 w-5" strokeWidth={2.4} />
        </span>
        <span className="flex-1">Escreve um recado, uma ideia, um rascunho…</span>
      </button>

      {!notes ? (
        <div className="columns-1 gap-3 sm:columns-2 lg:columns-3">
          {["h-28", "h-40", "h-24"].map((h) => (
            <Skeleton key={h} className={`mb-3 break-inside-avoid ${h}`} />
          ))}
        </div>
      ) : notes.length === 0 ? (
        <div className="card p-8 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 rotate-[-3deg] place-items-center rounded-2xl text-2xl" style={{ background: noteBg("yellow") }}>
            🗒️
          </div>
          <p className="font-bold">A parede está vazia</p>
          <p className="text-sm text-muted">Recados para a outra pessoa, o código do portão, a lista de ideias para o fim de semana…</p>
        </div>
      ) : (
        <div className="columns-1 gap-3 sm:columns-2 lg:columns-3">
          {notes.map((n, idx) => {
            const body = local[n.id] ?? n.body;
            const author = n.author ? users[n.author] : undefined;
            return (
              <article
                key={n.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setEditing(n);
                  setOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.target === e.currentTarget) {
                    setEditing(n);
                    setOpen(true);
                  }
                }}
                className="group relative mb-3 cursor-pointer break-inside-avoid rounded-[1.25rem] border p-4 pb-3 text-ink shadow-[var(--shadow)] transition duration-200 hover:z-10 hover:rotate-0 hover:shadow-[var(--shadow-lg)]"
                style={{
                  background: noteBg(n.color),
                  borderColor: noteBorder(n.color),
                  transform: `rotate(${n.pinned ? 0 : idx % 3 === 0 ? -0.6 : idx % 3 === 1 ? 0.5 : -0.2}deg)`,
                }}
              >
                {n.pinned && (
                  <span className="absolute -top-2 right-4 text-lg drop-shadow-sm" aria-label="Fixada">
                    📌
                  </span>
                )}
                <NoteText
                  body={body}
                  onToggle={async (line) => {
                    const next = toggleLine(body, line);
                    setLocal((l) => ({ ...l, [n.id]: next }));
                    try {
                      await db.updateNote(n.id, { body: next });
                    } catch (e) {
                      setLocal((l) => ({ ...l, [n.id]: n.body }));
                      toast(e instanceof Error ? e.message : "Não foi possível guardar");
                    }
                  }}
                />
                <div className="mt-3 flex items-center gap-2 text-[0.72rem] font-medium opacity-65">
                  {author && <Avatar name={author.name} color={author.color} size="xs" />}
                  <span className="truncate">
                    {author?.name ? `${author.name} · ` : ""}
                    {ago(n.updatedAt)}
                  </span>
                  {n.expiresAt && (
                    <span className="ml-auto shrink-0 rounded-full bg-black/5 px-2 py-0.5 dark:bg-white/10">⏳ {expiryLabel(n.expiresAt)}</span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <NoteModal note={editing} open={open} onClose={() => setOpen(false)} onSaved={reload} />
    </div>
  );
}

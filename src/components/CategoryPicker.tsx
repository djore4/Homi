"use client";

import { useState, type FormEvent } from "react";
import {
  EMOJI_CHOICES,
  OTHER,
  addCategory,
  firstEmoji,
  removeCategory,
  updateCategory,
  useCategories,
  type CategoryInfo,
} from "@/lib/categories";
import type { Category } from "@/lib/types";
import { Icon } from "./Icons";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

/** Grelha de categorias + "Nova" (nome e emoji) + "Gerir" (mudar nome/emoji, apagar). */
export function CategoryPicker({ value, onChange }: { value: Category; onChange: (c: Category) => void }) {
  const cats = useCategories();
  const [editing, setEditing] = useState<CategoryInfo | "new" | null>(null);
  const [manage, setManage] = useState(false);

  return (
    <section className="card p-5">
      <div className="mb-2 flex items-center justify-between">
        <p className="label !mb-0">Categoria</p>
        <button type="button" onClick={() => setManage(true)} className="chip hover:text-ink">
          Gerir
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {cats.map((c) => {
          const on = value === c.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(c.id)}
              className={`flex flex-col items-center gap-1 rounded-2xl border px-2 py-3 text-xs font-semibold transition active:scale-[0.97] ${
                on ? "text-ink" : "border-line text-muted hover:bg-soft"
              }`}
              style={on ? { borderColor: c.color, background: `color-mix(in srgb, ${c.color} 14%, transparent)` } : undefined}
            >
              <span className="text-xl leading-none">{c.emoji}</span>
              <span className="max-w-full truncate">{c.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="flex flex-col items-center gap-1 rounded-2xl border border-dashed border-line px-2 py-3 text-xs font-semibold text-muted transition hover:bg-soft active:scale-[0.97]"
        >
          <Icon name="plus" className="h-5 w-5" />
          <span>Nova</span>
        </button>
      </div>

      <Modal open={manage} onClose={() => setManage(false)} title="Categorias">
        <ul className="divide-y divide-line">
          {cats.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2.5">
              <span
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-lg"
                style={{ background: `color-mix(in srgb, ${c.color} 16%, transparent)` }}
              >
                {c.emoji}
              </span>
              <span className="flex-1 truncate font-semibold">{c.label}</span>
              <button type="button" className="chip hover:text-ink" onClick={() => setEditing(c)}>
                Editar
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn mt-4 w-full" onClick={() => setEditing("new")}>
          <Icon name="plus" className="h-4 w-4" /> Nova categoria
        </button>
      </Modal>

      {editing && (
        <CategoryEditor
          cat={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(c) => {
            setEditing(null);
            if (c && !manage) onChange(c.id);
          }}
          onRemoved={(id) => {
            setEditing(null);
            if (value === id) onChange(OTHER);
          }}
        />
      )}
    </section>
  );
}

function CategoryEditor({
  cat,
  onClose,
  onSaved,
  onRemoved,
}: {
  cat: CategoryInfo | null;
  onClose: () => void;
  onSaved: (c: CategoryInfo | null) => void;
  onRemoved: (id: Category) => void;
}) {
  const toast = useToast();
  const [label, setLabel] = useState(cat?.label ?? "");
  const [emoji, setEmoji] = useState(cat?.emoji ?? "");
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation(); // o portal não impede que o submit chegue ao formulário da despesa
    if (!label.trim()) return setErro("Dá um nome à categoria.");
    if (!emoji) return setErro("Escolhe um emoji.");
    setBusy(true);
    setErro("");
    try {
      if (cat) {
        await updateCategory(cat.id, { label, emoji });
        toast("Categoria atualizada");
        onSaved(null);
      } else {
        const c = await addCategory(label, emoji);
        toast(`${c.emoji} ${c.label} criada`);
        onSaved(c);
      }
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível guardar.");
      setBusy(false);
    }
  }

  async function remove() {
    if (!cat) return;
    setBusy(true);
    try {
      await removeCategory(cat.id);
      toast("Categoria apagada");
      onRemoved(cat.id);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível apagar.");
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={cat ? "Editar categoria" : "Nova categoria"}>
      <form onSubmit={save} className="space-y-4">
        <div className="flex items-end gap-3">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-soft text-3xl" aria-hidden>
            {emoji || "❔"}
          </span>
          <div className="flex-1">
            <label className="label" htmlFor="cat-label">Nome</label>
            <input
              id="cat-label"
              className="input"
              value={label}
              maxLength={30}
              autoFocus={!cat}
              autoComplete="off"
              placeholder="Ex.: Educação, Animais…"
              onChange={(e) => {
                setLabel(e.target.value);
                setErro("");
              }}
            />
          </div>
        </div>

        <div>
          <p className="label">Emoji</p>
          <div className="grid grid-cols-8 gap-1.5">
            {EMOJI_CHOICES.map((em) => (
              <button
                key={em}
                type="button"
                aria-pressed={emoji === em}
                onClick={() => {
                  setEmoji(em);
                  setErro("");
                }}
                className={`grid aspect-square place-items-center rounded-xl text-xl transition active:scale-95 ${
                  emoji === em ? "bg-accent-soft ring-2 ring-[var(--accent)]" : "hover:bg-soft"
                }`}
              >
                {em}
              </button>
            ))}
          </div>
          <input
            className="input mt-3"
            value={custom}
            placeholder="Ou escreve/cola outro emoji"
            aria-label="Outro emoji"
            onChange={(e) => {
              setCustom(e.target.value);
              const em = firstEmoji(e.target.value);
              if (em) setEmoji(em);
              setErro("");
            }}
          />
        </div>

        {erro && (
          <p className="rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm font-medium text-danger">{erro}</p>
        )}

        <button className="btn w-full" disabled={busy}>
          {busy ? "A guardar…" : cat ? "Guardar" : "Criar categoria"}
        </button>

        {cat && cat.id !== OTHER &&
          (confirmDel ? (
            <div className="space-y-2 rounded-2xl bg-soft p-3 text-sm">
              <p className="text-muted">
                As despesas de <b className="text-ink">{cat.label}</b> passam para <b className="text-ink">Outros</b>.
              </p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-ghost-danger flex-1" disabled={busy} onClick={remove}>
                  Apagar
                </button>
                <button type="button" className="chip flex-1 justify-center hover:text-ink" onClick={() => setConfirmDel(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-ghost-danger w-full" onClick={() => setConfirmDel(true)}>
              <Icon name="trash" className="h-4 w-4" /> Apagar categoria
            </button>
          ))}
      </form>
    </Modal>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icons";

// Trava o scroll da página por trás (também no iPhone, onde overflow:hidden não chega) e devolve-a ao mesmo
// sítio. Contado ao nível do módulo: com janelas sobrepostas (ex.: confirmação "Apagar" por cima de um prato)
// só a primeira guarda o estado original e só a última o repõe, seja qual for a ordem em que fecham.
let locks = 0;
let saved: { y: number; style: Record<"overflow" | "position" | "top" | "left" | "right", string> } | null = null;

function lockScroll() {
  if (locks++ > 0) return;
  const b = document.body.style;
  const y = window.scrollY;
  saved = { y, style: { overflow: b.overflow, position: b.position, top: b.top, left: b.left, right: b.right } };
  Object.assign(b, { overflow: "hidden", position: "fixed", top: `-${y}px`, left: "0", right: "0" });
}

function unlockScroll() {
  if (locks === 0 || --locks > 0 || !saved) return;
  Object.assign(document.body.style, saved.style);
  window.scrollTo(0, saved.y);
  saved = null;
}

/** Folha inferior no telemóvel, janela centrada no ecrã grande. Fecha com Esc ou toque fora. */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** fixo no fundo da folha, sempre visível; com ele a folha tem altura fixa e só o meio faz scroll */
  footer?: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // o onClose muda a cada render de quem chama: guardado num ref para os efeitos só correrem ao abrir/fechar
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    lockScroll();
    return unlockScroll;
  }, [open]);

  if (!open || !mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-6">
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[3px] anim-fade" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative w-full sm:max-w-md bg-card border border-line rounded-t-[1.75rem] sm:rounded-[1.75rem] p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-[var(--shadow-lg)] anim-sheet ${footer ? "flex h-[90dvh] flex-col sm:h-[min(90dvh,48rem)]" : "max-h-[90dvh] overflow-y-auto"}`}
      >
        <div className="sm:hidden mx-auto -mt-2 mb-4 h-1.5 w-10 rounded-full bg-line" />
        {title && (
          <div className="flex items-center justify-between gap-3 mb-5">
            <h2 className="text-lg font-bold tracking-tight">{title}</h2>
            <button type="button" onClick={onClose} className="icon-btn -mr-2" aria-label="Fechar">
              <Icon name="x" />
            </button>
          </div>
        )}
        {footer ? (
          <>
            <div data-modal-body className="-mx-6 min-h-0 flex-1 overflow-y-auto overscroll-contain px-6">
              {children}
            </div>
            <div className="-mx-6 border-t border-line px-6 pt-4">{footer}</div>
          </>
        ) : (
          children
        )}
      </div>
    </div>,
    document.body,
  );
}

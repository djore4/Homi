import Link from "next/link";

/** Despesas e contratos vivem no mesmo separador: o mês (gastos) e os compromissos (contratos e despesas fixas). */
export function ExpensesTabs({ active }: { active: "mes" | "contratos" }) {
  return (
    <div className="seg w-full max-w-sm" role="group" aria-label="Despesas do mês ou contratos">
      <Link href="/" aria-current={active === "mes" ? "page" : undefined} className={tab(active === "mes")}>
        🧾 Despesas do mês
      </Link>
      <Link href="/contratos/" aria-current={active === "contratos" ? "page" : undefined} className={tab(active === "contratos")}>
        📄 Contratos e fixas
      </Link>
    </div>
  );
}

// o .seg estiliza botões com aria-pressed; aqui são links, com o mesmo aspeto
const tab = (on: boolean) =>
  `inline-flex items-center justify-center gap-2 rounded-[0.8rem] px-2 py-[0.55rem] text-[0.85rem] font-semibold transition ${on ? "bg-card text-ink shadow-[var(--shadow)]" : "text-muted hover:text-ink"}`;

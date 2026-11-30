import { useSyncExternalStore } from "react";

/**
 * Modo privado: oculta valores monetários absolutos (totais, saldos, valores investidos,
 * ganhos em €, quantidades detidas). Percentagens e cotações de mercado ficam visíveis.
 * Preferência por dispositivo (localStorage).
 */
const KEY = "casa-hide-money";
export const MASK = "•••••";

let hidden = (() => {
  try {
    return typeof window !== "undefined" && localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
})();
const subs = new Set<() => void>();

export const moneyHidden = () => hidden;

export function setMoneyHidden(v: boolean) {
  hidden = v;
  try {
    if (v) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // sem localStorage: vale só nesta visita
  }
  subs.forEach((f) => f());
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

/** Faz o componente voltar a desenhar quando o modo muda. Usar no topo de cada página com valores. */
export const useMoneyHidden = () => useSyncExternalStore(subscribe, moneyHidden, () => false);

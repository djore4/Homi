export type UserId = "a" | "b";

/** Quem pagou: um dos dois (entra na conta corrente) ou a conta conjunta (só relatório). */
export type Payer = UserId | "joint";

export type Category =
  | "luz"
  | "gas"
  | "agua"
  | "internet"
  | "telemovel"
  | "renda"
  | "condominio"
  | "seguros"
  | "impostos"
  | "supermercado"
  | "restaurantes"
  | "takeaway"
  | "transportes"
  | "combustivel"
  | "portagens"
  | "carro"
  | "saude"
  | "farmacia"
  | "ginasio"
  | "beleza"
  | "roupa"
  | "casa"
  | "manutencao"
  | "limpeza"
  | "eletronica"
  | "streaming"
  | "lazer"
  | "viagens"
  | "educacao"
  | "criancas"
  | "animais"
  | "presentes"
  | "doacoes"
  | "poupanca"
  | "outros";

export interface Expense {
  id: string;
  description: string; // fornecedor / descrição
  category: Category;
  amount: number; // EUR, total da fatura
  date: string; // ISO yyyy-mm-dd (data da fatura)
  paidBy: Payer;
  splitPct: number; // % suportada pelo pagador (50 = a meias); ignorado na conta conjunta
  file?: string; // nome do ficheiro em data/uploads
  supplierNif?: string; // NIF do emitente (lido do QR da fatura)
  source: "manual" | "ia" | "fixa";
  recurringId?: string; // lançada a partir de uma despesa fixa
  createdAt: string;
}

/** Despesa fixa mensal: lançada automaticamente no dia 1 de cada mês. */
export interface RecurringExpense {
  id: string;
  description: string;
  category: Category;
  amount: number;
  paidBy: Payer;
  splitPct: number;
  startMonth: string; // yyyy-mm
  lastMonth?: string; // yyyy-mm, último mês lançado
  active: boolean;
}

/** Contrato ou fidelização (internet, telemóvel, seguros, ginásio…). */
export interface Contract {
  id: string;
  provider: string;
  category: Category;
  holder: Payer; // quem é o titular (quem tem de ligar para cancelar)
  supplierNif?: string;
  monthlyPrice?: number;
  startDate?: string; // yyyy-mm-dd
  endDate?: string; // fim da fidelização / próxima renovação
  autoRenew: boolean;
  renewMonths: number;
  noticeDays: number;
  customerNumber?: string;
  notes?: string;
  file?: string;
  recurringId?: string;
  active: boolean;
}

/** Algo que uma pessoa fez (gerado por triggers na base de dados) e que aparece nos avisos da outra. */
export interface Activity {
  id: string;
  actor: UserId;
  kind: string;
  emoji: string;
  title: string;
  body: string;
  href: string;
  n: number;
  updatedAt: string;
}

export interface Settlement {
  id: string;
  from: UserId; // quem pagou
  to: UserId; // quem recebeu
  amount: number;
  date: string;
}

export type RecurUnit = "day" | "week" | "month";

/** "every": a cada N dias/semanas/meses · "times": N vezes por semana/mês. */
export interface Recurrence {
  mode: "every" | "times";
  unit: RecurUnit;
  n: number;
}

export interface ListItem {
  id: string;
  text: string;
  done: boolean;
  note?: string;
  recur?: Recurrence;
  /** Quando um item recorrente feito volta a "por fazer". */
  reappearAt?: string;
}

export interface HomeList {
  id: string;
  name: string;
  emoji: string;
  items: ListItem[];
  createdAt: string;
}

export type NoteColor = "yellow" | "pink" | "green" | "blue" | "purple" | "gray";

export interface Note {
  id: string;
  /** texto com markdown mínimo: **negrito**, *itálico*, ~~riscado~~, # título, - lista, [ ] caixa */
  body: string;
  color: NoteColor;
  pinned: boolean;
  author?: UserId;
  /** a nota desaparece depois desta data */
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DB {
  expenses: Expense[];
  settlements: Settlement[];
  lists: HomeList[];
}

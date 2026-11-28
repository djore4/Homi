import type { Category } from "./types";

export const CATEGORIES: Record<
  Category,
  { label: string; emoji: string; color: string }
> = {
  luz: { label: "Luz", emoji: "💡", color: "#f5b82e" },
  gas: { label: "Gás", emoji: "🔥", color: "#ef6a4c" },
  agua: { label: "Água", emoji: "💧", color: "#3b9ae1" },
  internet: { label: "Internet / TV", emoji: "📡", color: "#7c6cf0" },
  telemovel: { label: "Telemóvel", emoji: "📱", color: "#c25ce0" },
  renda: { label: "Renda / Prestação", emoji: "🏠", color: "#2f9e8f" },
  condominio: { label: "Condomínio", emoji: "🏢", color: "#5b7083" },
  seguros: { label: "Seguros", emoji: "🛡️", color: "#8a6d3b" },
  impostos: { label: "Impostos (IMI/IUC)", emoji: "🧾", color: "#a0522d" },
  supermercado: { label: "Supermercado", emoji: "🛒", color: "#4caf50" },
  restaurantes: { label: "Restaurantes / Café", emoji: "🍽️", color: "#e8863a" },
  takeaway: { label: "Takeaway / Delivery", emoji: "🛵", color: "#d9534f" },
  transportes: { label: "Transportes", emoji: "🚌", color: "#3f7cac" },
  combustivel: { label: "Combustível", emoji: "⛽", color: "#6b4e9b" },
  portagens: { label: "Portagens / Estacionamento", emoji: "🅿️", color: "#607d8b" },
  carro: { label: "Carro (manutenção)", emoji: "🚗", color: "#455a64" },
  saude: { label: "Saúde", emoji: "💊", color: "#e0567f" },
  farmacia: { label: "Farmácia", emoji: "⚕️", color: "#26a69a" },
  ginasio: { label: "Ginásio / Desporto", emoji: "🏋️", color: "#00897b" },
  beleza: { label: "Beleza / Cabeleireiro", emoji: "💇", color: "#ec6fa8" },
  roupa: { label: "Roupa / Calçado", emoji: "👕", color: "#7e57c2" },
  casa: { label: "Casa / Decoração", emoji: "🛋️", color: "#b08968" },
  manutencao: { label: "Obras / Reparações", emoji: "🔧", color: "#8d6e63" },
  limpeza: { label: "Limpeza / Higiene", emoji: "🧽", color: "#4db6ac" },
  eletronica: { label: "Eletrónica", emoji: "💻", color: "#546e7a" },
  streaming: { label: "Streaming / Subscrições", emoji: "📺", color: "#e53935" },
  lazer: { label: "Lazer / Cinema", emoji: "🎬", color: "#ab47bc" },
  viagens: { label: "Viagens / Férias", emoji: "✈️", color: "#039be5" },
  educacao: { label: "Educação", emoji: "🎓", color: "#3949ab" },
  criancas: { label: "Crianças", emoji: "🧸", color: "#ffb300" },
  animais: { label: "Animais", emoji: "🐾", color: "#795548" },
  presentes: { label: "Presentes", emoji: "🎁", color: "#d81b60" },
  doacoes: { label: "Donativos", emoji: "🤝", color: "#43a047" },
  poupanca: { label: "Poupança / Investimento", emoji: "🏦", color: "#1e88e5" },
  outros: { label: "Outros", emoji: "📦", color: "#9aa5b1" },
};

export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[];

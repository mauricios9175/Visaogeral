// Tipos e regras da Prospecção que a tela também usa (sem nada de servidor aqui).

/** Situação do lead: perdido/ganho continua na etapa onde aconteceu (para saber onde se perde mais). */
export type Status = "aberto" | "ganho" | "perdido";
export const STATUS: { id: Status; nome: string }[] = [
  { id: "aberto", nome: "Em aberto" }, { id: "ganho", nome: "Ganho" }, { id: "perdido", nome: "Perdido" },
];
export type Etapa = { id: string; nome: string };

export type Anotacao = { id: string; texto: string; em: string; sistema?: boolean };

export type Lead = {
  id: string;
  nome: string;
  empresa: string | null;
  telefone: string | null;
  email: string | null;
  instagram: string | null;
  site: string | null;
  cidade: string | null;
  nicho: string | null;
  origem: string | null;
  valor: number | null;
  etapa: string;
  status: Status;
  status_em: string | null;   // quando ganhou/perdeu
  ordem: number;
  proximo_contato: string | null;
  motivo_perda: string | null;
  cliente_id: string | null;
  anotacoes: Anotacao[];
  etapa_em: string;
  criado_em: string;
  atualizado_em: string;
};

/** Campos que a tela pode mudar num lead. */
export const CAMPOS_LEAD = [
  "nome", "empresa", "telefone", "email", "instagram", "site", "cidade", "nicho", "origem",
  "valor", "proximo_contato", "motivo_perda",
] as const;
export type CampoLead = (typeof CAMPOS_LEAD)[number];
export type MudancaLead = Partial<Pick<Lead, CampoLead>>;

export const ETAPAS_PADRAO: Etapa[] = [
  { id: "novo", nome: "Novo lead" },
  { id: "contato", nome: "Primeiro contato" },
  { id: "reuniao", nome: "Reunião marcada" },
  { id: "proposta", nome: "Proposta enviada" },
  { id: "negociacao", nome: "Negociação" },
];

export const MOTIVOS_SUGERIDOS = ["Preço", "Sem verba agora", "Fechou com outro", "Parou de responder", "Sem perfil", "Vai fazer sozinho"];

/** Filtro da tela (como os filtros de um CRM). Vazio = qualquer. */
export type Filtro = {
  status: Status | "todos";
  etapa: string;
  origem: string;
  nicho: string;
  cidade: string;
  passo: "" | "hoje" | "sem";          // falar hoje/atrasado; sem próximo passo
  criado: "" | "7" | "30" | "90" | "mes";
  valorMin: string;
};
export const FILTRO_PADRAO: Filtro = { status: "aberto", etapa: "", origem: "", nicho: "", cidade: "", passo: "", criado: "", valorMin: "" };
export type FiltroSalvo = { id: string; nome: string; filtro: Filtro };

export const ORIGENS_SUGERIDAS = ["Indicação", "Instagram", "Prospecção ativa", "WhatsApp", "LinkedIn", "Site", "Evento", "Anúncio"];

/** Tarefas de um lead são tarefas normais do painel (aparecem em Tarefas/Hoje) com este link. */
export const linkDoLead = (id: string) => `/prospeccao?lead=${id}`;
export const leadDoLink = (link?: string) => (link?.startsWith("/prospeccao?lead=") ? link.slice("/prospeccao?lead=".length) : null);

/** Número para o wa.me: só dígitos, com 55 quando vier só DDD + número. */
export function whatsappDe(tel: string | null) {
  const d = (tel ?? "").replace(/\D/g, "");
  if (!d) return null;
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
}

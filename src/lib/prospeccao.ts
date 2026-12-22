import "server-only";
import { db } from "./db";
import { CAMPOS_LEAD, ETAPAS_PADRAO, type Anotacao, type Etapa, type Lead, type MudancaLead, type TipoEtapa } from "./prospeccao-tipos";

// Prospecção: Kanban dos leads do próprio gestor (não é um CRM inteiro: etapas, contato, anotações e tarefas).
// Leads na tabela prospeccao_leads; etapas em configuracoes ("prospeccao_etapas"); tarefas são as tarefas do painel.

const CHAVE_ETAPAS = "prospeccao_etapas";
const TABELA = "prospeccao_leads";

/** A tabela ainda não foi criada no Supabase (falta rodar o SQL). */
export class SemTabela extends Error {}

function erroDoBanco(e: { message: string; code?: string } | null) {
  if (!e) return;
  if (e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message)) throw new SemTabela(e.message);
  throw new Error(e.message);
}

export async function lerEtapas(): Promise<Etapa[]> {
  const { data } = await db().from("configuracoes").select("valor").eq("chave", CHAVE_ETAPAS).maybeSingle();
  const v = data?.valor;
  return Array.isArray(v) && v.length ? (v as Etapa[]) : ETAPAS_PADRAO;
}

/** Salva as etapas (nomes, ordem, novas). Uma etapa com leads não pode sumir. */
export async function salvarEtapas(etapas: Etapa[]) {
  const tipos: TipoEtapa[] = ["aberta", "ganho", "perdido"];
  const limpas = etapas
    .map((e) => ({ id: String(e.id || crypto.randomUUID()).slice(0, 60), nome: String(e.nome ?? "").trim().slice(0, 60), tipo: tipos.includes(e.tipo) ? e.tipo : "aberta" }))
    .filter((e) => e.nome);
  if (!limpas.length) throw new Error("Deixe pelo menos uma etapa.");
  if (new Set(limpas.map((e) => e.id)).size !== limpas.length) throw new Error("Etapas repetidas.");
  const ficam = new Set(limpas.map((e) => e.id));
  const saem = (await lerEtapas()).filter((e) => !ficam.has(e.id)).map((e) => e.id);
  if (saem.length) {
    const { count, error } = await db().from(TABELA).select("id", { count: "exact", head: true }).in("etapa", saem);
    erroDoBanco(error);
    if (count) throw new Error("Uma etapa que você tirou ainda tem leads. Mova os leads antes de apagar a etapa.");
  }
  const { error } = await db().from("configuracoes").upsert({ chave: CHAVE_ETAPAS, valor: limpas, atualizado_em: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return limpas;
}

export async function listarLeads(): Promise<Lead[]> {
  const { data, error } = await db().from(TABELA).select("*").order("ordem").limit(2000);
  erroDoBanco(error);
  return ((data ?? []) as Lead[]).map((l) => ({ ...l, valor: l.valor == null ? null : Number(l.valor), anotacoes: Array.isArray(l.anotacoes) ? l.anotacoes : [] }));
}

async function lerLead(id: string): Promise<Lead> {
  const { data, error } = await db().from(TABELA).select("*").eq("id", id).maybeSingle();
  erroDoBanco(error);
  if (!data) throw new Error("Lead não encontrado (talvez tenha sido apagado).");
  return data as Lead;
}

const nota = (texto: string, sistema = false): Anotacao => ({ id: crypto.randomUUID(), texto: texto.slice(0, 5000), em: new Date().toISOString(), ...(sistema ? { sistema: true } : {}) });

/** Deixa só os campos conhecidos, com o tipo certo. */
function limpar(m: MudancaLead) {
  const fora: Record<string, string | number | null> = {};
  for (const c of CAMPOS_LEAD) {
    if (!(c in m)) continue;
    const v = m[c] as unknown;
    if (c === "valor") {
      const n = v === null || v === "" ? null : Number(String(v).replace(/\./g, "").replace(",", "."));
      fora.valor = n != null && Number.isFinite(n) ? n : null;
    } else if (c === "proximo_contato") {
      fora.proximo_contato = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    } else {
      fora[c] = typeof v === "string" ? v.trim().slice(0, c === "motivo_perda" ? 1000 : 300) || null : null;
    }
  }
  if ("nome" in fora && !fora.nome) throw new Error("O lead precisa de um nome.");
  return fora;
}

export async function criarLead(m: MudancaLead & { etapa?: string }) {
  const etapas = await lerEtapas();
  const etapa = etapas.find((e) => e.id === m.etapa)?.id ?? etapas[0].id;
  const campos = limpar(m);
  if (!campos.nome) throw new Error("O lead precisa de um nome.");
  // entra no topo da coluna
  const { data: primeiro } = await db().from(TABELA).select("ordem").eq("etapa", etapa).order("ordem").limit(1).maybeSingle();
  const { data, error } = await db().from(TABELA).insert({
    ...campos, etapa, ordem: (primeiro?.ordem ?? 1000) - 1000,
    anotacoes: [nota(`Lead criado em "${etapas.find((e) => e.id === etapa)?.nome}".`, true)],
  }).select("*").single();
  erroDoBanco(error);
  return data as Lead;
}

export async function mudarLead(id: string, m: MudancaLead) {
  const campos = limpar(m);
  const { data, error } = await db().from(TABELA).update({ ...campos, atualizado_em: new Date().toISOString() }).eq("id", id).select("*").single();
  erroDoBanco(error);
  return data as Lead;
}

/** Move para outra etapa (ou outra posição na mesma), registrando a mudança nas anotações. */
export async function moverLead(id: string, etapa: string, ordem: number) {
  const etapas = await lerEtapas();
  const nova = etapas.find((e) => e.id === etapa);
  if (!nova) throw new Error("Etapa não existe mais. Recarregue a página.");
  const lead = await lerLead(id);
  const mudou = lead.etapa !== etapa;
  const agora = new Date().toISOString();
  const { data, error } = await db().from(TABELA).update({
    etapa, ordem: Number.isFinite(ordem) ? ordem : 0, atualizado_em: agora,
    ...(mudou ? {
      etapa_em: agora,
      anotacoes: [...(Array.isArray(lead.anotacoes) ? lead.anotacoes : []), nota(`Movido de "${etapas.find((e) => e.id === lead.etapa)?.nome ?? lead.etapa}" para "${nova.nome}".`, true)],
    } : {}),
  }).eq("id", id).select("*").single();
  erroDoBanco(error);
  return data as Lead;
}

export async function anotar(id: string, texto: string) {
  const t = texto.trim();
  if (!t) throw new Error("Escreva a anotação.");
  const lead = await lerLead(id);
  const { data, error } = await db().from(TABELA)
    .update({ anotacoes: [...(Array.isArray(lead.anotacoes) ? lead.anotacoes : []), nota(t)], atualizado_em: new Date().toISOString() })
    .eq("id", id).select("*").single();
  erroDoBanco(error);
  return data as Lead;
}

export async function apagarAnotacao(id: string, anotacaoId: string) {
  const lead = await lerLead(id);
  const { data, error } = await db().from(TABELA)
    .update({ anotacoes: (lead.anotacoes ?? []).filter((a) => a.id !== anotacaoId) })
    .eq("id", id).select("*").single();
  erroDoBanco(error);
  return data as Lead;
}

export async function excluirLead(id: string) {
  const { error } = await db().from(TABELA).delete().eq("id", id);
  erroDoBanco(error);
}

/** Lead fechado vira cliente do painel (nome = empresa ou contato; nicho junto). */
export async function virarCliente(id: string) {
  const lead = await lerLead(id);
  if (lead.cliente_id) return { lead, clienteId: lead.cliente_id };
  const { data: cliente, error } = await db().from("clientes")
    .insert({ nome: lead.empresa || lead.nome, nicho: lead.nicho })
    .select("id").single();
  if (error) throw new Error(error.message);
  const { data, error: e2 } = await db().from(TABELA).update({
    cliente_id: cliente.id, atualizado_em: new Date().toISOString(),
    anotacoes: [...(lead.anotacoes ?? []), nota("Virou cliente do painel.", true)],
  }).eq("id", id).select("*").single();
  erroDoBanco(e2);
  return { lead: data as Lead, clienteId: cliente.id as string };
}

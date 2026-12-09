import "server-only";
import { db } from "../db";
import { diasAtras, hojeISO } from "../datas";
import { camposDoNegocio, campanhaDoNegocio, idNegocio, listarFunis, listarNegocios, utmsDoNegocioRd, type FunilRd } from "./rd";
import { camposDoLead, idEtapaKommo, listarFunisKommo, listarLeadsKommo, nomesKommo, STATUS_GANHO, STATUS_PERDIDO, utmsDoLead } from "./kommo";
import {
  atribuicaoDoContato, atribuicoesDaOportunidade, camposDaOportunidade, listarFunisHL, listarOportunidades, motivosDePerdaHL, nomesCamposHL, type CursorHL, type OportunidadeApi,
  SemPermissaoContatos, utmsDe, type Atribuicao, type Utms,
} from "./highlevel";

export type TipoCrm = "rd_crm" | "highlevel" | "kommo";

export const NOME_CRM: Record<TipoCrm, string> = {
  rd_crm: "RD Station CRM",
  highlevel: "Ávora (HighLevel)",
  kommo: "Kommo",
};

export type ConexaoCrm = {
  cliente_id: string;
  tipo: TipoCrm;
  token: string;
  subdominio: string | null;
  location_id: string | null;   // HighLevel/Ávora: ID da subconta
  pipeline_id: string | null;
  pipeline_nome: string | null;
  etapa_qualificado: string | null;
  etapa_qualificado_nome: string | null;
  etapa_qualificado_ordem: number | null;
  fontes_anuncio: string[] | null;
  ultima_sync: string | null;
  ultimo_erro: string | null;
};

/** Negócio no formato comum do painel, venha de qual CRM vier. */
type NegocioNormalizado = {
  idExterno: string;
  nome: string | null;
  criado_em: string;
  fechado_em: string | null;
  etapa_id: string | null;
  etapa_nome: string | null;
  pipeline_id_api: string | null;
  ganho: boolean | null;
  valor: number;
  origem: string | null;
  campanha: string | null;
  responsavel: string | null;
  campos: Record<string, string> | null;
  motivoPerda: string | null;
  utms: Utms | null;
  // v: versão da leitura do contato (2 = já inclui os campos personalizados do contato)
  atribuicao: { primeiro: Atribuicao | null; ultimo: Atribuicao | null; v?: number } | null;
  contatoId: string | null;
};

/**
 * Motivo de perda da oportunidade do Ávora: o motivo cadastrado (lostReasonId → nome) ou, se a subconta usa um
 * campo personalizado para isso (ex.: "Motivo da perda"), o valor dele.
 */
function motivoDe(o: OportunidadeApi, motivos: Map<string, string>, campos: Record<string, string> | null) {
  // o nome pode vir junto na oportunidade; senão, pelo id na lista de motivos da subconta
  const direto = typeof o.lostReason === "string" ? o.lostReason : o.lostReason?.name;
  if (direto?.trim()) return direto.trim();
  const id = o.lostReasonId ?? (typeof o.lostReason === "object" ? o.lostReason?.id : null);
  if (id && motivos.get(id)) return motivos.get(id)!;
  const campo = Object.entries(campos ?? {}).find(([k]) => /motivo.*perd|perd.*motivo|lost.?reason/i.test(k));
  return campo?.[1]?.trim() || null;
}

/** Funis e etapas do CRM da conexão (também serve para testar a conexão). */
export function listarFunisCrm(c: Pick<ConexaoCrm, "tipo" | "token" | "location_id" | "subdominio">): Promise<FunilRd[]> {
  if (c.tipo === "rd_crm") return listarFunis(c.token);
  if (c.tipo === "kommo") return listarFunisKommo(c.token, c.subdominio);
  if (c.tipo === "highlevel") {
    if (!c.location_id) throw new Error("Informe o ID da subconta do Ávora.");
    return listarFunisHL(c.token, c.location_id);
  }
  throw new Error(`${NOME_CRM[c.tipo]} ainda não está disponível.`);
}

async function buscarNegocios(c: ConexaoCrm, dias: number, lote?: { cursor: CursorHL | null; maxPaginas: number }): Promise<{ negocios: NegocioNormalizado[]; cursor: CursorHL | null }> {
  if (c.tipo === "rd_crm") {
    const negocios = await listarNegocios(c.token, diasAtras(dias), hojeISO(), null);
    return { cursor: null, negocios: negocios.map((d) => ({
      idExterno: idNegocio(d),
      nome: d.name ?? null,
      criado_em: d.created_at,
      fechado_em: d.closed_at ?? null,
      etapa_id: idNegocio(d.deal_stage) || null,
      etapa_nome: d.deal_stage?.name ?? null,
      pipeline_id_api: idNegocio(d.deal_pipeline) || null,
      ganho: d.win ?? null,
      valor: Number(d.amount_total ?? 0) || 0,
      origem: d.deal_source?.name ?? null,
      campanha: campanhaDoNegocio(d),
      responsavel: d.user?.name ?? null,
      campos: camposDoNegocio(d),
      // RD: motivo de perda escolhido na lista; senão o campo antigo ou a anotação da perda
      motivoPerda: d.win === false
        ? d.deal_lost_reason?.name?.trim() || (typeof d.lost_reason === "string" ? d.lost_reason : d.lost_reason?.name)?.trim() || d.deal_lost_note?.trim() || null
        : null,
      utms: utmsDoNegocioRd(d),
      atribuicao: null,
      contatoId: null,
    })) };
  }
  if (c.tipo === "highlevel" && c.location_id) {
    const [{ itens: ops, cursor }, nomes, motivos] = await Promise.all([
      listarOportunidades(c.token, c.location_id, diasAtras(dias), lote ?? {}),
      nomesCamposHL(c.token, c.location_id),
      motivosDePerdaHL(c.token, c.location_id),
    ]);
    return { cursor, negocios: ops.map((o) => ({
      idExterno: o.id,
      nome: o.name ?? o.contact?.name ?? null,
      criado_em: o.createdAt,
      fechado_em: o.status === "won" || o.status === "lost" || o.status === "abandoned" ? o.lastStatusChangeAt ?? o.updatedAt ?? null : null,
      etapa_id: o.pipelineStageId ?? null,
      etapa_nome: null,
      pipeline_id_api: o.pipelineId ?? null,
      ganho: o.status === "won" ? true : o.status === "lost" || o.status === "abandoned" ? false : null,
      valor: Number(o.monetaryValue ?? 0) || 0,
      origem: o.source || o.contact?.source || null,
      campanha: null,
      responsavel: null,
      campos: camposDaOportunidade(o, nomes),
      motivoPerda: o.status === "lost" || o.status === "abandoned" ? motivoDe(o, motivos, camposDaOportunidade(o, nomes)) : null,
      ...(() => {
        const atrib = atribuicoesDaOportunidade(o);
        return { atribuicao: atrib, utms: utmsDe(atrib?.primeiro) ?? utmsDe(atrib?.ultimo) };
      })(),
      contatoId: o.contactId ?? o.contact?.id ?? null,
    })) };
  }
  if (c.tipo === "kommo") {
    const [leads, { motivos, usuarios }] = await Promise.all([
      listarLeadsKommo(c.token, c.subdominio, diasAtras(dias), hojeISO()),
      nomesKommo(c.token, c.subdominio),
    ]);
    return { cursor: null, negocios: leads.map((l) => {
      const campos = camposDoLead(l);
      const utms = utmsDoLead(l);
      const ganho = l.status_id === STATUS_GANHO ? true : l.status_id === STATUS_PERDIDO ? false : null;
      // origem: campo "Origem"/"Fonte" do lead, senão a utm_source, senão a primeira etiqueta
      const campoOrigem = Object.entries(campos ?? {}).find(([k]) => /^(origem|fonte|canal|source)\b/i.test(k.trim()))?.[1];
      return {
        idExterno: String(l.id),
        nome: l.name || null,
        criado_em: new Date(l.created_at * 1000).toISOString(),
        fechado_em: l.closed_at ? new Date(l.closed_at * 1000).toISOString() : null,
        etapa_id: idEtapaKommo(l.pipeline_id, l.status_id),
        etapa_nome: ganho === true ? "Venda ganha" : ganho === false ? "Venda perdida" : null,
        pipeline_id_api: String(l.pipeline_id),
        ganho,
        valor: Number(l.price ?? 0) || 0,
        origem: campoOrigem || utms?.source || campos?.Etiquetas?.split(", ")[0] || null,
        campanha: utms?.campaign ?? null,
        responsavel: (l.responsible_user_id && usuarios.get(l.responsible_user_id)) || null,
        campos,
        motivoPerda: ganho === false
          ? l._embedded?.loss_reason?.[0]?.name?.trim() || (l.loss_reason_id ? motivos.get(l.loss_reason_id) : null)
            || Object.entries(campos ?? {}).find(([k]) => /motivo.*perd|perd.*motivo|loss/i.test(k))?.[1] || null
          : null,
        utms,
        atribuicao: null,
        contatoId: null,
      };
    }) };
  }
  throw new Error(`${NOME_CRM[c.tipo]} ainda não está disponível.`);
}

/** Avisos da última sincronização por cliente (ex.: token sem permissão de contatos). */
export const avisosUtm = new Map<string, string>();

/** A coluna do SQL 0020 existe? Sem ela, salva os negócios sem o motivo de perda. */
let temColunaMotivo: boolean | null = null;
async function colunaMotivo() {
  if (temColunaMotivo === null) {
    const { error } = await db().from("crm_negocios").select("motivo_perda").limit(1);
    temColunaMotivo = !error;
  }
  return temColunaMotivo;
}

let temColunasUtm: boolean | null = null;
async function colunasUtm() {
  if (temColunasUtm === null) {
    const { error } = await db().from("crm_negocios").select("utm_source").limit(1);
    temColunasUtm = !error;
  }
  return temColunasUtm;
}

// Limite de contatos consultados por sincronização (o HighLevel aceita ~100 chamadas a cada 10 s).
const MAX_CONTATOS_POR_SYNC = 300;

/**
 * HighLevel/Ávora: quando a oportunidade não traz a atribuição, lê do contato (primeiro e último acesso).
 * Contatos já consultados antes não são consultados de novo: reaproveita o que está no banco.
 * Devolve um aviso (ex.: token sem permissão de contatos) ou null.
 */
async function completarUtmsPeloContato(c: ConexaoCrm, negocios: NegocioNormalizado[], maxContatos = MAX_CONTATOS_POR_SYNC): Promise<string | null> {
  type Salvo = { id: string; campos: Record<string, string> | null; atribuicao: NegocioNormalizado["atribuicao"] } & Record<`utm_${"source" | "medium" | "campaign" | "content" | "term"}`, string | null>;
  const ids = negocios.map((n) => `${c.tipo}:${n.idExterno}`);
  const salvos = new Map<string, Salvo>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await db().from("crm_negocios")
      .select("id, campos, utm_source, utm_medium, utm_campaign, utm_content, utm_term, atribuicao")
      .in("id", ids.slice(i, i + 300)).eq("utm_buscada", true);
    if (error) return null; // SQL 0011 não rodou: segue sem UTMs do contato
    for (const r of (data ?? []) as Salvo[]) salvos.set(r.id, r);
  }
  const faltando: NegocioNormalizado[] = [];
  for (const n of negocios) {
    if (n.utms?.campaign || n.utms?.content) continue; // a oportunidade já trouxe a UTM
    const s = salvos.get(`${c.tipo}:${n.idExterno}`);
    if (s && s.atribuicao?.v === 2) {
      // contato já lido antes: reaproveita a atribuição e os campos do contato guardados
      n.atribuicao = s.atribuicao;
      n.utms = { source: s.utm_source, medium: s.utm_medium, campaign: s.utm_campaign, content: s.utm_content, term: s.utm_term };
      if (!Object.values(n.utms).some(Boolean)) n.utms = null;
      n.campos = { ...(s.campos ?? {}), ...(n.campos ?? {}) };
    } else if (n.contatoId) {
      faltando.push(n);
    }
  }
  if (!faltando.length || maxContatos <= 0) return null;
  // mais recentes primeiro; o resto fica para as próximas sincronizações
  faltando.sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  const fila = faltando.slice(0, maxContatos);
  const nomesContato = await nomesCamposHL(c.token, c.location_id ?? "", "contact");
  const cache = new Map<string, Awaited<ReturnType<typeof atribuicaoDoContato>>>();
  let aviso: string | null = null;
  async function trabalhador() {
    for (let n = fila.shift(); n && !aviso; n = fila.shift()) {
      try {
        if (!cache.has(n.contatoId!)) cache.set(n.contatoId!, await atribuicaoDoContato(c.token, n.contatoId!));
        const contato = cache.get(n.contatoId!) ?? null;
        n.atribuicao = { primeiro: contato?.primeiro ?? null, ultimo: contato?.ultimo ?? null, v: 2 };
        // o ÚLTIMO acesso do contato: o primeiro pode ser um anúncio de anos atrás (o contato voltou por outro
        // anúncio e virou uma oportunidade nova), e aparecia na qualificação um anúncio que não existe mais
        n.utms = n.utms ?? utmsDoContato(n.atribuicao);
        // campos do contato entram junto com os da oportunidade (os da oportunidade têm prioridade)
        const doContato = camposDaOportunidade({ customFields: contato?.campos ?? [] }, nomesContato);
        if (doContato) n.campos = { ...doContato, ...(n.campos ?? {}) };
      } catch (e) {
        if (e instanceof SemPermissaoContatos) aviso = "o token do Ávora não tem permissão para ler contatos (escopo contacts.readonly)";
        // outros erros: tenta de novo na próxima sincronização
      }
    }
  }
  await Promise.all([trabalhador(), trabalhador(), trabalhador(), trabalhador()]);
  return aviso;
}

/** Traz os negócios de um cliente criados ou fechados nos últimos `dias` dias. */
/** `maxContatos`: quantos contatos consultar para completar as UTMs (0 = só reaproveita o que já está no banco). */
export async function sincronizarCrmCliente(c: ConexaoCrm, dias: number, maxContatos = MAX_CONTATOS_POR_SYNC) {
  return (await sincronizarCrmLote(c, dias, maxContatos)).linhas;
}

/**
 * Igual a sincronizarCrmCliente, mas em partes quando o CRM tem muitos negócios (Ávora com milhares de oportunidades):
 * passe `lote` para ler até `maxPaginas` páginas a partir do cursor; o cursor devolvido continua na próxima chamada.
 */
export async function sincronizarCrmLote(
  c: ConexaoCrm, dias: number, maxContatos = MAX_CONTATOS_POR_SYNC, lote?: { cursor: CursorHL | null; maxPaginas: number },
): Promise<{ linhas: number; cursor: CursorHL | null }> {
  const banco = db();
  try {
    const funis = await listarFunisCrm(c);
    // etapa → funil, nome e ordem (o negócio nem sempre informa o funil diretamente)
    const etapas = new Map(
      funis.flatMap((f) => f.etapas.map((e) => [e.id, { ordem: e.ordem, nome: e.nome, funilId: f.id, funilNome: f.nome }] as const)),
    );
    // Sempre todos os funis: leads entram por um funil (ex.: SDR) e podem passar para outro (consultores).
    const { negocios, cursor } = await buscarNegocios(c, dias, lote);
    const avisoUtm = c.tipo === "highlevel" && (await colunasUtm()) ? await completarUtmsPeloContato(c, negocios, maxContatos) : null;
    const agora = new Date().toISOString();
    // sem o SQL 0011 as colunas de UTM não existem: salva o resto normalmente
    const comUtm = await colunasUtm();
    const comMotivo = await colunaMotivo();
    const linhas = negocios.map((n) => {
      const e = n.etapa_id ? etapas.get(n.etapa_id) : undefined;
      return {
        id: `${c.tipo}:${n.idExterno}`,
        cliente_id: c.cliente_id,
        pipeline_id: e?.funilId ?? n.pipeline_id_api,
        pipeline_nome: e?.funilNome ?? null,
        nome: n.nome,
        criado_em: n.criado_em,
        fechado_em: n.fechado_em,
        etapa_id: n.etapa_id,
        etapa_nome: n.etapa_nome ?? e?.nome ?? null,
        etapa_ordem: e?.ordem ?? null,
        ganho: n.ganho,
        valor: n.valor,
        origem: n.origem,
        campanha: n.campanha,
        responsavel: n.responsavel,
        campos: n.campos,
        ...(comMotivo && { motivo_perda: n.motivoPerda }),
        ...(comUtm && {
          utm_source: n.utms?.source ?? null,
          utm_medium: n.utms?.medium ?? null,
          utm_campaign: n.utms?.campaign ?? null,
          utm_content: n.utms?.content ?? null,
          utm_term: n.utms?.term ?? null,
          atribuicao: n.atribuicao,
          // RD: não há o que buscar no contato; HighLevel: marcado quando a atribuição já foi lida
          utm_buscada: c.tipo !== "highlevel" || !!n.atribuicao || n.utms != null,
        }),
        atualizado_em: agora,
      };
    });
    for (let i = 0; i < linhas.length; i += 500) {
      const { error } = await banco.from("crm_negocios").upsert(linhas.slice(i, i + 500), { onConflict: "id" });
      if (error) throw new Error(error.message);
    }
    await banco.from("crm_conexoes").update({ ultima_sync: agora, ultimo_erro: null }).eq("cliente_id", c.cliente_id);
    if (avisoUtm) avisosUtm.set(c.cliente_id, avisoUtm);
    else avisosUtm.delete(c.cliente_id);
    return { linhas: linhas.length, cursor };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await banco.from("crm_conexoes").update({ ultimo_erro: msg }).eq("cliente_id", c.cliente_id);
    throw new Error(msg);
  }
}

/** Sincroniza o CRM de todos os clientes conectados. Devolve os erros por cliente. */
export async function sincronizarCrms(dias: number) {
  const banco = db();
  const { data: conexoes } = await banco.from("crm_conexoes")
    .select("*, clientes!inner(nome, ativo)").eq("clientes.ativo", true);
  const erros: string[] = [];
  let negocios = 0;
  for (const c of (conexoes ?? []) as (ConexaoCrm & { clientes: { nome: string } | null })[]) {
    try {
      negocios += await sincronizarCrmCliente(c, dias);
    } catch (e) {
      erros.push(`CRM ${c.clientes?.nome ?? c.cliente_id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return { negocios, erros };
}

/** UTMs de uma atribuição lida do contato: o último acesso (o mais perto da oportunidade); sem ele, o primeiro. */
export function utmsDoContato(a: { primeiro?: Atribuicao | null; ultimo?: Atribuicao | null } | null | undefined): Utms | null {
  return utmsDe(a?.ultimo) ?? utmsDe(a?.primeiro);
}

/**
 * Uma vez: refaz as UTMs dos negócios do Ávora que vieram do contato (estavam no primeiro acesso, agora no último).
 * Usa a atribuição já guardada no banco (não chama o Ávora). Para no tempo dado e continua na próxima vez.
 */
export async function recalcularToqueContatoUmaVez(orcamentoMs = 60_000) {
  const marca = "migracao:hl_ultimo_toque";
  const banco = db();
  const { data: feito } = await banco.from("configuracoes").select("chave").eq("chave", marca).maybeSingle();
  if (feito) return;
  const inicio = Date.now();
  type Linha = { id: string; cliente_id: string; atribuicao: { primeiro?: Atribuicao | null; ultimo?: Atribuicao | null } | null } & Record<`utm_${keyof Utms}`, string | null>;
  const linhas: Linha[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await banco.from("crm_negocios")
      .select("id, cliente_id, atribuicao, utm_source, utm_medium, utm_campaign, utm_content, utm_term")
      .like("id", "highlevel:%").eq("atribuicao->>v", "2").order("id").range(de, de + 999);
    if (error) return; // sem o SQL 0011: nada a fazer
    linhas.push(...((data ?? []) as Linha[]));
    if (!data || data.length < 1000) break;
  }
  const mudar = linhas.map((l) => {
    const u = utmsDoContato(l.atribuicao);
    const novo = { utm_source: u?.source ?? null, utm_medium: u?.medium ?? null, utm_campaign: u?.campaign ?? null, utm_content: u?.content ?? null, utm_term: u?.term ?? null };
    const igual = (Object.keys(novo) as (keyof typeof novo)[]).every((k) => (l[k] ?? null) === novo[k]);
    return igual ? null : { id: l.id, cliente: l.cliente_id, novo };
  }).filter((x) => x !== null);
  const clientes = new Set<string>();
  let completo = true;
  async function trabalhador() {
    for (let x = mudar.shift(); x; x = mudar.shift()) {
      if (Date.now() - inicio > orcamentoMs) { completo = false; return; }
      const { error } = await banco.from("crm_negocios").update(x.novo).eq("id", x.id);
      if (error) { completo = false; continue; }
      clientes.add(x.cliente);
    }
  }
  await Promise.all(Array.from({ length: 8 }, trabalhador));
  if (completo) await banco.from("configuracoes").upsert({ chave: marca, valor: { em: new Date().toISOString(), negocios: linhas.length }, atualizado_em: new Date().toISOString() });
  return [...clientes];
}

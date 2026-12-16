import "server-only";
import { db, type ContaAnuncio } from "./db";
import { extrairResultados, insightsMensais } from "./meta";
import { metricasMensais, tokenDeAcesso } from "./google";
import { tokenDaConta } from "./sync";
import { sincronizarCrmLote, type ConexaoCrm } from "./crm/sync";
import type { CursorHL } from "./crm/highlevel";
import { ehFonteAnuncio, entraNoFunil, funilDaConexao, negociosDe, noPeriodo, numerosCrm, TIPOS_CONVERSAO, type ConexaoResumo, type NegocioCrm } from "./consultas";
import { FUNIL_PADRAO, type FunilCliente } from "./funil";
import { hojeISO } from "./datas";

// Histórico mensal de cada cliente (o que antes ficava na planilha): investimento, leads, funil do CRM e vendas.
// Cada mês é gravado uma vez e fica salvo; a rotina diária só recalcula o mês atual (e o anterior até o dia 10).

export type LinhaHistorico = {
  cliente_id: string;
  mes: string; // AAAA-MM-01
  gasto_meta: number;
  gasto_google: number;
  resultados_meta: number;
  resultados_google: number;
  crm: boolean;
  leads: number | null;
  interessados: number | null; // versão antiga (antes do funil por cliente)
  propostas: number | null;
  passos?: { nome: string; valor: number }[] | null; // passos do meio do funil do cliente (SQL 0018)
  valor_propostas?: number | null; // soma do valor das oportunidades do funil no mês (SQL 0019)
  vendas: number | null;
  faturamento: number | null;
  ajustes: Record<string, number> | null; // "investimento", "leads", "vendas", "faturamento" e "passo:<nome>"
  observacao: string | null;
  atualizado_em: string;
};

/** Campos fixos que dá para corrigir à mão (os passos do funil usam a chave "passo:<nome>"). */
export const CAMPOS_AJUSTAVEIS = ["investimento", "leads", "vendas", "faturamento", "valor_propostas"] as const;
export const chavePasso = (nome: string) => `passo:${nome}`;

/** Passo do funil no mês, com a taxa em relação ao passo anterior. */
export type PassoMes = { nome: string; valor: number | null; taxa: number | null };

/** Mês com os números finais (ajustes manuais aplicados) e as taxas da planilha. */
export type MesConsolidado = {
  mes: string;
  investimento: number;
  gastoMeta: number;
  gastoGoogle: number;
  leads: number | null;
  passos: PassoMes[];
  vendas: number | null;
  faturamento: number | null;
  valorPropostas: number | null;   // soma do valor das oportunidades do funil (o valor das propostas enviadas)
  conversaoVendas: number | null;  // vendas / último passo (ou / leads, sem passos)
  roas: number | null;
  cpl: number | null;
  cplQualificado: number | null;   // investimento / primeiro passo
  ajustado: string[];
  observacao: string | null;
  crm: boolean;
};

const div = (a: number | null, b: number | null) => (a != null && b ? a / b : null);

export function consolidar(l: LinhaHistorico): MesConsolidado {
  const aj = l.ajustes ?? {};
  const investimento = aj.investimento ?? Number(l.gasto_meta) + Number(l.gasto_google);
  // sem CRM, "leads" são os resultados das plataformas (formulários, conversas…)
  const leads = aj.leads ?? (l.crm ? l.leads : Math.round(Number(l.resultados_meta) + Number(l.resultados_google)));
  // meses gravados antes do funil por cliente: interessados e propostas viram os passos
  const brutos = l.passos ?? [
    ...(l.interessados != null ? [{ nome: "Interessados", valor: l.interessados }] : []),
    ...(l.propostas != null ? [{ nome: "Propostas", valor: l.propostas }] : []),
  ];
  let anterior = leads;
  const passos: PassoMes[] = brutos.map((p) => {
    const valor = aj[chavePasso(p.nome)] ?? p.valor;
    const passo = { nome: p.nome, valor, taxa: div(valor, anterior) };
    anterior = valor;
    return passo;
  });
  const vendas = aj.vendas ?? l.vendas;
  const faturamento = aj.faturamento ?? (l.faturamento == null ? null : Number(l.faturamento));
  return {
    mes: l.mes,
    investimento,
    gastoMeta: Number(l.gasto_meta),
    gastoGoogle: Number(l.gasto_google),
    leads, passos, vendas, faturamento,
    valorPropostas: aj.valor_propostas ?? (l.valor_propostas == null ? null : Number(l.valor_propostas)),
    conversaoVendas: div(vendas, anterior),
    roas: faturamento ? div(faturamento, investimento) : null,
    cpl: div(investimento, leads),
    cplQualificado: passos.length ? div(investimento, passos[0].valor) : null,
    ajustado: Object.keys(aj),
    observacao: l.observacao,
    crm: l.crm,
  };
}

/** O mês tem algum número (investimento, leads, passos, vendas ou faturamento)? */
export const temDados = (m: MesConsolidado) =>
  m.investimento > 0 || !!m.leads || !!m.vendas || !!m.faturamento || !!m.valorPropostas || m.passos.some((p) => !!p.valor);

/** Nomes dos passos que aparecem nos meses, na ordem do mês mais recente. */
export function nomesDosPassos(meses: MesConsolidado[]) {
  const nomes: string[] = [];
  for (const m of meses) for (const p of m.passos) if (!nomes.includes(p.nome)) nomes.push(p.nome);
  return nomes;
}

/** Soma vários meses (para o total do período) e recalcula as taxas. */
export function somarMeses(meses: MesConsolidado[]): MesConsolidado | null {
  if (!meses.length) return null;
  const soma = (f: (m: MesConsolidado) => number | null) =>
    meses.some((m) => f(m) != null) ? meses.reduce((t, m) => t + (f(m) ?? 0), 0) : null;
  const linha: LinhaHistorico = {
    cliente_id: "", mes: "total", crm: true, observacao: null, atualizado_em: "",
    gasto_meta: meses.reduce((t, m) => t + m.gastoMeta, 0), gasto_google: meses.reduce((t, m) => t + m.gastoGoogle, 0),
    resultados_meta: 0, resultados_google: 0, interessados: null, propostas: null,
    leads: soma((m) => m.leads), vendas: soma((m) => m.vendas), faturamento: soma((m) => m.faturamento),
    passos: nomesDosPassos(meses).map((nome) => ({ nome, valor: soma((m) => m.passos.find((p) => p.nome === nome)?.valor ?? null) ?? 0 })),
    valor_propostas: soma((m) => m.valorPropostas),
    // investimento pode ter ajuste manual em algum mês: soma o valor final de cada mês
    ajustes: { investimento: meses.reduce((t, m) => t + m.investimento, 0) },
  };
  return { ...consolidar(linha), ajustado: [] };
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeMes = (mes: string, comAno = true) =>
  `${MESES[Number(mes.slice(5, 7)) - 1]}${comAno ? `/${mes.slice(0, 4)}` : ""}`;

/** 1º dia do mês de uma data AAAA-MM-DD, deslocado `n` meses. */
export function mesDe(iso: string, n = 0) {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

function ultimoDia(mes: string) {
  const d = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0));
  return d.toISOString().slice(0, 10);
}

function mesesEntre(desde: string, ate: string) {
  const lista: string[] = [];
  for (let m = mesDe(desde); m <= ate; m = mesDe(m, 1)) lista.push(m);
  return lista;
}

/** Mês a partir do qual o histórico aparece (na tela e no relatório); null = todos. Guardado em configuracoes. */
export async function inicioHistorico(clienteId: string): Promise<string | null> {
  const { data } = await db().from("configuracoes").select("valor").eq("chave", `historico_inicio:${clienteId}`).maybeSingle();
  const mes = (data?.valor as { mes?: string } | null)?.mes;
  return mes && /^\d{4}-\d{2}-01$/.test(mes) ? mes : null;
}

export async function salvarInicioHistorico(clienteId: string, mes: string | null) {
  const chave = `historico_inicio:${clienteId}`;
  if (!mes) await db().from("configuracoes").delete().eq("chave", chave);
  else await db().from("configuracoes").upsert({ chave, valor: { mes }, atualizado_em: new Date().toISOString() });
}

/**
 * Meses do histórico (do mais recente ao mais antigo). Os de antes do "Começar em" do cliente ficam de fora
 * (continuam gravados: `escondidos` diz quantos); `gravados` são todos os meses salvos.
 */
export async function lerHistorico(clienteId: string): Promise<{ meses: MesConsolidado[]; erro: string | null; inicio: string | null; escondidos: number; gravados: string[] }> {
  const [{ data, error }, inicio] = await Promise.all([
    db().from("historico_mensal").select("*").eq("cliente_id", clienteId).order("mes", { ascending: false }),
    inicioHistorico(clienteId).catch(() => null),
  ]);
  if (error) return { meses: [], erro: error.message, inicio, escondidos: 0, gravados: [] };
  // meses sem nenhum número (antes de o cliente começar, por exemplo) não aparecem
  const todos = ((data ?? []) as LinhaHistorico[]).map(consolidar).filter(temDados);
  const meses = inicio ? todos.filter((m) => m.mes >= inicio) : todos;
  return { meses, erro: null, inicio, escondidos: todos.length - meses.length, gravados: todos.map((m) => m.mes) };
}

/** Funil do relatório do cliente (nomes e passos); sem CRM, só Leads → Vendas. */
export async function funilDoCliente(clienteId: string): Promise<FunilCliente> {
  const { data } = await db().from("crm_conexoes").select("*").eq("cliente_id", clienteId).maybeSingle();
  if (!data) return FUNIL_PADRAO;
  const { teste, ...f } = funilDaConexao(data as ConexaoResumo);
  void teste;
  return f;
}

/**
 * Recalcula e grava os meses de `desdeMes` a `ateMes` de um cliente (Meta + Google pelas APIs, funil pelo CRM).
 * Se uma fonte falhar, os números dela ficam como estavam (não zera o que já foi gravado).
 */
export async function gravarHistorico(clienteId: string, desdeMes: string, ateMes: string) {
  const banco = db();
  const hoje = hojeISO();
  const meses = mesesEntre(desdeMes, ateMes > hoje ? hoje : ateMes);
  if (!meses.length) return { meses: 0, erros: [] as string[] };
  const desde = meses[0];
  const ate = [ultimoDia(meses.at(-1)!), hoje].sort()[0];
  const erros: string[] = [];
  const zero = () => Object.fromEntries(meses.map((m) => [m, { gasto: 0, resultados: 0 }])) as Record<string, { gasto: number; resultados: number }>;

  // Meta: o Meta só guarda 37 meses
  const [{ data: contas }, { data: contasG }, { data: conexao }] = await Promise.all([
    banco.from("contas_anuncio").select("*").eq("cliente_id", clienteId),
    banco.from("contas_google").select("id, nome, login_customer_id, token_id").eq("cliente_id", clienteId),
    banco.from("crm_conexoes").select("*").eq("cliente_id", clienteId).maybeSingle(),
  ]);
  const meta = zero();
  let metaOk = true;
  const limiteMeta = mesDe(hoje, -36);
  for (const c of (contas ?? []) as ContaAnuncio[]) {
    try {
      const token = await tokenDaConta(c);
      if (!token) throw new Error("sem token (reconecte o Facebook)");
      const linhas = await insightsMensais(c.id, token, desde < limiteMeta ? limiteMeta : desde, ate);
      for (const l of linhas) {
        const m = meta[mesDe(l.date_start)];
        if (!m) continue;
        m.gasto += Number(l.spend ?? 0);
        const r = extrairResultados(l);
        if ((TIPOS_CONVERSAO as readonly string[]).includes(`res_${r.tipo}`)) m.resultados += r.resultados;
      }
    } catch (e) {
      metaOk = false;
      erros.push(`Meta · ${c.nome}: ${e instanceof Error ? e.message : e}`);
    }
  }

  // Google
  const google = zero();
  let googleOk = true;
  const listaG = (contasG ?? []) as { id: string; nome: string; login_customer_id: string | null; token_id: string | null }[];
  if (listaG.length) {
    const { data: tokens } = await banco.from("tokens_google").select("id, refresh_token");
    const tokenPorId = new Map((tokens ?? []).map((t) => [t.id as string, t.refresh_token as string]));
    for (const c of listaG) {
      try {
        const refresh = tokenPorId.get(c.token_id ?? "");
        if (!refresh) throw new Error("sem login do Google");
        const acesso = await tokenDeAcesso(refresh);
        for (const l of await metricasMensais(acesso, c.id, c.login_customer_id, desde, ate)) {
          const m = google[l.mes];
          if (!m) continue;
          m.gasto += l.gasto;
          m.resultados += l.conversoes;
        }
      } catch (e) {
        googleOk = false;
        erros.push(`Google · ${c.nome}: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  // CRM: negócios já guardados no banco (o "Buscar histórico" sincroniza o período antes)
  const cx = conexao as (ConexaoResumo & ConexaoCrm) | null;
  const negocios = cx ? await negociosDe([clienteId], desde).catch((e) => {
    erros.push(`CRM: ${e instanceof Error ? e.message : e}`);
    return null;
  }) : null;

  const comValorPropostas = await colunaValorPropostas();
  const agora = new Date().toISOString();
  const linhas = meses.map((mes) => {
    const crm = cx && negocios ? numerosCrm(negocios, cx, { desde: mes, ate: ultimoDia(mes) }) : null;
    return {
      cliente_id: clienteId, mes, atualizado_em: agora,
      ...(metaOk && { gasto_meta: round(meta[mes].gasto), resultados_meta: meta[mes].resultados }),
      ...(googleOk && { gasto_google: round(google[mes].gasto), resultados_google: round(google[mes].resultados) }),
      ...(cx && negocios && {
        // funil do relatório do cliente (por padrão, só os leads de anúncio)
        crm: true, leads: crm!.funil.leads, passos: crm!.funil.passos,
        interessados: crm!.funil.passos[0]?.valor ?? null, propostas: crm!.funil.passos[1]?.valor ?? null,
        vendas: crm!.funil.vendas, faturamento: crm!.funil.faturamento,
        ...(comValorPropostas && { valor_propostas: round(crm!.funil.valorPropostas) }),
      }),
      ...(!cx && { crm: false }),
    };
  });
  const { error } = await banco.from("historico_mensal").upsert(linhas, { onConflict: "cliente_id,mes" });
  if (error) throw new Error(/historico_mensal|relation/.test(error.message) ? `${error.message} (rode o SQL 0015 no Supabase)` : error.message);
  return { meses: linhas.length, erros };
}

const round = (v: number) => Math.round(v * 100) / 100;

/** A coluna do SQL 0019 existe? Sem ela, grava o histórico sem o valor das propostas. */
let temValorPropostas: boolean | null = null;
async function colunaValorPropostas() {
  if (temValorPropostas === null) {
    const { error } = await db().from("historico_mensal").select("valor_propostas").limit(1);
    temValorPropostas = !error;
  }
  return temValorPropostas;
}

/**
 * "Buscar o passado", 1ª parte: traz do CRM os negócios dos últimos `n` meses, em partes de até 40 páginas
 * (o Ávora pode ter dezenas de milhares de oportunidades). Devolve o cursor para continuar, ou null no fim.
 * Sem consultar contatos (as UTMs não entram no histórico), para caber no tempo de uma chamada.
 */
export async function trazerCrmDoPeriodo(clienteId: string, desdeMes: string, cursor: CursorHL | null = null) {
  const { data: conexao } = await db().from("crm_conexoes").select("*").eq("cliente_id", clienteId).maybeSingle();
  if (!conexao) return { linhas: 0, cursor: null };
  const dias = Math.ceil((Date.parse(hojeISO()) - Date.parse(mesDe(desdeMes))) / 86_400_000) + 2;
  return sincronizarCrmLote(conexao as ConexaoCrm, dias, 0, { cursor, maxPaginas: 40 });
}

/** Rotina diária: mês atual de todos os clientes ativos, e o mês anterior até o dia 10 (o CRM ainda anda). */
export async function atualizarHistoricoRecente() {
  const hoje = hojeISO();
  const desde = Number(hoje.slice(8, 10)) <= 10 ? mesDe(hoje, -1) : mesDe(hoje);
  const { data: clientes } = await db().from("clientes").select("id, nome").eq("ativo", true);
  const fila = [...((clientes ?? []) as { id: string; nome: string }[])];
  const erros: string[] = [];
  let meses = 0;
  async function trabalhador() {
    for (let c = fila.shift(); c; c = fila.shift()) {
      try {
        const r = await gravarHistorico(c.id, desde, hoje);
        meses += r.meses;
        erros.push(...r.erros.map((e) => `${c!.nome} · ${e}`));
      } catch (e) {
        erros.push(`${c.nome}: ${e instanceof Error ? e.message : e}`);
      }
    }
  }
  await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
  return { clientes: clientes?.length ?? 0, meses, erros };
}

/**
 * "Conferir um mês": o que o painel contou e o que deixou de fora, para comparar com o CRM item a item.
 * Leads e passos pelo mês de entrada; vendas pelo mês de fechamento (status ganho).
 */
export async function conferirMes(clienteId: string, mes: string) {
  const { data } = await db().from("crm_conexoes").select("*").eq("cliente_id", clienteId).maybeSingle();
  if (!data) return null;
  const cx = data as ConexaoResumo;
  const { teste, ...funil } = funilDaConexao(cx);
  const periodo = { desde: mes, ate: ultimoDia(mes) };
  const negocios = await negociosDe([clienteId], mes);
  const motivo = (n: NegocioCrm) =>
    funil.soAnuncio && !ehFonteAnuncio(n.origem, cx.fontes_anuncio) ? `fonte “${n.origem || "sem fonte"}” não está marcada`
      : funil.funis.length && !funil.funis.includes(n.pipeline_id ?? "") ? `funil “${n.pipeline_nome ?? "?"}” não entra` : "";
  const ganhos = negocios.filter((n) => n.ganho === true && noPeriodo(n.fechado_em, periodo))
    .sort((a, b) => (a.fechado_em ?? "").localeCompare(b.fechado_em ?? ""));
  const criados = negocios.filter((n) => noPeriodo(n.criado_em, periodo));
  const contar = (ns: NegocioCrm[], chave: (n: NegocioCrm) => string) => {
    const m = new Map<string, { total: number; contados: number }>();
    for (const n of ns) {
      const k = chave(n);
      const x = m.get(k) ?? { total: 0, contados: 0 };
      x.total++;
      if (entraNoFunil(n, funil, cx)) x.contados++;
      m.set(k, x);
    }
    return [...m.entries()].map(([nome, x]) => ({ nome, ...x })).sort((a, b) => b.total - a.total);
  };
  const venda = (n: NegocioCrm) => ({
    nome: n.nome ?? "(sem nome)", funil: n.pipeline_nome, etapa: n.etapa_nome, fonte: n.origem, valor: Number(n.valor),
    criado: n.criado_em, fechado: n.fechado_em, motivo: motivo(n),
  });
  void teste;
  // mesmo nome mais de uma vez no mês, entre os leads que entram na conta: costuma ser lead duplicado no CRM
  const porNome = new Map<string, { nome: string; n: number }>();
  for (const n of criados.filter((x) => entraNoFunil(x, funil, cx))) {
    const nome = (n.nome ?? "").trim();
    if (!nome) continue;
    const k = nome.toLowerCase();
    porNome.set(k, { nome, n: (porNome.get(k)?.n ?? 0) + 1 });
  }
  const repetidos = [...porNome.values()].filter((x) => x.n > 1).sort((a, b) => b.n - a.n);
  return {
    funil,
    repetidos: { nomes: repetidos.length, extras: repetidos.reduce((t, x) => t + x.n - 1, 0), exemplos: repetidos.slice(0, 8) },
    vendasPorFunil: contar(ganhos, (n) => n.pipeline_nome ?? "(funil desconhecido)"),
    vendas: ganhos.map(venda),
    leadsPorFunil: contar(criados, (n) => n.pipeline_nome ?? "(funil desconhecido)"),
    leadsPorFonte: contar(criados, (n) => n.origem?.trim() || "(sem fonte)"),
    totalLeads: criados.length,
  };
}

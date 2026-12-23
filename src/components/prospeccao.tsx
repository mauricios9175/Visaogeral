"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Tarefa } from "@/lib/tarefas";
import {
  FILTRO_PADRAO, MOTIVOS_SUGERIDOS, ORIGENS_SUGERIDAS, STATUS, leadDoLink, whatsappDe,
  type CampoLead, type Etapa, type Filtro, type FiltroSalvo, type Lead, type MudancaLead, type Status,
} from "@/lib/prospeccao-tipos";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const hojeBR = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const dataBR = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}${a === hojeBR().slice(0, 4) ? "" : `/${a.slice(2)}`}`; };
const quando = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const diasDesde = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));
const somar = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
const diaBR = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
// caixa = campo sem largura (para quem define a própria); campo = ocupa a linha toda
const caixa = "rounded-lg border border-borda bg-fundo px-2.5 py-2 text-sm outline-none focus:border-destaque";
const campo = `w-full ${caixa}`;
const COR_STATUS: Record<Status, string> = { aberto: "bg-destaque", ganho: "bg-bom", perdido: "bg-critico" };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

async function chamar<T>(corpo: object): Promise<T> {
  const r = await fetch("/api/prospeccao", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({ erro: `Erro ${r.status}` }));
  if (!r.ok || j.erro) throw new Error(j.erro ?? `Erro ${r.status}`);
  return j as T;
}

const CHAVE_LOCAL = "prospeccao:filtro";
function filtroGuardado(): Filtro {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_LOCAL) ?? "null");
    return v && typeof v === "object" ? { ...FILTRO_PADRAO, ...v } : FILTRO_PADRAO;
  } catch { return FILTRO_PADRAO; }
}
const filtrosIguais = (a: Filtro, b: Filtro) => (Object.keys(FILTRO_PADRAO) as (keyof Filtro)[]).every((k) => a[k] === b[k]);

export function Prospeccao({ leadsIniciais, etapasIniciais, tarefasIniciais, filtrosIniciais }: {
  leadsIniciais: Lead[]; etapasIniciais: Etapa[]; tarefasIniciais: Tarefa[]; filtrosIniciais: FiltroSalvo[];
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [leads, setLeads] = useState(leadsIniciais);
  const [etapas, setEtapas] = useState(etapasIniciais);
  const [tarefas, setTarefas] = useState(tarefasIniciais);
  const [salvos, setSalvos] = useState(filtrosIniciais);
  const [aberto, setAberto] = useState<string | null>(params.get("lead"));
  const [novoEm, setNovoEm] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltroEstado] = useState<Filtro>(FILTRO_PADRAO);
  const [verFiltros, setVerFiltros] = useState(false);
  const [verAnalise, setVerAnalise] = useState(false);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null); // coluna sob o arraste
  const [editarEtapas, setEditarEtapas] = useState(false);
  const [erro, setErro] = useState("");
  const hoje = hojeBR();

  // o último filtro usado volta quando a tela abre de novo (só neste navegador)
  useEffect(() => {
    const f = filtroGuardado();
    if (!filtrosIguais(f, FILTRO_PADRAO)) queueMicrotask(() => setFiltroEstado(f));
  }, []);
  const setFiltro = useCallback((f: Filtro) => {
    setFiltroEstado(f);
    try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(f)); } catch { /* navegador sem armazenamento */ }
  }, []);
  const mudarFiltro = (m: Partial<Filtro>) => setFiltro({ ...filtro, ...m });

  const trocar = useCallback((l: Lead) => setLeads((xs) => (xs.some((x) => x.id === l.id) ? xs.map((x) => (x.id === l.id ? l : x)) : [l, ...xs])), []);
  const tentar = useCallback(async (f: () => Promise<void>) => {
    setErro("");
    try { await f(); } catch (e) { setErro(e instanceof Error ? e.message : String(e)); }
  }, []);

  const abrir = useCallback((id: string | null) => {
    setAberto(id);
    setNovoEm(null);
    // o link do lead fica no endereço (as tarefas em "Tarefas" abrem direto nele)
    const url = id ? `/prospeccao?lead=${id}` : "/prospeccao";
    try { window.history.replaceState(null, "", url); } catch { /* sem endereço (ex.: prévia) */ }
  }, []);

  // lead numa etapa que foi apagada aparece na primeira coluna
  const etapaDe = useCallback((l: Lead) => (etapas.some((e) => e.id === l.etapa) ? l.etapa : etapas[0]?.id), [etapas]);

  // tarefas por lead (abertas primeiro, a mais próxima antes)
  const tarefasPorLead = useMemo(() => {
    const m = new Map<string, Tarefa[]>();
    for (const t of tarefas) {
      const id = leadDoLink(t.link);
      if (!id) continue;
      m.set(id, [...(m.get(id) ?? []), t]);
    }
    for (const xs of m.values()) xs.sort((a, b) => Number(a.feita) - Number(b.feita) || a.data.localeCompare(b.data));
    return m;
  }, [tarefas]);

  const precisaAtencao = useCallback((l: Lead) => {
    if (l.status !== "aberto") return false;
    const prox = tarefasPorLead.get(l.id)?.find((t) => !t.feita)?.data;
    return (!!l.proximo_contato && l.proximo_contato <= hoje) || (!!prox && prox <= hoje);
  }, [tarefasPorLead, hoje]);
  const semPasso = useCallback((l: Lead) => l.status === "aberto" && !l.proximo_contato && !tarefasPorLead.get(l.id)?.some((t) => !t.feita), [tarefasPorLead]);

  // opções dos filtros (o que já existe nos leads)
  const opcoes = useMemo(() => {
    const de = (k: "origem" | "nicho" | "cidade") => [...new Set(leads.map((l) => l[k]?.trim()).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));
    return { origem: de("origem"), nicho: de("nicho"), cidade: de("cidade") };
  }, [leads]);

  // tudo menos o status (a análise usa isso para comparar abertos, ganhos e perdidos)
  const filtradosSemStatus = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const desde = filtro.criado === "mes" ? `${hoje.slice(0, 7)}-01` : filtro.criado ? somar(hoje, -Number(filtro.criado)) : "";
    const minimo = filtro.valorMin ? Number(filtro.valorMin.replace(/\./g, "").replace(",", ".")) : 0;
    return leads.filter((l) => {
      if (filtro.etapa && etapaDe(l) !== filtro.etapa) return false;
      if (filtro.origem && l.origem?.trim() !== filtro.origem) return false;
      if (filtro.nicho && l.nicho?.trim() !== filtro.nicho) return false;
      if (filtro.cidade && l.cidade?.trim() !== filtro.cidade) return false;
      if (filtro.passo === "hoje" && !precisaAtencao(l)) return false;
      if (filtro.passo === "sem" && !semPasso(l)) return false;
      if (desde && diaBR(l.criado_em) < desde) return false;
      if (minimo && (l.valor ?? 0) < minimo) return false;
      if (!q) return true;
      return [l.nome, l.empresa, l.telefone, l.email, l.instagram, l.cidade, l.nicho, l.origem, l.motivo_perda].some((v) => v?.toLowerCase().includes(q));
    });
  }, [leads, busca, filtro, hoje, etapaDe, precisaAtencao, semPasso]);
  const visiveis = useMemo(() => filtradosSemStatus.filter((l) => filtro.status === "todos" || l.status === filtro.status), [filtradosSemStatus, filtro.status]);

  // números do topo (sempre de todos os leads)
  const resumo = useMemo(() => {
    const mes = hoje.slice(0, 7);
    const doMes = (l: Lead) => !!l.status_em && diaBR(l.status_em).slice(0, 7) === mes;
    const abertos = leads.filter((l) => l.status === "aberto");
    const ganhosMes = leads.filter((l) => l.status === "ganho" && doMes(l));
    return {
      abertos: abertos.length,
      negociacao: abertos.reduce((s, l) => s + (l.valor ?? 0), 0),
      ganhos: ganhosMes.length,
      ganhosValor: ganhosMes.reduce((s, l) => s + (l.valor ?? 0), 0),
      perdidos: leads.filter((l) => l.status === "perdido" && doMes(l)).length,
      atencao: leads.filter(precisaAtencao).length,
      semPasso: leads.filter(semPasso).length,
      novosMes: leads.filter((l) => diaBR(l.criado_em).slice(0, 7) === mes).length,
    };
  }, [leads, precisaAtencao, semPasso, hoje]);

  async function soltar(etapa: string, antesDe: string | null) {
    const id = arrastando;
    setArrastando(null);
    setSobre(null);
    if (!id || id === antesDe) return;
    const lead = leads.find((l) => l.id === id);
    if (!lead) return;
    // nova posição: entre o card de cima e o de baixo (ou no fim da coluna)
    const coluna = leads.filter((l) => etapaDe(l) === etapa && l.id !== id).sort((a, b) => a.ordem - b.ordem);
    const i = antesDe ? coluna.findIndex((l) => l.id === antesDe) : coluna.length;
    const cima = coluna[i - 1]?.ordem, baixo = coluna[i]?.ordem;
    const ordem = cima == null && baixo == null ? 0 : cima == null ? baixo! - 1000 : baixo == null ? cima + 1000 : (cima + baixo) / 2;
    const anterior = lead;
    trocar({ ...lead, etapa, ordem, etapa_em: lead.etapa === etapa ? lead.etapa_em : new Date().toISOString() });
    await tentar(async () => {
      try {
        trocar((await chamar<{ lead: Lead }>({ op: "mover", id, etapa, ordem })).lead);
      } catch (e) {
        trocar(anterior);
        throw e;
      }
    });
  }

  const leadAberto = aberto ? leads.find((l) => l.id === aberto) ?? null : null;
  const chip = (sel: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold ${sel ? "border-destaque bg-destaque text-white" : "border-borda bg-superficie text-texto-2 hover:text-texto"}`;
  const salvoAtual = salvos.find((s) => filtrosIguais(s.filtro, filtro));
  const extras = (Object.keys(FILTRO_PADRAO) as (keyof Filtro)[]).filter((k) => k !== "status" && filtro[k] !== FILTRO_PADRAO[k]).length;
  const contaStatus = (s: Status | "todos") => (s === "todos" ? filtradosSemStatus.length : filtradosSemStatus.filter((l) => l.status === s).length);

  async function gravarSalvos(lista: FiltroSalvo[]) {
    await tentar(async () => setSalvos((await chamar<{ filtros: FiltroSalvo[] }>({ op: "filtros", filtros: lista })).filtros));
  }

  return (
    <div className="space-y-4">
      {/* números */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Numero rotulo="Em negociação" valor={brl.format(resumo.negociacao)} sub={`${resumo.abertos} lead${resumo.abertos === 1 ? "" : "s"} em aberto`} />
        <Numero rotulo="Ganhos no mês" valor={String(resumo.ganhos)} sub={resumo.ganhosValor ? `${brl.format(resumo.ganhosValor)}/mês` : "—"} cor="text-bom" />
        <Numero rotulo="Novos no mês" valor={String(resumo.novosMes)} sub={`${resumo.perdidos} perdido${resumo.perdidos === 1 ? "" : "s"} no mês`} />
        <Numero rotulo="Falar hoje" valor={String(resumo.atencao)} sub={resumo.semPasso ? `${resumo.semPasso} sem próximo passo` : "todos com próximo passo"} cor={resumo.atencao ? "text-atencao" : undefined} />
      </div>

      {/* barra */}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => { abrir(null); setNovoEm(etapas[0]?.id ?? null); }}
          className="min-h-10 rounded-[10px] bg-destaque px-4 text-sm font-semibold text-white">+ Novo lead</button>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome, empresa, telefone, cidade…"
          className="min-h-10 min-w-0 flex-1 rounded-[10px] border border-borda bg-superficie px-3 text-sm outline-none focus:border-destaque md:max-w-xs" />
        <div className="flex flex-wrap gap-1.5">
          {([...STATUS.map((s) => s.id), "todos"] as (Status | "todos")[]).map((s) => (
            <button key={s} type="button" onClick={() => mudarFiltro({ status: s })} className={chip(filtro.status === s)}>
              {s === "todos" ? "Todos" : STATUS.find((x) => x.id === s)!.nome} <span className="opacity-70">{contaStatus(s)}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setVerFiltros((v) => !v)} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${extras ? "border-destaque text-destaque" : "border-borda text-texto-2 hover:text-texto"}`}>
          Filtros{extras ? ` (${extras})` : ""}
        </button>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => setVerAnalise((v) => !v)} className={`rounded-lg border px-3 py-1.5 text-xs ${verAnalise ? "border-destaque text-destaque" : "border-borda text-texto-2 hover:text-texto"}`}>Onde estou perdendo</button>
          <button type="button" onClick={() => setEditarEtapas(true)} className="rounded-lg border border-borda px-3 py-1.5 text-xs text-texto-2 hover:text-texto">Editar etapas</button>
        </div>
      </div>

      {/* filtros salvos */}
      {!!salvos.length && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-texto-3">Filtros salvos:</span>
          {salvos.map((s) => (
            <span key={s.id} className={`flex items-center rounded-full border ${salvoAtual?.id === s.id ? "border-destaque bg-destaque/15" : "border-borda bg-superficie"}`}>
              <button type="button" onClick={() => setFiltro({ ...FILTRO_PADRAO, ...s.filtro })} className="py-1 pl-3 pr-1.5 font-semibold">{s.nome}</button>
              <button type="button" title="Apagar filtro salvo" onClick={() => confirm(`Apagar o filtro "${s.nome}"?`) && gravarSalvos(salvos.filter((x) => x.id !== s.id))}
                className="pr-2.5 text-texto-3 hover:text-critico">✕</button>
            </span>
          ))}
        </div>
      )}

      {verFiltros && (
        <div className="grid gap-2 rounded-2xl border border-borda bg-superficie p-3 sm:grid-cols-2 lg:grid-cols-4">
          <Seletor rotulo="Etapa" valor={filtro.etapa} onChange={(v) => mudarFiltro({ etapa: v })} opcoes={etapas.map((e) => [e.id, e.nome])} />
          <Seletor rotulo="Origem" valor={filtro.origem} onChange={(v) => mudarFiltro({ origem: v })} opcoes={opcoes.origem.map((o) => [o, o])} />
          <Seletor rotulo="Nicho" valor={filtro.nicho} onChange={(v) => mudarFiltro({ nicho: v })} opcoes={opcoes.nicho.map((o) => [o, o])} />
          <Seletor rotulo="Cidade" valor={filtro.cidade} onChange={(v) => mudarFiltro({ cidade: v })} opcoes={opcoes.cidade.map((o) => [o, o])} />
          <Seletor rotulo="Próximo passo" valor={filtro.passo} onChange={(v) => mudarFiltro({ passo: v as Filtro["passo"] })}
            opcoes={[["hoje", `Falar hoje / atrasado (${resumo.atencao})`], ["sem", `Sem próximo passo (${resumo.semPasso})`]]} />
          <Seletor rotulo="Criado" valor={filtro.criado} onChange={(v) => mudarFiltro({ criado: v as Filtro["criado"] })}
            opcoes={[["mes", "Este mês"], ["7", "Últimos 7 dias"], ["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"]]} />
          <label className="text-xs text-texto-3">Valor mínimo (R$)
            <input value={filtro.valorMin} onChange={(e) => mudarFiltro({ valorMin: e.target.value.replace(/[^\d.,]/g, "") })} inputMode="decimal" placeholder="Qualquer" className={`${campo} mt-0.5 text-texto`} />
          </label>
          <div className="flex items-end gap-2">
            <button type="button" onClick={() => setFiltro(FILTRO_PADRAO)} className="rounded-lg border border-borda px-3 py-2 text-xs text-texto-2 hover:text-texto">Limpar</button>
            {!salvoAtual && !filtrosIguais(filtro, FILTRO_PADRAO) && (
              <button type="button" onClick={() => {
                const nome = prompt("Nome do filtro (ex.: Odonto em aberto, Indicações):")?.trim();
                if (nome) gravarSalvos([...salvos, { id: crypto.randomUUID(), nome, filtro }]);
              }} className="rounded-lg bg-destaque px-3 py-2 text-xs font-semibold text-white">Salvar este filtro</button>
            )}
          </div>
        </div>
      )}
      {erro && <p className="rounded-lg border border-critico/40 bg-critico/10 px-3 py-2 text-sm text-critico">{erro}</p>}

      {verAnalise && <Analise leads={filtradosSemStatus} etapas={etapas} etapaDe={etapaDe} />}

      {/* Kanban */}
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 lg:mx-0 lg:px-0">
        {etapas.map((e) => {
          const cards = visiveis.filter((l) => etapaDe(l) === e.id).sort((a, b) => a.ordem - b.ordem);
          const total = cards.reduce((s, l) => s + (l.valor ?? 0), 0);
          return (
            <section key={e.id}
              onDragOver={(ev) => { ev.preventDefault(); if (sobre !== e.id) setSobre(e.id); }}
              onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setSobre(null); }}
              onDrop={(ev) => { ev.preventDefault(); soltar(e.id, null); }}
              className={`flex w-[78vw] max-w-[290px] shrink-0 snap-start flex-col rounded-2xl border bg-superficie/60 sm:w-[270px] ${sobre === e.id ? "border-destaque" : "border-borda"}`}>
              <header className="flex items-center gap-2 border-b border-borda px-3 py-2.5">
                <h2 className="min-w-0 flex-1 truncate text-sm font-bold">{e.nome}</h2>
                <span className="text-xs text-texto-3">{cards.length}{total ? ` · ${brl.format(total)}` : ""}</span>
                <button type="button" title={`Novo lead em ${e.nome}`} onClick={() => { abrir(null); setNovoEm(e.id); }}
                  className="grid h-6 w-6 place-items-center rounded-md text-texto-3 hover:bg-fundo hover:text-texto">+</button>
              </header>
              <div className="flex min-h-24 flex-1 flex-col gap-2 p-2">
                {cards.map((l) => (
                  <Card key={l.id} lead={l} hoje={hoje} tarefas={tarefasPorLead.get(l.id) ?? []}
                    arrastando={arrastando === l.id}
                    onAbrir={() => abrir(l.id)}
                    onArrastar={() => setArrastando(l.id)}
                    onFim={() => { setArrastando(null); setSobre(null); }}
                    onSoltarAntes={() => soltar(e.id, l.id)} />
                ))}
                {!cards.length && <p className="px-1 py-4 text-center text-xs text-texto-3">{busca || !filtrosIguais(filtro, FILTRO_PADRAO) ? "Nada com esse filtro." : "Arraste um card para cá."}</p>}
              </div>
            </section>
          );
        })}
      </div>

      {(leadAberto || novoEm) && (
        <Painel key={leadAberto?.id ?? `novo-${novoEm}`} lead={leadAberto} novoEm={novoEm} etapas={etapas} hoje={hoje}
          tarefas={leadAberto ? tarefasPorLead.get(leadAberto.id) ?? [] : []}
          onFechar={() => abrir(null)}
          onLead={trocar}
          onCriado={(l) => { trocar(l); abrir(l.id); }}
          onExcluido={(id, ts) => { setLeads((xs) => xs.filter((x) => x.id !== id)); setTarefas(ts); abrir(null); }}
          onTarefas={setTarefas}
          onCliente={() => router.refresh()} />
      )}
      {editarEtapas && <EditorEtapas etapas={etapas} leads={leads} onFechar={() => setEditarEtapas(false)} onSalvo={(es) => { setEtapas(es); setEditarEtapas(false); }} />}
    </div>
  );
}

function Seletor({ rotulo, valor, onChange, opcoes }: { rotulo: string; valor: string; onChange: (v: string) => void; opcoes: [string, string][] }) {
  return (
    <label className="text-xs text-texto-3">{rotulo}
      <select value={valor} onChange={(e) => onChange(e.target.value)} className={`${campo} mt-0.5 ${valor ? "border-destaque text-texto" : "text-texto-2"}`}>
        <option value="">Qualquer</option>
        {opcoes.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
      </select>
    </label>
  );
}

/** Em que etapa os leads param: abertos, ganhos e perdidos por etapa + os motivos de perda. */
function Analise({ leads, etapas, etapaDe }: { leads: Lead[]; etapas: Etapa[]; etapaDe: (l: Lead) => string | undefined }) {
  const linhas = etapas.map((e) => {
    const xs = leads.filter((l) => etapaDe(l) === e.id);
    const conta = (s: Status) => xs.filter((l) => l.status === s);
    return { etapa: e, abertos: conta("aberto"), ganhos: conta("ganho"), perdidos: conta("perdido") };
  });
  const perdidos = leads.filter((l) => l.status === "perdido");
  const ganhos = leads.filter((l) => l.status === "ganho");
  const fechados = perdidos.length + ganhos.length;
  const maxPerdido = Math.max(1, ...linhas.map((l) => l.perdidos.length));
  const motivos = new Map<string, number>();
  for (const l of perdidos) {
    const m = l.motivo_perda?.trim() || "Sem motivo anotado";
    const chave = [...motivos.keys()].find((k) => k.toLowerCase() === m.toLowerCase()) ?? m;
    motivos.set(chave, (motivos.get(chave) ?? 0) + 1);
  }
  return (
    <section className="rounded-2xl border border-borda bg-superficie p-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-sm font-bold">Onde estou perdendo</h3>
        <span className="text-xs text-texto-3">
          {leads.length} lead{leads.length === 1 ? "" : "s"} com os filtros atuais · {ganhos.length} ganho{ganhos.length === 1 ? "" : "s"} e {perdidos.length} perdido{perdidos.length === 1 ? "" : "s"} · taxa de fechamento {pct(ganhos.length, fechados)}
        </span>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="text-left text-xs text-texto-3">
            <tr><th className="py-1 font-medium">Etapa</th><th className="font-medium">Em aberto</th><th className="font-medium">Ganhos</th><th className="font-medium">Perdidos</th><th className="w-[35%] font-medium">% das perdas</th></tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.etapa.id} className="border-t border-borda">
                <td className="py-1.5 font-medium">{l.etapa.nome}</td>
                <td>{l.abertos.length}</td>
                <td className="text-bom">{l.ganhos.length || "—"}</td>
                <td className={l.perdidos.length ? "text-critico" : ""}>{l.perdidos.length || "—"}</td>
                <td>
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 rounded-full bg-fundo"><div className="h-2 rounded-full bg-critico" style={{ width: `${(l.perdidos.length / maxPerdido) * 100}%` }} /></div>
                    <span className="w-10 text-right text-xs text-texto-3">{pct(l.perdidos.length, perdidos.length)}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!!perdidos.length && (
        <div className="mt-3">
          <h4 className="text-xs font-bold uppercase tracking-wide text-texto-3">Motivos de perda</h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {[...motivos.entries()].sort((a, b) => b[1] - a[1]).map(([m, n]) => (
              <span key={m} className="rounded-full border border-borda bg-fundo px-2.5 py-1 text-xs">{m} <b>{n}</b></span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function Numero({ rotulo, valor, sub, cor }: { rotulo: string; valor: string; sub: string; cor?: string }) {
  return (
    <div className="rounded-2xl border border-borda bg-superficie px-3.5 py-3">
      <div className="text-xs text-texto-3">{rotulo}</div>
      <div className={`mt-0.5 text-xl font-extrabold tracking-tight ${cor ?? ""}`}>{valor}</div>
      <div className="text-xs text-texto-3">{sub}</div>
    </div>
  );
}

function Card({ lead: l, hoje, tarefas, arrastando, onAbrir, onArrastar, onFim, onSoltarAntes }: {
  lead: Lead; hoje: string; tarefas: Tarefa[]; arrastando: boolean;
  onAbrir: () => void; onArrastar: () => void; onFim: () => void; onSoltarAntes: () => void;
}) {
  const [alvo, setAlvo] = useState(false);
  const wpp = whatsappDe(l.telefone);
  const abertas = tarefas.filter((t) => !t.feita);
  const prox = abertas[0];
  const dias = diasDesde(l.etapa_em);
  const followup = l.proximo_contato;
  const cor = (d: string) => (d < hoje ? "text-critico" : d === hoje ? "text-atencao" : "text-texto-3");
  const tipo = l.status;
  return (
    <article draggable
      onDragStart={(ev) => { ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", l.id); onArrastar(); }}
      onDragEnd={onFim}
      onDragOver={(ev) => { ev.preventDefault(); if (!alvo) setAlvo(true); }}
      onDragLeave={() => setAlvo(false)}
      onDrop={(ev) => { ev.preventDefault(); ev.stopPropagation(); setAlvo(false); onSoltarAntes(); }}
      onClick={onAbrir}
      className={`cursor-pointer rounded-xl border bg-superficie p-2.5 text-sm shadow-sm transition hover:border-destaque/60 ${alvo ? "border-t-2 border-t-destaque" : "border-borda"} ${arrastando ? "opacity-40" : tipo === "perdido" ? "opacity-70" : ""} ${tipo === "ganho" ? "border-l-4 border-l-bom" : tipo === "perdido" ? "border-l-4 border-l-critico" : ""}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{l.empresa || l.nome}</div>
          {l.empresa && <div className="truncate text-xs text-texto-3">{l.nome}</div>}
        </div>
        {wpp && (
          <a href={`https://wa.me/${wpp}`} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()} title="Abrir no WhatsApp"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-borda text-bom hover:bg-fundo">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.2c0-.1-.2-.2-.4-.3z" /></svg>
          </a>
        )}
      </div>
      {(l.valor || l.origem || l.nicho) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {!!l.valor && <span className="text-xs font-semibold">{brl.format(l.valor)}</span>}
          {l.nicho && <span className="rounded-md bg-fundo px-1.5 py-0.5 text-[11px] text-texto-2">{l.nicho}</span>}
          {l.origem && <span className="rounded-md bg-fundo px-1.5 py-0.5 text-[11px] text-texto-3">{l.origem}</span>}
        </div>
      )}
      {tipo === "perdido" && l.motivo_perda && <p className="mt-1.5 line-clamp-2 text-xs text-texto-3">Motivo: {l.motivo_perda}</p>}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-texto-3">
        {tipo !== "aberto" && <span className={`rounded px-1.5 py-0.5 font-semibold text-white ${COR_STATUS[tipo]}`}>{tipo === "ganho" ? "Ganho" : "Perdido"}{l.status_em ? ` ${dataBR(l.status_em)}` : ""}</span>}
        {tipo === "aberto" && followup && <span className={cor(followup)}>↻ falar {followup === hoje ? "hoje" : dataBR(followup)}</span>}
        {tipo === "aberto" && prox && <span className={cor(prox.data)} title={prox.titulo}>☐ {abertas.length} tarefa{abertas.length === 1 ? "" : "s"} · {prox.data === hoje ? "hoje" : dataBR(prox.data)}</span>}
        {tipo === "aberto" && !followup && !prox && <span className="text-atencao">sem próximo passo</span>}
        {tipo === "ganho" && l.cliente_id && <span className="text-bom">✓ cliente no painel</span>}
        <span className="ml-auto" title="Dias nesta etapa">{dias === 0 ? "hoje" : `${dias}d`}</span>
      </div>
    </article>
  );
}

const ROTULOS: Record<CampoLead, string> = {
  nome: "Nome do contato", empresa: "Empresa", telefone: "WhatsApp / telefone", email: "E-mail", instagram: "Instagram",
  site: "Site", cidade: "Cidade", nicho: "Nicho", origem: "Origem", valor: "Valor da proposta (R$/mês)",
  proximo_contato: "Falar de novo em", motivo_perda: "Motivo da perda",
};
const CAMPOS_FORM: CampoLead[] = ["nome", "empresa", "telefone", "email", "instagram", "site", "cidade", "nicho", "origem", "valor"];

function Painel({ lead, novoEm, etapas, hoje, tarefas, onFechar, onLead, onCriado, onExcluido, onTarefas, onCliente }: {
  lead: Lead | null; novoEm: string | null; etapas: Etapa[]; hoje: string; tarefas: Tarefa[];
  onFechar: () => void; onLead: (l: Lead) => void; onCriado: (l: Lead) => void; onExcluido: (id: string, ts: Tarefa[]) => void;
  onTarefas: (ts: Tarefa[]) => void; onCliente: () => void;
}) {
  const novo = !lead;
  const inicial = useMemo(() => {
    const v: Record<string, string> = {};
    for (const c of [...CAMPOS_FORM, "proximo_contato", "motivo_perda"] as CampoLead[]) v[c] = lead?.[c] == null ? "" : String(lead[c]);
    return v;
  }, [lead]);
  const [form, setForm] = useState(inicial);
  const [etapaNovo, setEtapaNovo] = useState(novoEm ?? etapas[0]?.id ?? "");
  const [nota, setNota] = useState("");
  const [tarefa, setTarefa] = useState("");
  const [dataTarefa, setDataTarefa] = useState(hoje);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [salvo, setSalvo] = useState("");
  const [perdendo, setPerdendo] = useState(false); // escolhendo o motivo antes de marcar como perdido
  const etapa = etapas.find((e) => e.id === (lead?.etapa ?? etapaNovo));

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onFechar]);

  async function fazer(f: () => Promise<void>) {
    setErro(""); setOcupado(true);
    try { await f(); } catch (e) { setErro(e instanceof Error ? e.message : String(e)); } finally { setOcupado(false); }
  }

  // lead existente: cada campo salva ao sair dele
  function salvarCampo(c: CampoLead) {
    if (novo || form[c] === inicial[c]) return;
    fazer(async () => {
      const { lead: l } = await chamar<{ lead: Lead }>({ op: "mudar", id: lead!.id, mudanca: { [c]: form[c] || null } as MudancaLead });
      onLead(l);
      setSalvo(ROTULOS[c]);
      setTimeout(() => setSalvo(""), 1500);
    });
  }
  const mudar = (c: CampoLead, v: string) => setForm((f) => ({ ...f, [c]: v }));
  const input = (c: CampoLead, extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label key={c} className="block text-xs text-texto-3">{ROTULOS[c]}
      <input value={form[c]} onChange={(e) => mudar(c, e.target.value)} onBlur={() => salvarCampo(c)} className={`${campo} mt-0.5 text-texto`} {...extra} />
    </label>
  );

  async function criar(ev: React.FormEvent) {
    ev.preventDefault();
    fazer(async () => {
      const mud = Object.fromEntries(Object.entries(form).filter(([, v]) => v)) as MudancaLead;
      const { lead: l } = await chamar<{ lead: Lead }>({ op: "criar", lead: { ...mud, etapa: etapaNovo } });
      onCriado(l);
    });
  }

  const wpp = whatsappDe(lead?.telefone ?? null);
  const quem = lead ? lead.empresa || lead.nome : "";
  const notas = [...(lead?.anotacoes ?? [])].reverse();

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <aside className="flex h-full w-full max-w-xl flex-col overflow-y-auto bg-fundo shadow-xl" role="dialog" aria-label={novo ? "Novo lead" : quem}>
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-borda bg-fundo px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-extrabold">{novo ? "Novo lead" : quem}</h2>
            {lead && <p className="text-xs text-texto-3">criado em {dataBR(lead.criado_em)} · {diasDesde(lead.etapa_em)} dia(s) em “{etapa?.nome}”</p>}
          </div>
          {salvo && <span className="text-xs text-bom">✓ {salvo} salvo</span>}
          <button type="button" onClick={onFechar} className="rounded-lg border border-borda px-2.5 py-1 text-sm text-texto-2 hover:text-texto" aria-label="Fechar">✕</button>
        </header>

        <div className="space-y-5 p-4">
          {erro && <p className="rounded-lg border border-critico/40 bg-critico/10 px-3 py-2 text-sm text-critico">{erro}</p>}

          {/* etapa + atalhos */}
          {lead && (
            <div className="flex flex-wrap items-center gap-2">
              <select value={lead.etapa} disabled={ocupado} className={`${caixa} font-semibold`}
                onChange={(e) => fazer(async () => {
                  const { lead: l } = await chamar<{ lead: Lead }>({ op: "mover", id: lead.id, etapa: e.target.value, ordem: -Date.now() / 1000 });
                  onLead(l);
                })}>
                {etapas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
              </select>
              {wpp && <a href={`https://wa.me/${wpp}`} target="_blank" rel="noreferrer" className="rounded-lg border border-borda px-3 py-2 text-sm font-semibold text-bom">WhatsApp</a>}
              {lead.telefone && <a href={`tel:${lead.telefone.replace(/[^\d+]/g, "")}`} className="rounded-lg border border-borda px-3 py-2 text-sm text-texto-2">Ligar</a>}
              {lead.email && <a href={`mailto:${lead.email}`} className="rounded-lg border border-borda px-3 py-2 text-sm text-texto-2">E-mail</a>}
              {lead.instagram && <a href={`https://instagram.com/${lead.instagram.replace(/^@|https?:\/\/(www\.)?instagram\.com\//g, "").replace(/\/$/, "")}`} target="_blank" rel="noreferrer" className="rounded-lg border border-borda px-3 py-2 text-sm text-texto-2">Instagram</a>}
              {lead.site && <a href={/^https?:/.test(lead.site) ? lead.site : `https://${lead.site}`} target="_blank" rel="noreferrer" className="rounded-lg border border-borda px-3 py-2 text-sm text-texto-2">Site</a>}
            </div>
          )}

          {/* situação: em aberto / ganho / perdido (o lead continua na etapa) */}
          {lead && (
            <div>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-borda bg-superficie p-1">
                {STATUS.map((x) => {
                  const sel = (perdendo ? "perdido" : lead.status) === x.id;
                  const cor = x.id === "ganho" ? "bg-bom" : x.id === "perdido" ? "bg-critico" : "bg-destaque";
                  return (
                    <button key={x.id} type="button" disabled={ocupado}
                      onClick={() => {
                        if (x.id === "perdido" && lead.status !== "perdido") { setPerdendo(true); return; }
                        setPerdendo(false);
                        if (x.id !== lead.status) fazer(async () => onLead((await chamar<{ lead: Lead }>({ op: "status", id: lead.id, status: x.id })).lead));
                      }}
                      className={`rounded-lg py-2 text-sm font-semibold ${sel ? `${cor} text-white` : "text-texto-2 hover:bg-fundo hover:text-texto"}`}>{x.nome}</button>
                  );
                })}
              </div>
              {lead.status !== "aberto" && lead.status_em && (
                <p className="mt-1 text-xs text-texto-3">{lead.status === "ganho" ? "Ganho" : "Perdido"} em {dataBR(lead.status_em)}, na etapa “{etapa?.nome}”.</p>
              )}
            </div>
          )}
          {lead && perdendo && (
            <div className="space-y-2 rounded-xl border border-critico/40 bg-critico/5 p-3">
              <p className="text-sm font-semibold">Por que perdeu? <span className="font-normal text-texto-3">(fica na etapa “{etapa?.nome}”)</span></p>
              <div className="flex flex-wrap gap-1.5">
                {MOTIVOS_SUGERIDOS.map((m) => (
                  <button key={m} type="button" onClick={() => mudar("motivo_perda", m)}
                    className={`rounded-full border px-2.5 py-1 text-xs ${form.motivo_perda === m ? "border-critico bg-critico text-white" : "border-borda text-texto-2"}`}>{m}</button>
                ))}
              </div>
              <textarea value={form.motivo_perda} onChange={(e) => mudar("motivo_perda", e.target.value)} rows={2} autoFocus
                placeholder="Escolha acima ou escreva o motivo" className={campo} />
              <div className="flex gap-2">
                <button type="button" disabled={ocupado} onClick={() => fazer(async () => {
                  onLead((await chamar<{ lead: Lead }>({ op: "status", id: lead.id, status: "perdido", motivo: form.motivo_perda })).lead);
                  setPerdendo(false);
                })} className="rounded-lg bg-critico px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Marcar como perdido</button>
                <button type="button" onClick={() => setPerdendo(false)} className="rounded-lg border border-borda px-3 py-1.5 text-sm text-texto-2">Cancelar</button>
              </div>
            </div>
          )}

          {/* ganho: virar cliente */}
          {lead && lead.status === "ganho" && (
            <div className="rounded-xl border border-bom/40 bg-bom/10 p-3 text-sm">
              {lead.cliente_id ? (
                <>✓ Já é cliente do painel. <Link href={`/clientes/${lead.cliente_id}`} className="font-semibold text-destaque underline">Abrir o cliente</Link></>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex-1">Fechou! Quer criar o cliente no painel com esses dados?</span>
                  <button type="button" disabled={ocupado} onClick={() => fazer(async () => {
                    const r = await chamar<{ lead: Lead; clienteId: string }>({ op: "virarCliente", id: lead.id });
                    onLead(r.lead);
                    onCliente();
                  })} className="rounded-lg bg-bom px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Virar cliente</button>
                </div>
              )}
            </div>
          )}
          {lead && lead.status === "perdido" && !perdendo && (
            <label className="block rounded-xl border border-critico/40 bg-critico/5 p-3 text-xs text-texto-3">{ROTULOS.motivo_perda}
              <textarea value={form.motivo_perda} onChange={(e) => mudar("motivo_perda", e.target.value)} onBlur={() => salvarCampo("motivo_perda")} rows={2}
                placeholder="Preço, sem verba agora, fechou com outro, não respondeu…" className={`${campo} mt-1 text-texto`} />
            </label>
          )}

          {/* próximo passo */}
          {lead && lead.status === "aberto" && !perdendo && (
            <section className="rounded-xl border border-borda bg-superficie p-3">
              <h3 className="text-sm font-bold">Próximo passo</h3>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <label className="text-xs text-texto-3">{ROTULOS.proximo_contato}
                  <input type="date" value={form.proximo_contato} onChange={(e) => mudar("proximo_contato", e.target.value)} onBlur={() => salvarCampo("proximo_contato")} className={`${caixa} mt-0.5 block text-texto`} />
                </label>
                {[1, 3, 7].map((d) => {
                  const iso = new Date(Date.parse(`${hoje}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
                  return (
                    <button key={d} type="button" disabled={ocupado} onClick={() => fazer(async () => {
                      mudar("proximo_contato", iso);
                      const { lead: l } = await chamar<{ lead: Lead }>({ op: "mudar", id: lead.id, mudanca: { proximo_contato: iso } });
                      onLead(l);
                    })} className="rounded-lg border border-borda px-2.5 py-2 text-xs text-texto-2 hover:text-texto">+{d} dia{d > 1 ? "s" : ""}</button>
                  );
                })}
              </div>

              <h4 className="mt-4 text-xs font-bold uppercase tracking-wide text-texto-3">Tarefas</h4>
              <ul className="mt-1.5 space-y-1">
                {tarefas.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={t.feita} disabled={ocupado} onChange={(e) => fazer(async () => onTarefas((await chamar<{ tarefas: Tarefa[] }>({ op: "tarefaFeita", tarefaId: t.id, feita: e.target.checked })).tarefas))} />
                    <span className={`min-w-0 flex-1 ${t.feita ? "text-texto-3 line-through" : ""}`}>{t.titulo.replace(` · ${quem}`, "")}</span>
                    <span className={`text-xs ${!t.feita && t.data < hoje ? "text-critico" : !t.feita && t.data === hoje ? "text-atencao" : "text-texto-3"}`}>{t.data === hoje ? "hoje" : dataBR(t.data)}</span>
                    <button type="button" title="Apagar tarefa" disabled={ocupado} onClick={() => fazer(async () => onTarefas((await chamar<{ tarefas: Tarefa[] }>({ op: "tarefaExcluir", tarefaId: t.id })).tarefas))} className="text-xs text-texto-3 hover:text-critico">✕</button>
                  </li>
                ))}
                {!tarefas.length && <li className="text-xs text-texto-3">Nenhuma tarefa. Ela também aparece em Tarefas, no dia marcado.</li>}
              </ul>
              <form className="mt-2 flex flex-wrap gap-2 sm:flex-nowrap" onSubmit={(ev) => {
                ev.preventDefault();
                if (!tarefa.trim()) return;
                fazer(async () => {
                  onTarefas((await chamar<{ tarefas: Tarefa[] }>({ op: "tarefa", id: lead.id, texto: tarefa, data: dataTarefa, quem })).tarefas);
                  setTarefa("");
                });
              }}>
                <input value={tarefa} onChange={(e) => setTarefa(e.target.value)} placeholder="Ex.: mandar proposta, ligar, enviar case…" className={`${campo} min-w-0 flex-1`} />
                <input type="date" value={dataTarefa} onChange={(e) => setDataTarefa(e.target.value)} className={`${caixa} shrink-0`} />
                <button disabled={ocupado || !tarefa.trim()} className="rounded-lg bg-destaque px-3 text-sm font-semibold text-white disabled:opacity-50">Adicionar</button>
              </form>
            </section>
          )}

          {/* anotações */}
          {lead && (
            <section>
              <h3 className="text-sm font-bold">Anotações</h3>
              <form className="mt-2 space-y-2" onSubmit={(ev) => {
                ev.preventDefault();
                fazer(async () => { onLead((await chamar<{ lead: Lead }>({ op: "anotar", id: lead.id, texto: nota })).lead); setNota(""); });
              }}>
                <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={3} placeholder="Como foi a conversa, dores, verba, objeções, o que ficou combinado…"
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.currentTarget.form as HTMLFormElement).requestSubmit(); }}
                  className={campo} />
                <button disabled={ocupado || !nota.trim()} className="rounded-lg bg-destaque px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Salvar anotação</button>
              </form>
              <ol className="mt-3 space-y-2">
                {notas.map((a) => (
                  <li key={a.id} className={`group rounded-lg px-3 py-2 text-sm ${a.sistema ? "text-xs text-texto-3" : "border border-borda bg-superficie"}`}>
                    <div className="flex items-start gap-2">
                      <p className="min-w-0 flex-1 whitespace-pre-wrap">{a.texto}</p>
                      {!a.sistema && (
                        <button type="button" title="Apagar anotação" className="text-xs text-texto-3 opacity-0 hover:text-critico group-hover:opacity-100"
                          onClick={() => confirm("Apagar esta anotação?") && fazer(async () => onLead((await chamar<{ lead: Lead }>({ op: "apagarAnotacao", id: lead.id, anotacaoId: a.id })).lead))}>✕</button>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-texto-3">{quando(a.em)}</div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* dados de contato */}
          <form onSubmit={criar} className="space-y-3">
            <h3 className="text-sm font-bold">{novo ? "Dados do lead" : "Contato e dados"}</h3>
            {novo && (
              <label className="block text-xs text-texto-3">Etapa
                <select value={etapaNovo} onChange={(e) => setEtapaNovo(e.target.value)} className={`${campo} mt-0.5 text-texto`}>
                  {etapas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
                </select>
              </label>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {input("nome", { required: true, autoFocus: novo, placeholder: "Quem você está falando" })}
              {input("empresa", { placeholder: "Clínica, loja, construtora…" })}
              {input("telefone", { inputMode: "tel", placeholder: "(65) 99999-9999" })}
              {input("email", { type: "email" })}
              {input("instagram", { placeholder: "@perfil" })}
              {input("site")}
              {input("cidade")}
              {input("nicho", { placeholder: "Odonto, imobiliária, estética…" })}
              {input("origem", { list: "origens-lead", placeholder: "De onde veio" })}
              {input("valor", { inputMode: "decimal", placeholder: "Ex.: 1500" })}
            </div>
            <datalist id="origens-lead">{ORIGENS_SUGERIDAS.map((o) => <option key={o} value={o} />)}</datalist>
            {novo ? (
              <button disabled={ocupado || !form.nome.trim()} className="w-full rounded-[10px] bg-destaque py-2.5 text-sm font-semibold text-white disabled:opacity-50">Criar lead</button>
            ) : (
              <p className="text-xs text-texto-3">Cada campo salva sozinho quando você sai dele.</p>
            )}
          </form>

          {lead && (
            <button type="button" disabled={ocupado} onClick={() => confirm(`Apagar o lead "${quem}" com as anotações e tarefas dele?`) && fazer(async () => {
              const r = await chamar<{ tarefas: Tarefa[] }>({ op: "excluir", id: lead.id });
              onExcluido(lead.id, r.tarefas);
            })} className="text-xs text-texto-3 underline hover:text-critico">Apagar lead</button>
          )}
        </div>
      </aside>
    </div>
  );
}

function EditorEtapas({ etapas, leads, onFechar, onSalvo }: { etapas: Etapa[]; leads: Lead[]; onFechar: () => void; onSalvo: (es: Etapa[]) => void }) {
  const [lista, setLista] = useState(etapas);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const conta = (id: string) => leads.filter((l) => l.etapa === id).length;
  const mover = (i: number, d: number) => setLista((xs) => {
    const ys = [...xs];
    const j = i + d;
    if (j < 0 || j >= ys.length) return xs;
    [ys[i], ys[j]] = [ys[j], ys[i]];
    return ys;
  });
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div className="w-full max-w-lg rounded-2xl border border-borda bg-fundo p-4 shadow-xl" role="dialog" aria-label="Editar etapas">
        <h2 className="text-lg font-extrabold">Etapas do Kanban</h2>
        <p className="mt-1 text-xs text-texto-3">As etapas são o caminho do lead. Ganho e perdido não são etapas: marque dentro do lead, e ele fica parado na etapa onde aconteceu. Só dá para apagar etapa sem leads.</p>
        <ul className="mt-3 space-y-2">
          {lista.map((e, i) => (
            <li key={e.id} className="flex items-center gap-1.5">
              <div className="flex flex-col">
                <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} className="px-1 text-xs text-texto-3 disabled:opacity-30" aria-label="Subir">▲</button>
                <button type="button" onClick={() => mover(i, 1)} disabled={i === lista.length - 1} className="px-1 text-xs text-texto-3 disabled:opacity-30" aria-label="Descer">▼</button>
              </div>
              <input value={e.nome} onChange={(ev) => setLista((xs) => xs.map((x) => (x.id === e.id ? { ...x, nome: ev.target.value } : x)))} className={`${caixa} min-w-0 flex-1`} />
              <button type="button" disabled={conta(e.id) > 0} title={conta(e.id) ? `Tem ${conta(e.id)} lead(s): mova antes` : "Apagar etapa"}
                onClick={() => setLista((xs) => xs.filter((x) => x.id !== e.id))} className="px-1.5 text-sm text-texto-3 hover:text-critico disabled:opacity-30">✕</button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setLista((xs) => {
          return [...xs, { id: crypto.randomUUID().slice(0, 8), nome: "Nova etapa" }];
        })} className="mt-2 text-sm font-semibold text-destaque">+ Adicionar etapa</button>
        {erro && <p className="mt-2 text-sm text-critico">{erro}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onFechar} className="rounded-lg border border-borda px-3 py-2 text-sm text-texto-2">Cancelar</button>
          <button type="button" disabled={ocupado} onClick={async () => {
            setErro(""); setOcupado(true);
            try { onSalvo((await chamar<{ etapas: Etapa[] }>({ op: "etapas", etapas: lista })).etapas); } catch (e) { setErro(e instanceof Error ? e.message : String(e)); } finally { setOcupado(false); }
          }} className="rounded-lg bg-destaque px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Salvar etapas</button>
        </div>
      </div>
    </div>
  );
}

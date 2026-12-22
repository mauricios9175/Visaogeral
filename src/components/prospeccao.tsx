"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Tarefa } from "@/lib/tarefas";
import {
  ORIGENS_SUGERIDAS, leadDoLink, whatsappDe,
  type CampoLead, type Etapa, type Lead, type MudancaLead, type TipoEtapa,
} from "@/lib/prospeccao-tipos";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const hojeBR = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const dataBR = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}${a === hojeBR().slice(0, 4) ? "" : `/${a.slice(2)}`}`; };
const quando = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const diasDesde = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));
// caixa = campo sem largura (para quem define a própria); campo = ocupa a linha toda
const caixa = "rounded-lg border border-borda bg-fundo px-2.5 py-2 text-sm outline-none focus:border-destaque";
const campo = `w-full ${caixa}`;
const COR_TIPO: Record<TipoEtapa, string> = { aberta: "bg-destaque", ganho: "bg-bom", perdido: "bg-critico" };

async function chamar<T>(corpo: object): Promise<T> {
  const r = await fetch("/api/prospeccao", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({ erro: `Erro ${r.status}` }));
  if (!r.ok || j.erro) throw new Error(j.erro ?? `Erro ${r.status}`);
  return j as T;
}

type Filtro = "todos" | "followup" | "semPasso";

export function Prospeccao({ leadsIniciais, etapasIniciais, tarefasIniciais }: { leadsIniciais: Lead[]; etapasIniciais: Etapa[]; tarefasIniciais: Tarefa[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const [leads, setLeads] = useState(leadsIniciais);
  const [etapas, setEtapas] = useState(etapasIniciais);
  const [tarefas, setTarefas] = useState(tarefasIniciais);
  const [aberto, setAberto] = useState<string | null>(params.get("lead"));
  const [novoEm, setNovoEm] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null); // coluna sob o arraste
  const [editarEtapas, setEditarEtapas] = useState(false);
  const [erro, setErro] = useState("");
  const hoje = hojeBR();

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

  // tarefas abertas por lead (a mais próxima primeiro)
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

  const tipoDe = useMemo(() => new Map(etapas.map((e) => [e.id, e.tipo])), [etapas]);
  const precisaAtencao = useCallback((l: Lead) => {
    if (tipoDe.get(l.etapa) !== "aberta") return false;
    const prox = tarefasPorLead.get(l.id)?.find((t) => !t.feita)?.data;
    return (!!l.proximo_contato && l.proximo_contato <= hoje) || (!!prox && prox <= hoje);
  }, [tipoDe, tarefasPorLead, hoje]);
  const semPasso = useCallback((l: Lead) => tipoDe.get(l.etapa) === "aberta" && !l.proximo_contato && !tarefasPorLead.get(l.id)?.some((t) => !t.feita), [tipoDe, tarefasPorLead]);

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return leads.filter((l) => {
      if (filtro === "followup" && !precisaAtencao(l)) return false;
      if (filtro === "semPasso" && !semPasso(l)) return false;
      if (!q) return true;
      return [l.nome, l.empresa, l.telefone, l.email, l.instagram, l.cidade, l.nicho, l.origem].some((v) => v?.toLowerCase().includes(q));
    });
  }, [leads, busca, filtro, precisaAtencao, semPasso]);

  // números do topo
  const resumo = useMemo(() => {
    const mes = hoje.slice(0, 7);
    const abertos = leads.filter((l) => tipoDe.get(l.etapa) === "aberta");
    const ganhosMes = leads.filter((l) => tipoDe.get(l.etapa) === "ganho" && l.etapa_em.slice(0, 7) === mes);
    const perdidosMes = leads.filter((l) => tipoDe.get(l.etapa) === "perdido" && l.etapa_em.slice(0, 7) === mes);
    return {
      abertos: abertos.length,
      negociacao: abertos.reduce((s, l) => s + (l.valor ?? 0), 0),
      ganhos: ganhosMes.length,
      ganhosValor: ganhosMes.reduce((s, l) => s + (l.valor ?? 0), 0),
      perdidos: perdidosMes.length,
      atencao: leads.filter(precisaAtencao).length,
      semPasso: leads.filter(semPasso).length,
      novosMes: leads.filter((l) => l.criado_em.slice(0, 7) === mes).length,
    };
  }, [leads, tipoDe, precisaAtencao, semPasso, hoje]);

  async function soltar(etapa: string, antesDe: string | null) {
    const id = arrastando;
    setArrastando(null);
    setSobre(null);
    if (!id || id === antesDe) return;
    const lead = leads.find((l) => l.id === id);
    if (!lead) return;
    // nova posição: entre o card de cima e o de baixo (ou no fim da coluna)
    const coluna = leads.filter((l) => l.etapa === etapa && l.id !== id).sort((a, b) => a.ordem - b.ordem);
    const i = antesDe ? coluna.findIndex((l) => l.id === antesDe) : coluna.length;
    const cima = coluna[i - 1]?.ordem, baixo = coluna[i]?.ordem;
    const ordem = cima == null && baixo == null ? 0 : cima == null ? baixo! - 1000 : baixo == null ? cima + 1000 : (cima + baixo) / 2;
    const anterior = lead;
    trocar({ ...lead, etapa, ordem, etapa_em: lead.etapa === etapa ? lead.etapa_em : new Date().toISOString() });
    await tentar(async () => {
      try {
        const { lead: l } = await chamar<{ lead: Lead }>({ op: "mover", id, etapa, ordem });
        trocar(l);
        // foi para Perdido: abre para escrever o motivo; Fechado: abre para virar cliente
        const tipo = tipoDe.get(etapa);
        if (lead.etapa !== etapa && (tipo === "perdido" || (tipo === "ganho" && !l.cliente_id))) abrir(id);
      } catch (e) {
        trocar(anterior);
        throw e;
      }
    });
  }

  const leadAberto = aberto ? leads.find((l) => l.id === aberto) ?? null : null;
  const chip = (sel: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold ${sel ? "border-destaque bg-destaque text-white" : "border-borda bg-superficie text-texto-2 hover:text-texto"}`;

  return (
    <div className="space-y-4">
      {/* números */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Numero rotulo="Em negociação" valor={brl.format(resumo.negociacao)} sub={`${resumo.abertos} lead${resumo.abertos === 1 ? "" : "s"} abertos`} />
        <Numero rotulo="Fechados no mês" valor={String(resumo.ganhos)} sub={resumo.ganhosValor ? `${brl.format(resumo.ganhosValor)}/mês` : "—"} cor="text-bom" />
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
          <button type="button" onClick={() => setFiltro("todos")} className={chip(filtro === "todos")}>Todos</button>
          <button type="button" onClick={() => setFiltro("followup")} className={chip(filtro === "followup")}>Falar hoje {resumo.atencao ? `(${resumo.atencao})` : ""}</button>
          <button type="button" onClick={() => setFiltro("semPasso")} className={chip(filtro === "semPasso")}>Sem próximo passo {resumo.semPasso ? `(${resumo.semPasso})` : ""}</button>
        </div>
        <button type="button" onClick={() => setEditarEtapas(true)} className="ml-auto rounded-lg border border-borda px-3 py-1.5 text-xs text-texto-2 hover:text-texto">Editar etapas</button>
      </div>
      {erro && <p className="rounded-lg border border-critico/40 bg-critico/10 px-3 py-2 text-sm text-critico">{erro}</p>}

      {/* Kanban */}
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 lg:mx-0 lg:px-0">
        {etapas.map((e) => {
          const cards = visiveis.filter((l) => l.etapa === e.id).sort((a, b) => a.ordem - b.ordem);
          const total = cards.reduce((s, l) => s + (l.valor ?? 0), 0);
          return (
            <section key={e.id}
              onDragOver={(ev) => { ev.preventDefault(); if (sobre !== e.id) setSobre(e.id); }}
              onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setSobre(null); }}
              onDrop={(ev) => { ev.preventDefault(); soltar(e.id, null); }}
              className={`flex w-[78vw] max-w-[290px] shrink-0 snap-start flex-col rounded-2xl border bg-superficie/60 sm:w-[270px] ${sobre === e.id ? "border-destaque" : "border-borda"}`}>
              <header className="flex items-center gap-2 border-b border-borda px-3 py-2.5">
                <span className={`h-2 w-2 rounded-full ${COR_TIPO[e.tipo]}`} />
                <h2 className="min-w-0 flex-1 truncate text-sm font-bold">{e.nome}</h2>
                <span className="text-xs text-texto-3">{cards.length}{total ? ` · ${brl.format(total)}` : ""}</span>
                <button type="button" title={`Novo lead em ${e.nome}`} onClick={() => { abrir(null); setNovoEm(e.id); }}
                  className="grid h-6 w-6 place-items-center rounded-md text-texto-3 hover:bg-fundo hover:text-texto">+</button>
              </header>
              <div className="flex min-h-24 flex-1 flex-col gap-2 p-2">
                {cards.map((l) => (
                  <Card key={l.id} lead={l} tipo={e.tipo} hoje={hoje} tarefas={tarefasPorLead.get(l.id) ?? []}
                    arrastando={arrastando === l.id}
                    onAbrir={() => abrir(l.id)}
                    onArrastar={() => setArrastando(l.id)}
                    onFim={() => { setArrastando(null); setSobre(null); }}
                    onSoltarAntes={() => soltar(e.id, l.id)} />
                ))}
                {!cards.length && <p className="px-1 py-4 text-center text-xs text-texto-3">{busca || filtro !== "todos" ? "Nada com esse filtro." : "Arraste um card para cá."}</p>}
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

function Numero({ rotulo, valor, sub, cor }: { rotulo: string; valor: string; sub: string; cor?: string }) {
  return (
    <div className="rounded-2xl border border-borda bg-superficie px-3.5 py-3">
      <div className="text-xs text-texto-3">{rotulo}</div>
      <div className={`mt-0.5 text-xl font-extrabold tracking-tight ${cor ?? ""}`}>{valor}</div>
      <div className="text-xs text-texto-3">{sub}</div>
    </div>
  );
}

function Card({ lead: l, tipo, hoje, tarefas, arrastando, onAbrir, onArrastar, onFim, onSoltarAntes }: {
  lead: Lead; tipo: TipoEtapa; hoje: string; tarefas: Tarefa[]; arrastando: boolean;
  onAbrir: () => void; onArrastar: () => void; onFim: () => void; onSoltarAntes: () => void;
}) {
  const [alvo, setAlvo] = useState(false);
  const wpp = whatsappDe(l.telefone);
  const abertas = tarefas.filter((t) => !t.feita);
  const prox = abertas[0];
  const dias = diasDesde(l.etapa_em);
  const followup = l.proximo_contato;
  const cor = (d: string) => (d < hoje ? "text-critico" : d === hoje ? "text-atencao" : "text-texto-3");
  return (
    <article draggable
      onDragStart={(ev) => { ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", l.id); onArrastar(); }}
      onDragEnd={onFim}
      onDragOver={(ev) => { ev.preventDefault(); if (!alvo) setAlvo(true); }}
      onDragLeave={() => setAlvo(false)}
      onDrop={(ev) => { ev.preventDefault(); ev.stopPropagation(); setAlvo(false); onSoltarAntes(); }}
      onClick={onAbrir}
      className={`cursor-pointer rounded-xl border bg-superficie p-2.5 text-sm shadow-sm transition hover:border-destaque/60 ${alvo ? "border-t-2 border-t-destaque" : "border-borda"} ${arrastando ? "opacity-40" : ""}`}>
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
        {tipo === "aberta" && followup && <span className={cor(followup)}>↻ falar {followup === hoje ? "hoje" : dataBR(followup)}</span>}
        {tipo === "aberta" && prox && <span className={cor(prox.data)} title={prox.titulo}>☐ {abertas.length} tarefa{abertas.length === 1 ? "" : "s"} · {prox.data === hoje ? "hoje" : dataBR(prox.data)}</span>}
        {tipo === "aberta" && !followup && !prox && <span className="text-atencao">sem próximo passo</span>}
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

          {/* fechado: virar cliente */}
          {lead && etapa?.tipo === "ganho" && (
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
          {lead && etapa?.tipo === "perdido" && (
            <label className="block rounded-xl border border-critico/40 bg-critico/5 p-3 text-xs text-texto-3">{ROTULOS.motivo_perda}
              <textarea value={form.motivo_perda} onChange={(e) => mudar("motivo_perda", e.target.value)} onBlur={() => salvarCampo("motivo_perda")} rows={2}
                autoFocus={!lead.motivo_perda} placeholder="Preço, sem verba agora, fechou com outro, não respondeu…" className={`${campo} mt-1 text-texto`} />
            </label>
          )}

          {/* próximo passo */}
          {lead && etapa?.tipo === "aberta" && (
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
        <p className="mt-1 text-xs text-texto-3">“Ganho” conta como fechado (e oferece virar cliente). “Perdido” pede o motivo. Só dá para apagar etapa vazia.</p>
        <ul className="mt-3 space-y-2">
          {lista.map((e, i) => (
            <li key={e.id} className="flex items-center gap-1.5">
              <div className="flex flex-col">
                <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} className="px-1 text-xs text-texto-3 disabled:opacity-30" aria-label="Subir">▲</button>
                <button type="button" onClick={() => mover(i, 1)} disabled={i === lista.length - 1} className="px-1 text-xs text-texto-3 disabled:opacity-30" aria-label="Descer">▼</button>
              </div>
              <input value={e.nome} onChange={(ev) => setLista((xs) => xs.map((x) => (x.id === e.id ? { ...x, nome: ev.target.value } : x)))} className={`${caixa} min-w-0 flex-1`} />
              <select value={e.tipo} onChange={(ev) => setLista((xs) => xs.map((x) => (x.id === e.id ? { ...x, tipo: ev.target.value as TipoEtapa } : x)))} className={`${caixa} w-32 shrink-0`}>
                <option value="aberta">Em aberto</option>
                <option value="ganho">Ganho</option>
                <option value="perdido">Perdido</option>
              </select>
              <button type="button" disabled={conta(e.id) > 0} title={conta(e.id) ? `Tem ${conta(e.id)} lead(s): mova antes` : "Apagar etapa"}
                onClick={() => setLista((xs) => xs.filter((x) => x.id !== e.id))} className="px-1.5 text-sm text-texto-3 hover:text-critico disabled:opacity-30">✕</button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setLista((xs) => {
          // nova etapa entra antes das de ganho/perdido
          const i = xs.findIndex((x) => x.tipo !== "aberta");
          const nova: Etapa = { id: crypto.randomUUID().slice(0, 8), nome: "Nova etapa", tipo: "aberta" };
          return i < 0 ? [...xs, nova] : [...xs.slice(0, i), nova, ...xs.slice(i)];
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

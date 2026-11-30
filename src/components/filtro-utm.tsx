"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Filtros da tabela "Origem por UTM": escolher campanhas (uma ou várias) e "Só o que está rodando".
 * Ficam na URL (utmc=…&rodando=1), então valem para todas as abas e sobrevivem ao recarregar.
 */
type FunilFiltro = { id: string; nome: string; leads: number; etapas: { id: string; nome: string; leads: number }[] };

export function FiltroUtm({ campanhas, escolhidas, funis, funisEscolhidos, rodando, podeRodando }: {
  campanhas: { nome: string; leads: number; rodando: boolean }[];
  escolhidas: string[];
  funis: FunilFiltro[];
  funisEscolhidos: string[]; // "<funil>" (o funil inteiro) ou "<funil>::<etapa>"
  rodando: boolean;
  podeRodando: boolean; // a aba atual tem como saber o que está rodando (Mídia, Campanha, Conteúdo)
}) {
  const router = useRouter();
  const pathname = usePathname();
  const busca = useSearchParams();
  const [aberto, setAberto] = useState(false);
  const [sel, setSel] = useState(new Set(escolhidas));
  const [q, setQ] = useState("");

  function ir(mudar: (p: URLSearchParams) => void) {
    const p = new URLSearchParams(busca.toString());
    mudar(p);
    router.push(`${pathname}?${p.toString()}#utm`, { scroll: false });
  }
  const aplicar = (lista: Set<string>) => {
    setAberto(false);
    ir((p) => { p.delete("utmc"); for (const c of lista) p.append("utmc", c); });
  };
  const alternarRodando = () => ir((p) => { if (rodando) p.delete("rodando"); else p.set("rodando", "1"); });

  const termo = q.trim().toLowerCase();
  const lista = [...campanhas]
    .sort((a, b) => Number(b.rodando) - Number(a.rodando) || b.leads - a.leads)
    .filter((c) => !termo || c.nome.toLowerCase().includes(termo));
  const chip = (ligado: boolean) =>
    `rounded-md border px-2.5 py-1 text-xs ${ligado ? "border-destaque bg-destaque/15 text-texto" : "border-borda text-texto-2 hover:text-texto"}`;

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-borda px-3 py-2">
      <div className="relative">
        <button type="button" onClick={() => setAberto((x) => !x)} className={chip(escolhidas.length > 0)} aria-expanded={aberto}>
          {escolhidas.length === 0 ? "Campanhas: todas" : escolhidas.length === 1 ? `Campanha: ${escolhidas[0].slice(0, 40)}` : `${escolhidas.length} campanhas`} ▾
        </button>
        {aberto && (
          <div className="absolute left-0 top-full z-30 mt-1 w-[min(420px,85vw)] rounded-xl border border-borda bg-superficie p-2 shadow-xl">
            {campanhas.length > 8 && (
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar campanha…" autoFocus
                className="mb-2 min-h-8 w-full rounded-lg border border-borda bg-fundo px-2.5 text-sm outline-none focus:border-destaque" />
            )}
            <ul className="max-h-72 space-y-0.5 overflow-y-auto text-sm">
              {lista.map((c) => (
                <li key={c.nome}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 hover:bg-fundo">
                    <input type="checkbox" checked={sel.has(c.nome)}
                      onChange={() => setSel((s) => { const n = new Set(s); if (n.has(c.nome)) n.delete(c.nome); else n.add(c.nome); return n; })} />
                    <span className={`min-w-0 flex-1 truncate ${c.rodando ? "" : "text-texto-3"}`} title={c.nome}>{c.nome}</span>
                    {c.rodando && <span className="text-[11px] text-bom" title="Rodando agora">● rodando</span>}
                    <span className="text-xs tabular-nums text-texto-3">{c.leads}</span>
                  </label>
                </li>
              ))}
              {!lista.length && <li className="px-2 py-1 text-texto-3">Nenhuma campanha com UTM no período.</li>}
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-borda pt-2">
              <button type="button" onClick={() => aplicar(sel)} className="rounded-lg bg-destaque px-3 py-1 text-xs font-semibold text-white">Aplicar</button>
              <button type="button" onClick={() => setSel(new Set(campanhas.filter((c) => c.rodando).map((c) => c.nome)))} className={chip(false)}>Só as rodando</button>
              <button type="button" onClick={() => { setSel(new Set()); aplicar(new Set()); }} className={chip(false)}>Todas</button>
              <span className="ml-auto text-xs text-texto-3">{sel.size ? `${sel.size} marcada(s)` : "nenhuma = todas"}</span>
            </div>
          </div>
        )}
      </div>
      {funis.length > 0 && <FiltroFunil funis={funis} escolhidos={funisEscolhidos} aplicar={(lista) =>
        ir((p) => { p.delete("utmf"); for (const f of lista) p.append("utmf", f); })} chip={chip} />}
      {podeRodando && (
        <button type="button" onClick={alternarRodando} aria-pressed={rodando} className={chip(rodando)}
          title="Esconde as linhas de campanhas, conjuntos e anúncios que não estão rodando no Meta/Google agora (cruza pelo nome)">
          Só o que está rodando
        </button>
      )}
      {(escolhidas.length > 0 || funisEscolhidos.length > 0 || rodando) && (
        <button type="button" onClick={() => { setSel(new Set()); ir((p) => { p.delete("utmc"); p.delete("utmf"); p.delete("rodando"); }); }}
          className="text-xs text-destaque underline">limpar filtros</button>
      )}
    </div>
  );
}

/** Funil e etapa (onde o lead está hoje no CRM): marcar o funil pega todas as etapas dele; ou só algumas etapas. */
function FiltroFunil({ funis, escolhidos, aplicar, chip }: {
  funis: FunilFiltro[]; escolhidos: string[]; aplicar: (lista: string[]) => void; chip: (ligado: boolean) => string;
}) {
  const [aberto, setAberto] = useState(false);
  const [sel, setSel] = useState(new Set(escolhidos));
  const nomeDe = (v: string) => {
    const [f, e] = v.split("::");
    const funil = funis.find((x) => x.id === f);
    return e ? `${funil?.etapas.find((x) => x.id === e)?.nome ?? e}` : funil?.nome ?? f;
  };
  const alternar = (v: string) => setSel((s) => { const n = new Set(s); if (n.has(v)) n.delete(v); else n.add(v); return n; });
  const alternarFunil = (f: FunilFiltro) => setSel((s) => {
    const n = new Set([...s].filter((v) => !v.startsWith(`${f.id}::`))); // o funil inteiro substitui as etapas dele
    if (n.has(f.id)) n.delete(f.id); else n.add(f.id);
    return n;
  });
  const rotulo = escolhidos.length === 0 ? "Funil e etapa: todos" : escolhidos.length === 1 ? `Funil/etapa: ${nomeDe(escolhidos[0]).slice(0, 36)}` : `${escolhidos.length} funis/etapas`;
  return (
    <div className="relative">
      <button type="button" onClick={() => setAberto((x) => !x)} className={chip(escolhidos.length > 0)} aria-expanded={aberto}>{rotulo} ▾</button>
      {aberto && (
        <div className="absolute left-0 top-full z-30 mt-1 w-[min(420px,85vw)] rounded-xl border border-borda bg-superficie p-2 shadow-xl">
          <p className="px-2 pb-1 text-[11px] text-texto-3">Onde o lead está hoje no CRM. Marque o funil inteiro ou só algumas etapas.</p>
          <ul className="max-h-80 space-y-1 overflow-y-auto text-sm">
            {funis.map((f) => (
              <li key={f.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 font-medium hover:bg-fundo">
                  <input type="checkbox" checked={sel.has(f.id)} onChange={() => alternarFunil(f)} />
                  <span className="min-w-0 flex-1 truncate" title={f.nome}>{f.nome}</span>
                  <span className="text-xs tabular-nums text-texto-3">{f.leads}</span>
                </label>
                <ul className="ml-6 border-l border-borda pl-2">
                  {f.etapas.map((e) => {
                    const v = `${f.id}::${e.id}`;
                    return (
                      <li key={v}>
                        <label className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-0.5 hover:bg-fundo ${sel.has(f.id) ? "opacity-50" : ""}`}>
                          <input type="checkbox" disabled={sel.has(f.id)} checked={sel.has(f.id) || sel.has(v)} onChange={() => alternar(v)} />
                          <span className="min-w-0 flex-1 truncate text-texto-2" title={e.nome}>{e.nome}</span>
                          <span className="text-xs tabular-nums text-texto-3">{e.leads}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-borda pt-2">
            <button type="button" onClick={() => { setAberto(false); aplicar([...sel]); }} className="rounded-lg bg-destaque px-3 py-1 text-xs font-semibold text-white">Aplicar</button>
            <button type="button" onClick={() => { setSel(new Set()); setAberto(false); aplicar([]); }} className={chip(false)}>Todos</button>
            <span className="ml-auto text-xs text-texto-3">{sel.size ? `${sel.size} marcado(s)` : "nenhum = todos"}</span>
          </div>
        </div>
      )}
    </div>
  );
}

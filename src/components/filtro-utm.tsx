"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Filtros da tabela "Origem por UTM": escolher campanhas (uma ou várias) e "Só o que está rodando".
 * Ficam na URL (utmc=…&rodando=1), então valem para todas as abas e sobrevivem ao recarregar.
 */
export function FiltroUtm({ campanhas, escolhidas, rodando, podeRodando }: {
  campanhas: { nome: string; leads: number; rodando: boolean }[];
  escolhidas: string[];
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
      {podeRodando && (
        <button type="button" onClick={alternarRodando} aria-pressed={rodando} className={chip(rodando)}
          title="Esconde as linhas de campanhas, conjuntos e anúncios que não estão rodando no Meta/Google agora (cruza pelo nome)">
          Só o que está rodando
        </button>
      )}
      {(escolhidas.length > 0 || rodando) && (
        <button type="button" onClick={() => { setSel(new Set()); ir((p) => { p.delete("utmc"); p.delete("rodando"); }); }}
          className="text-xs text-destaque underline">limpar filtros</button>
      )}
    </div>
  );
}

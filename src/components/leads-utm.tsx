"use client";

import { useCallback, useEffect, useState } from "react";
import type { LeadDaUtm } from "@/lib/consultas";

const data = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
const dinheiro = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

/** Nome da linha da tabela "Origem por UTM": clicar abre os leads daquela linha, com a origem de cada um. */
export function AbrirLeadsUtm({ nome, consulta }: { nome: string; consulta: string }) {
  const [aberto, setAberto] = useState(false);
  const fechar = useCallback(() => setAberto(false), []);
  return (
    <>
      <button type="button" data-abre-leads onClick={() => setAberto(true)} title={`${nome} · clique para ver os leads`}
        className="block w-full truncate text-left hover:text-destaque hover:underline">
        {nome}
      </button>
      {aberto && <JanelaLeads nome={nome} consulta={consulta} fechar={fechar} />}
    </>
  );
}

function JanelaLeads({ nome, consulta, fechar }: { nome: string; consulta: string; fechar: () => void }) {
  const [leads, setLeads] = useState<LeadDaUtm[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    fetch(`/api/crm/leads-utm?${consulta}`).then((r) => r.json()).then((j) => {
      if (!vivo) return;
      if (j.erro) setErro(j.erro); else setLeads(j.leads);
    }, (e) => vivo && setErro(String(e)));
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    document.addEventListener("keydown", esc);
    return () => { vivo = false; document.removeEventListener("keydown", esc); };
  }, [consulta, fechar]);

  const criados = leads?.filter((l) => l.criadoNoPeriodo).length ?? 0;
  const ganhos = leads?.filter((l) => l.ganho === true).length ?? 0;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-3 sm:p-8" onClick={fechar} role="dialog" aria-modal>
      <div className="w-full max-w-4xl rounded-2xl border border-borda bg-superficie text-left text-sm font-normal" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 border-b border-borda p-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-texto-3">Leads de</p>
            <h2 className="break-words font-semibold">{nome}</h2>
            {leads && <p className="mt-1 text-xs text-texto-3">{criados} criado(s) no período · {ganhos} ganho(s){leads.length >= 300 ? " · mostrando os 300 mais recentes" : ""}</p>}
          </div>
          <button type="button" onClick={fechar} className="rounded-lg border border-borda px-3 py-1 text-xs hover:border-destaque">Fechar</button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto">
          {erro && <p className="p-4 text-critico">Não consegui buscar: {erro}</p>}
          {!leads && !erro && <p className="p-4 text-texto-3">Buscando…</p>}
          {leads?.length === 0 && <p className="p-4 text-texto-3">Nenhum lead nesta linha.</p>}
          <ul className="divide-y divide-borda">
            {leads?.map((l) => (
              <li key={l.id} className="space-y-1 px-4 py-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-medium">{l.nome ?? "(sem nome)"}</span>
                  <span className="text-xs text-texto-3">criado {data(l.criado_em)}{l.fechado_em ? ` · fechado ${data(l.fechado_em)}` : ""}</span>
                  <span className={`text-xs ${l.ganho === true ? "text-bom" : l.ganho === false ? "text-critico" : "text-texto-2"}`}>
                    {l.ganho === true ? `Ganho${l.valor ? ` · ${dinheiro(l.valor)}` : ""}` : l.ganho === false ? "Perdido" : "Em aberto"}
                  </span>
                  {l.qualificado && <span className="text-xs text-destaque">qualificado</span>}
                  {!l.criadoNoPeriodo && <span className="text-xs text-atencao" title="Conta só como venda: o lead foi criado antes do período">criado antes do período</span>}
                </div>
                <div className="text-xs text-texto-2">
                  {[l.funil, l.etapa].filter(Boolean).join(" · ") || "—"} · Fonte no CRM: {l.origem ?? "sem fonte"}
                  {l.anuncio && <span className="text-destaque"> (anúncio)</span>}
                  {!l.noFunil && <span className="text-texto-3"> · fora do funil do relatório</span>}
                </div>
                {l.utms.length > 0 && (
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-texto-3">
                    {l.utms.map(([k, v]) => <span key={k}>{k}: <span className="text-texto-2">{v}</span></span>)}
                  </div>
                )}
                {(l.primeiroAcesso || l.ultimoAcesso) && (
                  <div className="text-xs text-texto-3">
                    {l.primeiroAcesso && <div>Primeiro acesso do contato: <span className="text-texto-2">{l.primeiroAcesso}</span></div>}
                    {l.ultimoAcesso && <div>Último acesso do contato: <span className="text-texto-2">{l.ultimoAcesso}</span></div>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

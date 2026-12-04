"use client";

import { useState } from "react";
import type { ConfigEmpresa, LayoutRelatorio, LogoEmpresa } from "@/lib/empresas";
import { enviarImagem } from "./enviar-midia";
import { COLUNAS_PADRAO, COLUNAS_RELATORIO, colunasValidas, type ColunaRelatorio } from "@/lib/colunas-relatorio";
import { SLIDES_RELATORIO, slideLigado, slidesValidos, type SlideRelatorio } from "@/lib/slides-relatorio";

type Empresa = ConfigEmpresa & { clientes: number; ativos: number; logoUrl?: string | null };
type Layout = { chave: string; nome: string; descricao: string };

const link = (id: string) => `https://docs.google.com/presentation/d/${id}/edit`;

/** Miniatura do relatório nas cores escolhidas (capa + um cartão do resumo + barras). */
function Previa({ e, logo }: { e: Pick<ConfigEmpresa, "primaria" | "destaque" | "fonte" | "nome">; logo?: string | null }) {
  const p = `#${e.primaria}`, d = `#${e.destaque}`;
  return (
    <div className="flex gap-2" style={{ fontFamily: `"${e.fonte}", sans-serif` }} aria-hidden>
      <div className="relative flex h-[72px] w-[128px] flex-col justify-center rounded-md px-2.5 text-white" style={{ background: p, borderBottom: `5px solid ${d}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo && <img src={logo} alt="" className="absolute right-1.5 top-1.5 max-h-4 max-w-[40px] object-contain" />}
        <span className="text-[7px] font-bold uppercase" style={{ color: d }}>Relatório mensal</span>
        <span className="truncate text-[12px] font-bold">Cliente</span>
        <span className="text-[8px] opacity-80">Outubro/2026</span>
      </div>
      <div className="flex h-[72px] w-[128px] flex-col justify-between rounded-md border border-borda bg-white p-2">
        <span className="text-[8px] font-bold" style={{ color: p }}>Resumo do período</span>
        <div className="flex items-end gap-1">
          {[40, 60, 35, 75, 55].map((h, i) => <span key={i} className="w-3 rounded-sm" style={{ height: h * 0.4, background: i % 2 ? d : p }} />)}
        </div>
      </div>
    </div>
  );
}

function CartaoEmpresa({ e, layouts, fontes, aoSalvar }: { e: Empresa; layouts: Layout[]; fontes: string[]; aoSalvar: (lista: Empresa[]) => void }) {
  const [f, setF] = useState(() => ({ ...e, colunas: colunasValidas(e.colunas), slides: slidesValidos(e.slides) }));
  const alternarSlide = (c: SlideRelatorio) => setF((x) => ({ ...x, slides: slidesValidos({ ...x.slides, [c]: !slideLigado(x.slides, c) }) }));
  const alternarColuna = (c: ColunaRelatorio) => setF((x) => {
    const tem = x.colunas.includes(c);
    if (tem && x.colunas.length === 1) return x; // pelo menos uma
    return { ...x, colunas: colunasValidas(tem ? x.colunas.filter((y) => y !== c) : [...x.colunas, c]) };
  });
  const [estado, setEstado] = useState<string | null>(null);
  const [logoPrevia, setLogoPrevia] = useState<string | null>(e.logoUrl ?? null);
  const [enviando, setEnviando] = useState(false);

  /** Salva só o logo (na hora em que é escolhido, removido ou muda onde aparece). */
  async function salvarLogo(logo: LogoEmpresa | null) {
    const r = await fetch("/api/empresas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nomeAtual: e.nome, empresa: { logo } }) });
    const j = await r.json().catch(() => ({ erro: `erro ${r.status}` }));
    if (!r.ok || j.erro) throw new Error(j.erro ?? `erro ${r.status}`);
    return j.empresas as Empresa[];
  }

  async function escolherLogo(arq: File | undefined) {
    if (!arq) return;
    if (!/^image\/(png|jpeg)$/.test(arq.type)) { setEstado("Use o logo em PNG (de preferência com fundo transparente) ou JPG."); return; }
    setEnviando(true);
    setEstado(null);
    try {
      // tamanho real da imagem (para o logo não ficar esticado no slide)
      const url = URL.createObjectURL(arq);
      const img = new Image();
      await new Promise((ok, erro) => { img.onload = ok; img.onerror = erro; img.src = url; });
      const { caminho } = await enviarImagem(arq, `logo-${crypto.randomUUID().slice(0, 12)}`);
      await salvarLogo({ caminho, largura: img.naturalWidth, altura: img.naturalHeight, onde: e.logo?.onde ?? "todos" });
      setLogoPrevia(url);
      setEstado("Logo salvo ✓ Vai nos próximos relatórios desta empresa.");
    } catch (err) {
      setEstado(`Não salvou o logo: ${err instanceof Error ? err.message : err}`);
    } finally {
      setEnviando(false);
    }
  }
  const mudou = JSON.stringify([f.nome, f.layout, f.relatorioMensal, f.primaria, f.destaque, f.fonte, f.colunas, f.slides])
    !== JSON.stringify([e.nome, e.layout, e.relatorioMensal, e.primaria, e.destaque, e.fonte, colunasValidas(e.colunas), slidesValidos(e.slides)]);

  async function salvar() {
    if (f.nome.trim() !== e.nome && e.clientes > 0 && !confirm(`Renomear “${e.nome}” para “${f.nome.trim()}” em ${e.clientes} cliente(s)?`)) return;
    if (f.layout !== e.layout && e.modeloId && !confirm("Trocar o layout cria um modelo novo no Drive no próximo relatório (o atual continua lá, mas deixa de ser usado). Continuar?")) return;
    setEstado("Salvando…");
    try {
      const r = await fetch("/api/empresas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nomeAtual: e.nome, empresa: { ...f, logo: undefined, logoUrl: undefined } }) });
      const j = await r.json().catch(() => ({ erro: `erro ${r.status}` }));
      if (!r.ok || j.erro) throw new Error(j.erro ?? `erro ${r.status}`);
      aoSalvar(j.empresas);
      setEstado("Salvo ✓" + (e.modeloId && (f.primaria !== e.primaria || f.destaque !== e.destaque || f.fonte !== e.fonte) ? " O modelo no Drive é repintado no próximo relatório." : ""));
    } catch (err) {
      setEstado(`Não salvou: ${err instanceof Error ? err.message : err}`);
    }
  }

  const campo = "min-h-10 w-full rounded-lg border border-borda bg-fundo px-3 text-sm";
  return (
    <section className="space-y-4 rounded-2xl border border-borda bg-superficie p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <input value={f.nome} onChange={(x) => setF({ ...f, nome: x.target.value })} aria-label="Nome da empresa"
            className="w-full max-w-sm rounded-lg border border-transparent bg-transparent px-1 text-lg font-bold hover:border-borda focus:border-destaque focus:outline-none" />
          <p className="px-1 text-xs text-texto-3">{e.ativos} cliente(s) ativo(s){e.clientes > e.ativos ? ` · ${e.clientes - e.ativos} inativo(s)` : ""}</p>
        </div>
        <Previa e={f} logo={logoPrevia} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1 md:col-span-2"><span className="text-xs text-texto-3">Layout do relatório</span>
          <select value={f.layout} onChange={(x) => setF({ ...f, layout: x.target.value as LayoutRelatorio })} className={campo}>
            {layouts.map((l) => <option key={l.chave} value={l.chave}>{l.nome}</option>)}
          </select>
          <span className="block text-xs text-texto-3">{layouts.find((l) => l.chave === f.layout)?.descricao}</span>
        </label>
        <label className="space-y-1"><span className="text-xs text-texto-3">Cor principal</span>
          <span className="flex items-center gap-2">
            <input type="color" value={`#${f.primaria}`} onChange={(x) => setF({ ...f, primaria: x.target.value.slice(1).toUpperCase() })} className="h-10 w-14 cursor-pointer rounded border border-borda bg-fundo" />
            <code className="text-xs text-texto-3">#{f.primaria}</code>
          </span></label>
        <label className="space-y-1"><span className="text-xs text-texto-3">Cor de destaque</span>
          <span className="flex items-center gap-2">
            <input type="color" value={`#${f.destaque}`} onChange={(x) => setF({ ...f, destaque: x.target.value.slice(1).toUpperCase() })} className="h-10 w-14 cursor-pointer rounded border border-borda bg-fundo" />
            <code className="text-xs text-texto-3">#{f.destaque}</code>
          </span></label>
        <label className="space-y-1"><span className="text-xs text-texto-3">Fonte</span>
          <select value={f.fonte} onChange={(x) => setF({ ...f, fonte: x.target.value })} className={campo}>
            {fontes.map((n) => <option key={n} value={n}>{n}</option>)}
          </select></label>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={f.relatorioMensal} onChange={(x) => setF({ ...f, relatorioMensal: x.target.checked })} />
          Recebe relatório todo mês <span className="text-xs text-texto-3">(lembrete nas tarefas e no checklist)</span>
        </label>
        <div className="space-y-1.5 md:col-span-2">
          <span className="text-xs text-texto-3">
            Números nas tabelas de públicos, anúncios e campanhas do Google
            {" "}<span className="text-texto-3">(menos colunas = o nome aparece mais inteiro)</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {COLUNAS_RELATORIO.map((c) => {
              const on = f.colunas.includes(c.chave);
              return (
                <button key={c.chave} type="button" aria-pressed={on} onClick={() => alternarColuna(c.chave)}
                  className={`rounded-full border px-3 py-1 text-xs ${on ? "border-destaque bg-destaque-bg font-semibold text-texto" : "border-borda text-texto-2 hover:text-texto"}`}>
                  {on ? "✓ " : ""}{c.rotulo}
                </button>
              );
            })}
            {JSON.stringify(f.colunas) !== JSON.stringify(COLUNAS_PADRAO) && (
              <button type="button" onClick={() => setF({ ...f, colunas: [...COLUNAS_PADRAO] })} className="px-1 text-xs text-destaque underline">voltar ao padrão</button>
            )}
          </div>
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <span className="text-xs text-texto-3">
            Slides do relatório <span className="text-texto-3">(desligado = sai do relatório; slides sem dados já saem sozinhos)</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {SLIDES_RELATORIO.filter((s) => (s.layouts as readonly string[]).includes(f.layout)).map((s) => {
              const on = slideLigado(f.slides, s.chave);
              return (
                <button key={s.chave} type="button" aria-pressed={on} onClick={() => alternarSlide(s.chave)}
                  className={`rounded-full border px-3 py-1 text-xs ${on ? "border-destaque bg-destaque-bg font-semibold text-texto" : "border-borda text-texto-3 line-through hover:text-texto"}`}>
                  {on ? "✓ " : ""}{s.rotulo}
                </button>
              );
            })}
            {Object.keys(f.slides).length > 0 && (
              <button type="button" onClick={() => setF({ ...f, slides: {} })} className="px-1 text-xs text-destaque underline">voltar ao padrão</button>
            )}
          </div>
          <span className="block text-xs text-texto-3">Capa e “Obrigado” ficam sempre. Vendas, destaques da IA, Meta × Google, motivos de perda e qualificação vêm assim marcados na hora de gerar, e dá para mudar só naquele relatório.</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-borda bg-fundo p-3 text-sm">
        <span className="text-xs text-texto-3">Logo</span>
        {logoPrevia
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={logoPrevia} alt="Logo" className="h-10 max-w-[120px] rounded bg-[repeating-conic-gradient(#ddd_0_25%,#fff_0_50%)] bg-[length:12px_12px] object-contain p-1" />
          : <span className="text-xs text-texto-3">sem logo</span>}
        <label className="cursor-pointer rounded-lg border border-borda px-3 py-1.5 text-xs hover:border-destaque">
          {enviando ? "Enviando…" : logoPrevia ? "Trocar" : "Enviar logo"}
          <input type="file" accept="image/png,image/jpeg" className="hidden" disabled={enviando} onChange={(x) => escolherLogo(x.target.files?.[0])} />
        </label>
        {e.logo && (
          <>
            <select value={e.logo.onde} onChange={async (x) => {
              try { aoSalvar(await salvarLogo({ ...e.logo!, onde: x.target.value as LogoEmpresa["onde"] })); } catch (err) { setEstado(String(err)); }
            }} className="rounded-lg border border-borda bg-superficie px-2 py-1 text-xs">
              <option value="todos">Na capa e no canto de todos os slides</option>
              <option value="capa">Só na capa</option>
            </select>
            <button type="button" onClick={async () => {
              if (!confirm("Tirar o logo desta empresa?")) return;
              try { aoSalvar(await salvarLogo(null)); setLogoPrevia(null); } catch (err) { setEstado(String(err)); }
            }} className="text-xs text-texto-3 underline hover:text-critico">tirar</button>
          </>
        )}
        <span className="basis-full text-xs text-texto-3">PNG com fundo transparente fica melhor. Na capa ele vai sobre a cor principal: use uma versão clara do logo se a cor for escura.</span>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button type="button" onClick={salvar} disabled={!mudou} className="rounded-[10px] bg-destaque px-4 py-2 font-semibold text-white disabled:opacity-40">Salvar</button>
        {e.modeloId
          ? <a href={link(e.modeloId)} target="_blank" rel="noopener noreferrer" className="text-destaque underline">Editar o modelo no Google Slides ↗</a>
          : <span className="text-xs text-texto-3">O modelo vai para o seu Drive no primeiro relatório desta empresa, já nestas cores.</span>}
        {estado && <span className="text-xs text-texto-2">{estado}</span>}
      </div>
    </section>
  );
}

export function EditorEmpresas({ inicial, layouts, fontes }: { inicial: Empresa[]; layouts: Layout[]; fontes: string[] }) {
  const [empresas, setEmpresas] = useState(inicial);
  const [versao, setVersao] = useState(0);
  const atualizar = (lista: Empresa[]) => { setEmpresas(lista); setVersao((v) => v + 1); };
  return (
    <div className="space-y-4">
      {empresas.map((e) => <CartaoEmpresa key={`${e.nome}-${versao}`} e={e} layouts={layouts} fontes={fontes} aoSalvar={atualizar} />)}
      <p className="text-xs text-texto-3">
        Empresa nova: é só digitar o nome dela no cadastro do cliente (Configurações → Clientes) que ela aparece aqui.
        Logo, imagens e ajustes finos de design: abra o modelo no Google Slides e edite à vontade (só não apague os textos entre {"{{ }}"}).
      </p>
    </div>
  );
}

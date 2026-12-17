"use client";

import { EsbocoIA } from "./esboco-ia";
import { BibliotecaMidia, PlayerVideo } from "./midia-meta";
import { useActionState, useEffect, useMemo, useState } from "react";
import { montarCampanhaMeta, type ResultadoMontagem } from "@/app/acoes-montagem";
import type { Rascunho } from "@/lib/rascunhos";
import { configDoZero, FORMULARIO_PADRAO, normalizarConfig, normalizarFormulario, OBJETIVOS, temLocaisCopiados, type ObjetivoMeta, type ConfigFormulario, type ConfigMeta, type Modelo } from "@/lib/modelos";
import { CamposMeta, campo } from "./campos-meta";
import { CamposFormulario, formatarWhatsapp, type NumeroWhatsapp } from "./editor-formulario";

type Opcao = { id: string; nome: string; arquivado?: boolean };
type Ativos = { paginas: Opcao[]; instagram: Opcao[]; pixels: Opcao[]; erro?: string };
/** Criativo enviado: imagem fica no Storage (caminho); vídeo vai direto para o Meta da conta (videoId). */
export type Criativo = {
  caminho: string; nome: string; tipo: string; tamanho: number; videoId?: string; conta?: string; hash?: string; miniatura?: string | null;
  // copy própria deste anúncio (sem ela, vale a do modelo, lá embaixo)
  nomeAnuncio?: string; texto?: string; titulo?: string; descricao?: string;
  deOutraConta?: boolean; // cópia de outra conta: a mídia é levada para a conta escolhida ao publicar
};

const temCopy = (c: Criativo) => [c.nomeAnuncio, c.texto, c.titulo, c.descricao].some((x) => x?.trim());

/** Copy própria do anúncio: nome, texto principal, título e descrição deste criativo. */
function CopyDoAnuncio({ c, onChange }: { c: Criativo; onChange: (c: Criativo) => void }) {
  const caixa = "w-full rounded-lg border border-borda bg-fundo px-3 py-2 text-sm";
  return (
    <div className="grid gap-2 rounded-lg border border-borda bg-fundo/60 p-3 md:grid-cols-2">
      <label className="block space-y-1 text-xs text-texto-3 md:col-span-2">Nome do anúncio
        <input value={c.nomeAnuncio ?? ""} onChange={(e) => onChange({ ...c, nomeAnuncio: e.target.value })} placeholder="(o do modelo)" className={caixa} /></label>
      <label className="block space-y-1 text-xs text-texto-3 md:col-span-2">Texto principal
        <textarea value={c.texto ?? ""} onChange={(e) => onChange({ ...c, texto: e.target.value })} rows={4} placeholder="(o do modelo)" className={caixa} /></label>
      <label className="block space-y-1 text-xs text-texto-3">Título
        <input value={c.titulo ?? ""} onChange={(e) => onChange({ ...c, titulo: e.target.value })} placeholder="(o do modelo)" className={caixa} /></label>
      <label className="block space-y-1 text-xs text-texto-3">Descrição
        <input value={c.descricao ?? ""} onChange={(e) => onChange({ ...c, descricao: e.target.value })} placeholder="(a do modelo)" className={caixa} /></label>
    </div>
  );
}
export type Padroes = Partial<{ conta: string; pagina: string; instagram: string; formulario: string; pixel: string; locais: ConfigMeta["locais"] }>;

const botao = "rounded-lg border border-borda bg-superficie px-3 py-1.5 text-sm hover:border-destaque disabled:opacity-60";
const rotulo = "block space-y-1 text-sm";

const tamanho = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1).replace(".", ",")} MB` : `${Math.round(b / 1e3)} KB`);

/** Tela de montagem: escolhe o modelo, a conta, a página e os criativos, e cria tudo pausado no Meta. */
/** Criar dentro do que já existe: conjuntos numa campanha, ou anúncios num conjunto. */
export type DestinoMontagem = {
  conta: string; campanhaId: string; campanhaNome: string; orcamentoNaCampanha: boolean;
  objetivo: ObjetivoMeta | null; // null = formulário ou site (a pessoa escolhe)
  conjunto?: { id: string; nome: string };
};

export function Montagem({ clienteId, clienteNome, contas, modelos: todosModelos, padroes, modelosFormulario, pedidoInicial, destino: destinoPagina, rascunho }: {
  clienteId: string;
  clienteNome: string;
  contas: Opcao[];
  modelos: Modelo[];
  padroes: Padroes;
  /** modelos de formulário: na montagem dá para criar um formulário novo na página a partir deles */
  modelosFormulario: (Opcao & { config?: Partial<ConfigFormulario> })[];
  /** pedido vindo da caixa "Pergunte ao painel": já faz o esboço com IA */
  pedidoInicial?: string;
  destino?: DestinoMontagem | null;
  /** rascunho salvo (do "Duplicar" ou de uma montagem guardada para depois) */
  rascunho?: Rascunho | null;
}) {
  const destino = rascunho ? rascunho.destino : destinoPagina;
  // numa campanha que já existe, só os objetivos que ela aceita
  const objetivosPossiveis = (Object.keys(OBJETIVOS) as ObjetivoMeta[])
    .filter((o) => !destino || (destino.objetivo ? o === destino.objetivo : o !== "mensagens"));
  const modelos = todosModelos.filter((m) => objetivosPossiveis.includes(m.objetivo));
  // "zero:<objetivo>" = campanha do zero, sem modelo
  const [modeloId, setModeloId] = useState(rascunho ? `zero:${rascunho.objetivo}` : modelos[0]?.id ?? `zero:${objetivosPossiveis[0] ?? "formulario"}`);
  const modelo = modelos.find((m) => m.id === modeloId);
  const objetivo: ObjetivoMeta = modelo?.objetivo ?? (modeloId.startsWith("zero:") ? (modeloId.slice(5) as ObjetivoMeta) : "formulario");
  const [config, setConfig] = useState<ConfigMeta>(() => rascunho ? normalizarConfig(rascunho.config) : normalizarConfig({
    ...(modelos[0]?.config ?? configDoZero(objetivosPossiveis[0] ?? "formulario")), ...(padroes.locais?.length ? { locais: padroes.locais } : {}),
  }));
  const [salvarModeloComo, setSalvarModeloComo] = useState("");
  const [conta, setConta] = useState(rascunho?.conta ?? destino?.conta ?? (contas.some((c) => c.id === padroes.conta) ? padroes.conta! : contas[0]?.id ?? ""));
  const soAnuncios = !!destino?.conjunto;
  const [ativos, setAtivos] = useState<Ativos | null>(null);
  const [pagina, setPagina] = useState(rascunho?.pagina || padroes.pagina || "");
  const [instagram, setInstagram] = useState(rascunho ? rascunho.instagram : padroes.instagram ?? "");
  const [pixel, setPixel] = useState(rascunho?.pixel || padroes.pixel || "");
  const [formularios, setFormularios] = useState<{ itens: Opcao[]; erro?: string } | null>(null);
  // números de WhatsApp da página (mensagens: escolher o número; formulário: botão final de WhatsApp)
  const [numerosWpp, setNumerosWpp] = useState<NumeroWhatsapp[] | null>(null);
  const [whatsapp, setWhatsapp] = useState(rascunho?.whatsapp ?? "");
  // formulário criado na própria montagem (sem precisar de modelo)
  const [formNovo, setFormNovo] = useState<ConfigFormulario>(rascunho?.formularioNovo ?? FORMULARIO_PADRAO);
  const [salvarComoModelo, setSalvarComoModelo] = useState("");
  // formulário novo que começou como cópia de um modelo (o modelo em si não muda)
  const [baseModelo, setBaseModelo] = useState<string | null>(null);
  function editarModeloAqui(id: string) {
    const m = modelosFormulario.find((x) => x.id === id);
    if (!m) return;
    setFormNovo(normalizarFormulario(m.config));
    setBaseModelo(m.nome);
    setFormulario("novo");
  }
  // "modelo:<id>" = criar um formulário novo a partir do modelo; senão o id de um formulário da página
  const [formulario, setFormulario] = useState(
    rascunho?.formulario || padroes.formulario || (modelosFormulario[0] ? `modelo:${modelosFormulario[0].id}` : ""));
  const [criativos, setCriativos] = useState<Criativo[]>(rascunho?.criativos ?? []);
  const [copyAberta, setCopyAberta] = useState<number | null>(null);
  // rascunho: salvo sozinho enquanto você edita (só publica no Meta quando você mandar)
  const [rascunhoId, setRascunhoId] = useState<string | null>(rascunho?.id ?? null);
  const [tituloRascunho, setTituloRascunho] = useState(rascunho?.titulo ?? "");
  const [salvoEm, setSalvoEm] = useState<string | null>(rascunho?.atualizadoEm ?? null);
  // rascunho novo (do "Guardar como rascunho"): o 1º salvamento cria; depois, só atualiza o que ainda existe
  const [criarRascunho, setCriarRascunho] = useState(false);
  const [biblioteca, setBiblioteca] = useState(false);
  const [tocar, setTocar] = useState<{ videoId?: string; arquivo?: string; nome: string } | null>(null);
  const [manterSemAnuncios, setManterSemAnuncios] = useState(true);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [erroEnvio, setErroEnvio] = useState<string | null>(null);
  const lote = useMemo(() => crypto.randomUUID(), []);
  const [resultado, enviar, montando] = useActionState<ResultadoMontagem | null, FormData>(montarCampanhaMeta, null);

  // salva o rascunho sozinho, 1,5 s depois da última mudança
  useEffect(() => {
    if (!rascunhoId) return;
    const t = setTimeout(() => {
      const r: Rascunho = {
        id: rascunhoId, clienteId, titulo: tituloRascunho.trim() || config.nomeCampanha || "Rascunho",
        origem: rascunho?.origem ?? "Montagem guardada para depois", criadoEm: rascunho?.criadoEm ?? new Date().toISOString(),
        atualizadoEm: new Date().toISOString(), objetivo, conta, destino: destino ?? null, config, pagina, instagram, whatsapp, formulario, pixel,
        formularioNovo: formulario === "novo" ? formNovo : null,
        criativos, avisos: rascunho?.avisos ?? [],
      };
      fetch("/api/rascunhos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rascunho: r, criar: criarRascunho }) })
        .then((x) => x.json()).then((j) => {
          if (j.atualizadoEm) { setSalvoEm(j.atualizadoEm); setCriarRascunho(false); }
          // já foi publicado ou excluído: para de salvar
          if (j.naoExiste) setRascunhoId(null);
        }).catch(() => null);
    }, 1500);
    return () => clearTimeout(t);
  }, [rascunhoId, tituloRascunho, objetivo, conta, destino, config, pagina, instagram, whatsapp, formulario, pixel, criativos, clienteId, rascunho, formNovo, criarRascunho]);

  // publicou: o rascunho some da lista
  // publicou: o servidor já apagou o rascunho; aqui o salvamento automático para (senão ele recriaria o rascunho)
  const [publicado, setPublicado] = useState<ResultadoMontagem | null>(null);
  if (resultado?.ok && rascunhoId && publicado !== resultado) {
    setPublicado(resultado);
    setRascunhoId(null);
  }


  // ao trocar de modelo, recarrega os campos dele (mantendo as cidades já escolhidas para o cliente)
  function trocarModelo(id: string) {
    setModeloId(id);
    const m = modelos.find((x) => x.id === id);
    const base = m?.config ?? configDoZero(id.startsWith("zero:") ? (id.slice(5) as ObjetivoMeta) : "formulario");
    setConfig((atual) => normalizarConfig({ ...base, locais: atual.locais.length ? atual.locais : base.locais }));
  }

  // páginas, Instagram e pixels da conta
  useEffect(() => {
    if (!conta) return;
    let vivo = true;
    fetch(`/api/meta/ativos?conta=${encodeURIComponent(conta)}`).then((r) => r.json()).then((a: Ativos) => {
      if (!vivo) return;
      setAtivos(a);
      setPagina((p) => (a.paginas.some((x) => x.id === p) ? p : a.paginas[0]?.id ?? ""));
      setInstagram((p) => (a.instagram.some((x) => x.id === p) ? p : a.instagram[0]?.id ?? ""));
      setPixel((p) => (a.pixels.some((x) => x.id === p) ? p : a.pixels[0]?.id ?? ""));
    }).catch(() => vivo && setAtivos({ paginas: [], instagram: [], pixels: [], erro: "Falha ao buscar os ativos da conta." }));
    return () => { vivo = false; };
  }, [conta]);

  // números de WhatsApp da página escolhida
  useEffect(() => {
    if (objetivo === "site" || !conta || !pagina) return;
    let vivo = true;
    fetch(`/api/meta/whatsapp?conta=${encodeURIComponent(conta)}&pagina=${pagina}`).then((r) => r.json())
      .then((j: { numeros?: NumeroWhatsapp[] }) => vivo && setNumerosWpp(j.numeros ?? []), () => vivo && setNumerosWpp([]));
    return () => { vivo = false; };
  }, [objetivo, conta, pagina]);

  // formulários da página (só no objetivo formulário)
  useEffect(() => {
    if (objetivo !== "formulario" || !pagina) return;
    let vivo = true;
    fetch(`/api/meta/formularios?conta=${encodeURIComponent(conta)}&pagina=${pagina}`).then((r) => r.json()).then((f) => {
      if (!vivo) return;
      setFormularios(f);
      setFormulario((x) => (x === "novo" || x.startsWith("modelo:") || f.itens?.some((y: Opcao) => y.id === x) ? x
        : f.itens?.find((y: Opcao) => !y.arquivado)?.id ?? f.itens?.[0]?.id ?? x));
    }).catch(() => vivo && setFormularios({ itens: [], erro: "Falha ao buscar os formulários." }));
    return () => { vivo = false; };
  }, [objetivo, pagina, conta]);

  /** Vídeo em partes direto para o Meta (sem o limite de 50 MB do Storage), com o andamento na tela. */
  async function enviarVideoAoMeta(f: File) {
    if (!conta) throw new Error("Escolha a conta de anúncio antes de enviar o vídeo.");
    const chamar = async (qs: Record<string, string>, corpo?: Blob) => {
      const r = await fetch(`/api/meta/video?${new URLSearchParams({ conta, ...qs })}`, { method: "POST", body: corpo });
      const j = await r.json().catch(() => ({ erro: `erro ${r.status}` }));
      if (j.erro) throw new Error(j.erro);
      return j;
    };
    const s = await chamar({ etapa: "inicio", tamanho: String(f.size) });
    let { inicio, fim } = s as { inicio: number; fim: number };
    // a Vercel aceita até ~4,5 MB por chamada: o trecho que o Meta pede vai em pedaços de até 4 MB
    const PEDACO = 4 * 1024 * 1024;
    while (inicio < fim) {
      const total = Math.ceil((fim - inicio) / PEDACO);
      let r: { inicio: number; fim: number } | null = null;
      for (let n = 0; n < total; n++) {
        const de = inicio + n * PEDACO;
        setEnviando(`Enviando ${f.name} para o Meta… ${Math.round((de / f.size) * 100)}%`);
        r = await chamar({ etapa: "parte", sessao: s.sessao, inicio: String(inicio), n: String(n), total: String(total) },
          f.slice(de, Math.min(de + PEDACO, fim)));
      }
      ({ inicio, fim } = r!);
    }
    await chamar({ etapa: "fim", sessao: s.sessao, nome: f.name });
    return { videoId: String(s.videoId), conta };
  }

  async function enviarDoComputador(arquivos: FileList | null) {
    if (!arquivos?.length) return;
    setErroEnvio(null);
    for (const f of Array.from(arquivos)) {
      setEnviando(`Enviando ${f.name}…`);
      try {
        if (f.type.startsWith("video/")) {
          const video = await enviarVideoAoMeta(f);
          setCriativos((c) => [...c, { caminho: "", nome: f.name, tipo: f.type, tamanho: f.size, ...video }]);
          continue;
        }
        const r = await fetch("/api/upload", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nome: f.name, tipo: f.type, lote }),
        }).then((x) => x.json());
        if (r.erro) throw new Error(r.erro);
        const put = await fetch(r.url, { method: "PUT", headers: { "Content-Type": f.type, "x-upsert": "true" }, body: f });
        if (!put.ok) {
          const motivo = await put.json().then((j) => j.message || j.error, () => "");
          throw new Error(`falha no envio (${put.status}${motivo ? `: ${motivo}` : ""})`);
        }
        setCriativos((c) => [...c, { caminho: r.caminho, nome: f.name, tipo: f.type, tamanho: f.size }]);
      } catch (e) {
        setErroEnvio(`${f.name}: ${e instanceof Error ? e.message : e}`);
      }
    }
    setEnviando(null);
  }

  if (!contas.length) {
    return <p className="text-sm">Este cliente não tem conta do Meta vinculada (Configurações → Contas do Meta).</p>;
  }

  // vídeo enviado ao Meta fica na conta para onde foi; se trocou de conta, ele não serve
  const criativosDaConta = criativos.filter((c) => (!c.videoId && !c.hash) || c.conta === conta || c.deOutraConta);
  // sem criativo: cria só a campanha e os conjuntos (o anúncio é subido depois no Gerenciador)
  const semCriativo = !criativosDaConta.length && !soAnuncios;
  const payload = {
    clienteId, conta, modeloId, objetivo, pagina, instagram, formulario, pixel, criativos: criativosDaConta, whatsapp,
    // numa campanha com orçamento (CBO), os conjuntos novos ficam sem orçamento próprio
    config: destino ? { ...config, orcamentoEm: destino.orcamentoNaCampanha ? "campanha" : "conjunto" } : config,
    destino: destino ? { campanha: destino.campanhaId, conjunto: destino.conjunto?.id } : null,
    ...(formulario === "novo" && { formularioNovo: formNovo, salvarComoModelo: salvarComoModelo.trim() }),
    salvarModeloComo: salvarModeloComo.trim(),
    manterSemAnuncios: semCriativo || manterSemAnuncios,
    // publicou: o servidor apaga o rascunho na hora
    rascunhoId,
  };
  const faltando =
    !pagina ? "Escolha a página do Facebook." :
    objetivo === "formulario" && !formulario ? "Escolha o formulário." :
    objetivo === "site" && !config.url ? "Informe o link do site." :
    !soAnuncios && !config.locais.length && !temLocaisCopiados(config.conjuntos) ? "Escolha pelo menos uma localização." :
    soAnuncios && !criativosDaConta.length ? "Escolha pelo menos um criativo." :
    !semCriativo && !config.textos.some((t) => t.trim()) ? "Escreva o texto principal." : null;

  return (
    <div className="space-y-6">
      {rascunhoId && (
        <div className="space-y-2 rounded-2xl border border-atencao/50 bg-atencao-bg/30 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-atencao-bg px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-atencao">Rascunho</span>
            <input value={tituloRascunho} onChange={(e) => setTituloRascunho(e.target.value)} placeholder="Nome do rascunho" aria-label="Nome do rascunho"
              className="min-h-9 min-w-0 flex-1 rounded-lg border border-borda bg-fundo px-2.5 text-sm font-semibold" />
            <span className="text-xs text-texto-3">{salvoEm ? `salvo às ${new Date(salvoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "salvando…"}</span>
          </div>
          <p className="text-xs text-texto-2">
            {rascunho?.origem ? `${rascunho.origem}. ` : ""}Nada vai para o Meta até você clicar em publicar: edite nomes, públicos, textos e mídia à vontade.
            Ele fica salvo na tela do cliente (Rascunhos) para continuar depois.
          </p>
          {(rascunho?.avisos ?? []).map((a, i) => <p key={i} className="text-xs text-atencao">▲ {a}</p>)}
        </div>
      )}
      {destino && (
        <div className="rounded-2xl border border-destaque/50 bg-destaque-bg/40 p-4 text-sm">
          <b>{soAnuncios ? "Anúncios novos" : "Conjuntos novos"}</b> {soAnuncios ? <>no conjunto <b>“{destino.conjunto!.nome}”</b>, da campanha “{destino.campanhaNome}”.</> : <>na campanha <b>“{destino.campanhaNome}”</b>.</>}
          <span className="block text-xs text-texto-3">
            {soAnuncios
              ? "Use só a parte de anúncio e os criativos (o público é o do conjunto). Tudo nasce pausado."
              : `Cada público vira um conjunto novo nessa campanha${destino.orcamentoNaCampanha ? " (a campanha tem orçamento próprio: os conjuntos ficam sem orçamento)" : ""}. Tudo nasce pausado.`}
          </span>
        </div>
      )}
      <EsbocoIA
        clienteId={clienteId} conta={conta} pedidoInicial={pedidoInicial}
        onPronto={(e) => {
          setModeloId(`zero:${e.objetivo}`);
          setConfig((atual) => normalizarConfig({ ...e.config, locais: atual.locais.length ? atual.locais : e.config.locais }));
        }}
      />
      <section className="grid gap-3 rounded-2xl border border-borda bg-superficie p-4 md:grid-cols-2">
        <label className={rotulo}>Modelo
          <select value={modeloId} onChange={(e) => trocarModelo(e.target.value)} className={campo}>
            <optgroup label="Começar do zero">
              {objetivosPossiveis.map((o) => <option key={o} value={`zero:${o}`}>✚ Do zero · {OBJETIVOS[o].rotulo}</option>)}
            </optgroup>
            {modelos.length > 0 && (
              <optgroup label="Modelos">
                {modelos.map((m) => <option key={m.id} value={m.id}>{m.nome} · {OBJETIVOS[m.objetivo]?.rotulo}</option>)}
              </optgroup>
            )}
          </select>
          {modelo && <span className="block text-xs text-texto-3">Dá para mudar tudo do modelo lá embaixo, só para esta campanha.</span>}
        </label>
        <label className={rotulo}>Conta de anúncio
          <select value={conta} onChange={(e) => setConta(e.target.value)} disabled={!!destino} className={campo}>
            {contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </label>
        {ativos?.erro && <p className="text-sm text-critico md:col-span-2">{ativos.erro}</p>}
        <label className={rotulo}>Página do Facebook
          {ativos && !ativos.paginas.length ? (
            // nenhuma página encontrada: dá para colar o ID (Configurações da página → Transparência da página)
            <input value={pagina} onChange={(e) => setPagina(e.target.value.trim())} placeholder="Cole o ID da página" className={campo} />
          ) : (
            <select value={pagina} onChange={(e) => setPagina(e.target.value)} className={campo}>
              {!ativos && <option>Carregando…</option>}
              {ativos?.paginas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          )}
        </label>
        <label className={rotulo}>Instagram
          <select value={instagram} onChange={(e) => setInstagram(e.target.value)} className={campo}>
            <option value="">Usar a página do Facebook</option>
            {ativos?.instagram.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
        </label>
        {objetivo === "formulario" && (
          <label className={rotulo}>Formulário instantâneo
            {formularios?.itens.length || modelosFormulario.length || !formularios?.erro ? (
              <select value={formulario} onChange={(e) => setFormulario(e.target.value)} className={campo}>
                <option value="novo">{baseModelo ? `✎ Cópia editada de “${baseModelo}”` : "✚ Criar formulário novo aqui (sem modelo)"}</option>
                {modelosFormulario.length > 0 && (
                  <optgroup label="Criar formulário novo a partir do modelo">
                    {modelosFormulario.map((m) => <option key={m.id} value={`modelo:${m.id}`}>✚ {m.nome}</option>)}
                  </optgroup>
                )}
                {formularios?.itens.some((f) => !f.arquivado) && (
                  <optgroup label="Formulários ativos da página">
                    {formularios.itens.filter((f) => !f.arquivado).map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                  </optgroup>
                )}
                {formularios?.itens.some((f) => f.arquivado) && (
                  <optgroup label="Arquivados (o painel reativa ao usar)">
                    {formularios.itens.filter((f) => f.arquivado).map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                  </optgroup>
                )}
              </select>
            ) : (
              <input value={formulario} onChange={(e) => setFormulario(e.target.value)} placeholder="ID do formulário" className={campo} />
            )}
            {(formulario.startsWith("modelo:") || formulario === "novo") && <span className="block text-xs text-texto-3">O formulário é criado na página na hora de montar.</span>}
            {formulario.startsWith("modelo:") && modelosFormulario.find((m) => `modelo:${m.id}` === formulario)?.config && (
              <button type="button" onClick={() => editarModeloAqui(formulario.slice(7))}
                className="mt-1 block rounded-lg border border-borda px-3 py-1 text-xs text-texto hover:border-destaque">
                ✎ Editar só para esta campanha
              </button>
            )}
            {formularios?.itens.find((f) => f.id === formulario)?.arquivado && <span className="block text-xs text-texto-3">Está arquivado: o painel reativa antes de criar o anúncio.</span>}
            {formularios?.erro && !formulario.startsWith("modelo:") && (
              <span className="block text-xs text-texto-3">{formularios.erro} Use um modelo de formulário (menu Modelos) ou cole o ID.</span>
            )}
          </label>
        )}
        {objetivo === "site" && (
          <label className={rotulo}>Pixel
            <select value={pixel} onChange={(e) => setPixel(e.target.value)} className={campo}>
              {ativos?.pixels.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          </label>
        )}
        {objetivo === "mensagens" && (
          <label className={rotulo}>Número do WhatsApp
            <select value={numerosWpp?.some((n) => n.numero === whatsapp) || !whatsapp ? whatsapp : "outro"}
              onChange={(e) => setWhatsapp(e.target.value === "outro" ? "55" : e.target.value)} className={campo}>
              <option value="">
                {numerosWpp === null ? "Buscando os números da página…"
                  : numerosWpp.find((n) => n.daPagina) ? `${formatarWhatsapp(numerosWpp.find((n) => n.daPagina)!.numero)} · conectado à página (padrão)`
                  : "O conectado à página (padrão)"}
              </option>
              {numerosWpp?.filter((n) => !n.daPagina).map((n) => <option key={n.numero} value={n.numero}>{formatarWhatsapp(n.numero)} · {n.nome}</option>)}
              <option value="outro">Outro número…</option>
            </select>
            {whatsapp && !numerosWpp?.some((n) => n.numero === whatsapp) && (
              <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value.replace(/\D/g, ""))} placeholder="5565999999999" className={`${campo} mt-1`} />
            )}
            <span className="block text-xs text-texto-3">
              {numerosWpp && !numerosWpp.length
                ? "Nenhum número conectado a esta página. Conecte em Configurações da página → WhatsApp (ou na BM) e recarregue."
                : "Os números conectados à página e à BM do cliente. O número precisa estar conectado à página para o Meta aceitar."}
            </span>
          </label>
        )}
      </section>

      {objetivo === "formulario" && formulario === "novo" && (
        <section className="space-y-4 rounded-2xl border border-borda bg-superficie p-4">
          <h2 className="font-medium">Formulário novo</h2>
          {baseModelo && (
            <p className="text-xs text-texto-3">
              Cópia do modelo <b className="text-texto-2">{baseModelo}</b>: mude o que quiser (nome, perguntas, textos). Vale só para esta campanha; o modelo continua igual.
            </p>
          )}
          <CamposFormulario valor={formNovo} onChange={setFormNovo} numeros={numerosWpp} />
          <label className="flex flex-col gap-1 text-sm md:max-w-md">
            Salvar também como modelo <span className="text-xs text-texto-3">(opcional: dê um nome para reaproveitar em outros clientes)</span>
            <input value={salvarComoModelo} onChange={(e) => setSalvarComoModelo(e.target.value)} placeholder="Ex.: Planejados – orçamento" className={campo} />
          </label>
        </section>
      )}

      <section className="space-y-3 rounded-2xl border border-borda bg-superficie p-4">
        <h2 className="font-medium">Criativos</h2>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className={`${botao} cursor-pointer`}>
            Escolher do computador
            <input type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" className="hidden"
              onChange={(e) => { enviarDoComputador(e.target.files); e.target.value = ""; }} disabled={!!enviando} />
          </label>
          <button type="button" onClick={() => setBiblioteca(true)} disabled={!conta} className={botao}>Escolher da biblioteca da conta</button>
          <span className="text-xs text-texto-3">Imagens (JPG, PNG, WEBP) e vídeos (MP4, MOV). Dá para escolher vários de uma vez.</span>
        </div>
        {enviando && <p className="text-sm text-texto-2">⏳ {enviando}</p>}
        {erroEnvio && <p className="text-sm text-critico">{erroEnvio}</p>}
        {criativos.length > 0 && (
          <ul className="divide-y divide-borda text-sm">
            {criativos.map((c, i) => (
              <li key={c.caminho || c.videoId || c.hash} className="space-y-2 py-2">
              <div className="flex items-center gap-3">
                <span className="w-6 text-texto-3">{i + 1}</span>
                {c.miniatura
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={c.miniatura} alt="" className="h-10 w-10 rounded object-cover" />
                  : <span>{c.tipo.startsWith("video") ? "▶" : "🖼"}</span>}
                {c.videoId && (
                  <button type="button" onClick={() => setTocar({ videoId: c.videoId, nome: c.nome })} className="rounded px-1.5 text-xs text-destaque hover:bg-destaque-bg">▶ assistir</button>
                )}
                <span className="min-w-0 flex-1 truncate">
                  {c.nome}
                  {(c.videoId || c.hash) && c.conta !== conta && (c.deOutraConta
                    ? <span className="ml-2 text-xs text-texto-3">vem de outra conta: o painel copia para esta ao publicar</span>
                    : <span className="ml-2 text-xs text-critico">é de outra conta: remova e escolha de novo</span>)}
                </span>
                <span className="text-xs text-texto-3">{c.tamanho ? tamanho(c.tamanho) : ""}</span>
                <button type="button" onClick={() => setCopyAberta((a) => (a === i ? null : i))}
                  className={`rounded px-2 py-0.5 text-xs ${temCopy(c) ? "bg-destaque-bg font-semibold text-destaque" : "text-texto-3 hover:text-texto"}`}>
                  {copyAberta === i ? "fechar copy" : temCopy(c) ? "copy própria ✎" : "+ copy própria"}
                </button>
                <button type="button" onClick={() => setCriativos((x) => x.filter((y) => y !== c))} className="text-texto-3 hover:text-critico">remover</button>
              </div>
              {copyAberta === i && <CopyDoAnuncio c={c} onChange={(novo) => setCriativos((x) => x.map((y, j) => (j === i ? novo : y)))} />}
              {copyAberta !== i && temCopy(c) && (
                <p className="line-clamp-2 pl-9 text-xs text-texto-3">{c.nomeAnuncio ? <b>{c.nomeAnuncio}: </b> : null}{c.texto}</p>
              )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-texto-3">
          Cada criativo vira um anúncio em cada conjunto. Com <b>copy própria</b>, o anúncio usa o nome, o texto e o título dele; sem, usa os textos do modelo (lá embaixo).
          {criativos.some(temCopy) && " Na cópia de um conjunto, cada anúncio já vem com a copy que tinha."}
        </p>
        {biblioteca && (
          <BibliotecaMidia conta={conta} multiplo onFechar={() => setBiblioteca(false)} onEscolher={(itens) => setCriativos((x) => [
            ...x,
            ...itens.filter((m) => !x.some((y) => y.videoId === m.id || y.hash === m.id)).map((m): Criativo => ({
              caminho: "", nome: m.nome, tipo: m.tipo === "video" ? "video/mp4" : "image/jpeg", tamanho: 0, conta, miniatura: m.miniatura,
              ...(m.tipo === "video" ? { videoId: m.id } : { hash: m.id }),
            })),
          ])} />
        )}
        {tocar && <PlayerVideo conta={conta} videoId={tocar.videoId} arquivo={tocar.arquivo} titulo={tocar.nome} onFechar={() => setTocar(null)} />}
      </section>

      <section className="space-y-3 rounded-2xl border border-borda bg-superficie p-4">
        {modelo && (() => {
          // compara sem a localização (ela vem do cliente, não do modelo)
          const semLocais = (c: ConfigMeta) => JSON.stringify({ ...normalizarConfig(c), locais: [] });
          const mudou = semLocais(config) !== semLocais(modelo.config);
          return (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-fundo px-3 py-2 text-xs text-texto-2">
              <span>
                ✎ Cópia do modelo <b className="text-texto">{modelo.nome}</b>: mude o que quiser (nomes, públicos, orçamento, textos).
                Vale só para esta campanha; o modelo continua igual.
              </span>
              {mudou && (
                <>
                  <span className="rounded-full bg-atencao-bg px-2 py-0.5 text-atencao">editado</span>
                  <button type="button" className="text-destaque underline"
                    onClick={() => setConfig((atual) => normalizarConfig({ ...modelo.config, locais: atual.locais.length ? atual.locais : modelo.config.locais }))}>
                    voltar ao modelo
                  </button>
                </>
              )}
            </div>
          );
        })()}
        <CamposMeta objetivo={objetivo} valor={config} onChange={setConfig} conta={conta} naMontagem
          parte={soAnuncios ? "anuncio" : destino ? "conjuntos" : "tudo"} orcamentoNaCampanha={destino?.orcamentoNaCampanha} />
      </section>

      <form action={enviar} className="space-y-3">
        <input type="hidden" name="payload" value={JSON.stringify(payload)} />
        {faltando && <p className="text-sm text-atencao">▲ {faltando}</p>}
        {semCriativo && !faltando && (
          <p className="text-sm text-texto-2">
            Sem criativo: o painel cria só {objetivo === "formulario" ? "o formulário, " : ""}a campanha e os conjuntos (pausados).
            O anúncio você sobe depois no Gerenciador.
          </p>
        )}
        {!destino && <label className="flex flex-col gap-1 text-sm md:max-w-md">
          Salvar esta campanha como modelo <span className="text-xs text-texto-3">(opcional: cria um modelo <b>novo</b> com estas mudanças; o modelo original não muda)</span>
          <input value={salvarModeloComo} onChange={(e) => setSalvarModeloComo(e.target.value)} placeholder="Ex.: Planejados – formulário 3 públicos" className={campo} />
        </label>}
        {!semCriativo && <label className="flex items-center gap-2 text-sm text-texto-2">
          <input type="checkbox" checked={manterSemAnuncios} onChange={(e) => setManterSemAnuncios(e.target.checked)} />
          Se o Meta barrar os anúncios, manter a campanha, os conjuntos e o formulário criados (pausados) para eu subir o anúncio no Gerenciador
        </label>}
        {!rascunhoId && (
          <button type="button" onClick={() => { setRascunhoId(crypto.randomUUID()); setCriarRascunho(true); setTituloRascunho(config.nomeCampanha); }}
            className="mr-2 rounded-lg border border-borda px-4 py-2 text-sm hover:border-destaque">
            Guardar como rascunho
          </button>
        )}
        <button
          disabled={!!faltando || montando || !!enviando}
          onClick={(e) => {
            const oque = soAnuncios ? `os anúncios no conjunto “${destino!.conjunto!.nome}”`
              : destino ? `os conjuntos na campanha “${destino.campanhaNome}”${semCriativo ? " (sem anúncios)" : ""}`
              : semCriativo ? "a campanha e os conjuntos (sem anúncios)" : "a campanha";
            if (!confirm(`Criar ${oque} de ${clienteNome} no Meta? Tudo vai ser criado PAUSADO.`)) e.preventDefault();
          }}
          className="rounded-lg bg-destaque px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {montando ? "Publicando no Meta… (vídeos podem levar alguns minutos)"
            : rascunhoId ? (soAnuncios ? "Publicar os anúncios no Meta (pausados)" : destino ? "Publicar os conjuntos no Meta (pausados)" : "Publicar a campanha no Meta (pausada)")
            : soAnuncios ? "Criar anúncios pausados neste conjunto"
            : destino ? (semCriativo ? "Criar conjuntos pausados (sem anúncios)" : "Criar conjuntos pausados nesta campanha")
            : semCriativo ? "Criar campanha e conjuntos pausados (sem anúncios)" : "Montar campanha pausada no Meta"}
        </button>
      </form>

      {resultado && (
        <div className={`space-y-1 rounded-xl border p-4 text-sm ${resultado.ok ? "border-bom bg-bom-bg" : "border-critico bg-critico-bg"}`}>
          <p className="font-medium">{resultado.mensagem}</p>
          {resultado.detalhes.map((d, i) => <p key={i}>{d}</p>)}
          {resultado.link && <a href={resultado.link} target="_blank" rel="noreferrer" className="text-destaque underline">Abrir no Gerenciador ↗</a>}
        </div>
      )}
    </div>
  );
}

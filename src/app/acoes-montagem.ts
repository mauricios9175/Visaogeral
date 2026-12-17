"use server";

import { revalidatePath } from "next/cache";
import { db, type ContaAnuncio } from "@/lib/db";
import { normalizarConfig, normalizarFormulario, OBJETIVO_FORMULARIO, type ConfigFormulario, type ConfigMeta, type ObjetivoMeta } from "@/lib/modelos";
import { lerDestinoMeta, montarNoMeta, type DestinoMeta } from "@/lib/meta-montar";
import { linkGerenciador } from "@/lib/meta";
import { tokenDaConta } from "@/lib/sync";
import { apagar } from "@/lib/armazenamento";
import { copiarMidia } from "@/lib/meta-copiar";
import { excluirRascunho } from "@/lib/rascunhos";

export type ResultadoMontagem = { ok: boolean; mensagem: string; detalhes: string[]; link: string | null };

type Payload = {
  clienteId: string; conta: string; modeloId: string; objetivo: ObjetivoMeta; config: ConfigMeta;
  pagina: string; instagram: string; formulario: string; pixel: string;
  whatsapp?: string; // objetivo mensagens: número escolhido (vazio = o conectado à página)
  criativos: {
    caminho: string; nome: string; tipo: string; videoId?: string; hash?: string; conta?: string; deOutraConta?: boolean;
    nomeAnuncio?: string; texto?: string; titulo?: string; descricao?: string;
  }[];
  manterSemAnuncios?: boolean;
  formularioNovo?: Partial<ConfigFormulario>; // formulário criado na própria montagem (formulario = "novo")
  salvarComoModelo?: string;                  // nome para salvar esse formulário também como modelo
  salvarModeloComo?: string;                  // nome para salvar a campanha (config da montagem) como modelo
  destino?: { campanha?: string; conjunto?: string } | null; // criar dentro de uma campanha ou de um conjunto que já existem
  rascunhoId?: string | null; // veio de um rascunho: publicado com sucesso, o rascunho é apagado
};

/** Cria campanha, conjunto e anúncios (tudo pausado) a partir do modelo. Se algo falhar no meio, desfaz o que criou. */
export async function montarCampanhaMeta(_: ResultadoMontagem | null, form: FormData): Promise<ResultadoMontagem> {
  let p: Payload;
  try {
    p = JSON.parse(String(form.get("payload")));
  } catch {
    return { ok: false, mensagem: "Dados da montagem inválidos.", detalhes: [], link: null };
  }
  const banco = db();
  const [{ data: cliente }, { data: conta }] = await Promise.all([
    banco.from("clientes").select("id, nome").eq("id", p.clienteId).maybeSingle(),
    banco.from("contas_anuncio").select("*").eq("id", p.conta).eq("cliente_id", p.clienteId).maybeSingle(),
  ]);
  if (!cliente || !conta) return { ok: false, mensagem: "Cliente ou conta não encontrados.", detalhes: [], link: null };
  const token = await tokenDaConta(conta as ContaAnuncio);
  if (!token) return { ok: false, mensagem: "Sem token para esta conta (reconecte o Facebook em Configurações).", detalhes: [], link: null };

  const config = normalizarConfig(p.config);
  // criar dentro do que já existe: confere no Meta que é desta conta e com o mesmo objetivo
  let destino: DestinoMeta | null = null;
  if (p.destino?.campanha || p.destino?.conjunto) {
    try {
      destino = await lerDestinoMeta(token, p.destino);
    } catch (e) {
      return { ok: false, mensagem: `Não consegui ler ${p.destino.conjunto ? "o conjunto" : "a campanha"} no Meta: ${e instanceof Error ? e.message : e}`, detalhes: [], link: null };
    }
    if (destino.contaId !== conta.id) return { ok: false, mensagem: "A campanha escolhida é de outra conta de anúncio.", detalhes: [], link: null };
    if (destino.objetivo && destino.objetivo !== p.objetivo) {
      return { ok: false, mensagem: `Essa ${destino.conjunto ? "campanha/conjunto" : "campanha"} é de ${destino.objetivo === "mensagens" ? "mensagens" : destino.objetivo === "site" ? "site" : "formulário"}: escolha o mesmo objetivo.`, detalhes: [], link: null };
    }
    if (!destino.objetivo && p.objetivo === "mensagens") return { ok: false, mensagem: "Essa campanha não é de mensagens (WhatsApp).", detalhes: [], link: null };
  }
  // "modelo:<id>" = criar um formulário novo na página a partir do modelo de formulário
  let modeloFormulario: ConfigFormulario | null = null;
  if (p.objetivo === "formulario" && p.formulario === "novo") {
    modeloFormulario = normalizarFormulario(p.formularioNovo);
    if (p.salvarComoModelo) {
      await banco.from("modelos").insert({ nome: p.salvarComoModelo, objetivo: OBJETIVO_FORMULARIO, plataforma: "meta", config: modeloFormulario })
        .then(() => null, () => null);
    }
  } else if (p.objetivo === "formulario" && p.formulario.startsWith("modelo:")) {
    const { data: mf } = await banco.from("modelos").select("config").eq("id", p.formulario.slice(7)).eq("objetivo", OBJETIVO_FORMULARIO).maybeSingle();
    if (!mf) return { ok: false, mensagem: "Modelo de formulário não encontrado.", detalhes: [], link: null };
    modeloFormulario = normalizarFormulario(mf.config);
  }
  // campanha salva como modelo antes de ir ao Meta: mesmo se a montagem falhar, o trabalho fica guardado
  if (p.salvarModeloComo) {
    // as cidades são do cliente: o modelo fica sem elas
    await banco.from("modelos").insert({ nome: p.salvarModeloComo, objetivo: p.objetivo, plataforma: "meta", config: { ...config, locais: [] } })
      .then(() => null, () => null);
  }
  const registro = { plataforma: "meta", cliente_id: cliente.id, conta_id: conta.id, nivel: destino?.conjunto ? "conjunto" : "campanha", acao: "montar" };
  // criativos copiados de outra conta: imagem/vídeo vão para esta conta antes (um que falhar sai, com aviso)
  const avisosCopia: string[] = [];
  if (p.criativos.some((c) => c.conta && c.conta !== conta.id)) {
    const levados = await Promise.all(p.criativos.map((c) => copiarMidia(c, conta.id, token).catch((e) => {
      avisosCopia.push(e instanceof Error ? e.message : String(e));
      return null;
    })));
    p.criativos = levados.filter((c): c is NonNullable<typeof c> => !!c);
  }
  try {
    const r = await montarNoMeta({
      contaId: conta.id, token, clienteNome: cliente.nome, objetivo: p.objetivo, config,
      paginaId: p.pagina, instagramId: p.instagram || null, whatsappNumero: p.objetivo === "mensagens" ? p.whatsapp || null : null,
      formularioId: modeloFormulario ? null : p.formulario || null, pixelId: p.pixel || null,
      criativos: p.criativos, modeloFormulario, manterSemAnuncios: !destino?.conjunto && p.manterSemAnuncios !== false,
      destino: destino && { campanhaId: destino.campanhaId, campanhaNome: destino.campanhaNome, orcamentoNaCampanha: destino.orcamentoNaCampanha, conjunto: destino.conjunto },
    });
    // lembra as escolhas deste cliente para a próxima montagem
    await banco.from("clientes").update({
      // formulário criado agora: na próxima montagem já vem escolhido (em vez de criar outro)
      padroes_meta: { conta: conta.id, pagina: p.pagina, instagram: p.instagram, formulario: r.formularioCriado ?? p.formulario, pixel: p.pixel, locais: config.locais },
    }).eq("id", cliente.id).then(() => null, () => null);
    await banco.from("acoes_log").insert({
      ...registro, objeto_id: r.campanhaId, objeto_nome: r.campanhaNome, ok: true,
      depois: `${r.conjuntos} conjunto(s), ${r.anuncios} anúncio(s), ${r.falhas.length ? `${r.falhas.length} criativo(s) com erro` : "pausado"}`,
    }).then(() => null, () => null);
    await apagar(p.criativos.map((c) => c.caminho).filter(Boolean));
    if (p.rascunhoId && (r.anuncios > 0 || !p.criativos.length)) await excluirRascunho(cliente.id, p.rascunhoId).catch(() => null);
    revalidatePath(`/clientes/${cliente.id}`);
    if (destino) {
      const onde = destino.conjunto ? `no conjunto “${destino.conjunto.nome}”` : `na campanha “${destino.campanhaNome}”`;
      return {
        ok: r.anuncios > 0 || (!destino.conjunto && !p.criativos.length),
        mensagem: destino.conjunto
          ? `${r.anuncios} anúncio(s) novo(s) criado(s) PAUSADO(S) ${onde}.`
          : `${r.conjuntos} conjunto(s) novo(s) criado(s) PAUSADO(S) ${onde}${r.anuncios ? `, com ${r.anuncios} anúncio(s)` : p.criativos.length ? ", mas o Meta não deixou criar os anúncios (motivo abaixo)" : ", sem anúncios"}.`,
        detalhes: [
          ...(r.formularioCriado ? [`Formulário novo criado na página (id ${r.formularioCriado}).`] : []),
          ...r.avisos.map((f) => `ℹ ${f}`),
          ...r.falhas.map((f) => `⚠ ${f}`),
          ...avisosCopia.map((f) => `⚠ ${f}`),
        ],
        link: linkGerenciador(conta.id, destino.conjunto ? "conjunto" : "campanha", destino.conjunto?.id ?? destino.campanhaId),
      };
    }
    return {
      ok: r.anuncios > 0 || !p.criativos.length,
      mensagem: r.anuncios
        ? `Campanha “${r.campanhaNome}” criada PAUSADA com ${r.conjuntos} conjunto(s) e ${r.anuncios} anúncio(s).`
        : !p.criativos.length
          ? `Campanha “${r.campanhaNome}” e ${r.conjuntos} conjunto(s) criados PAUSADOS, sem anúncios. Suba o anúncio pelo Gerenciador (link abaixo).`
        : `Campanha “${r.campanhaNome}” e ${r.conjuntos} conjunto(s) criados PAUSADOS, mas o Meta não deixou criar os anúncios. ` +
          "Suba o anúncio pelo Gerenciador (link abaixo); o motivo está logo aqui embaixo.",
      detalhes: [
        ...(r.formularioCriado ? [`Formulário novo criado na página (id ${r.formularioCriado}).`] : []),
        ...r.avisos.map((f) => `ℹ ${f}`),
        ...r.falhas.map((f) => `⚠ ${f}`),
        ...avisosCopia.map((f) => `⚠ ${f}`),
      ],
      link: linkGerenciador(conta.id, "campanha", r.campanhaId),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await banco.from("acoes_log").insert({ ...registro, objeto_id: "-", objeto_nome: config.nomeCampanha, ok: false, erro: msg })
      .then(() => null, () => null);
    return {
      ok: false, link: null, detalhes: [msg],
      mensagem: destino?.conjunto ? "Não foi possível criar os anúncios." : destino ? "Não foi possível criar os conjuntos. Nada novo ficou na campanha." : "Não foi possível montar a campanha. Nada ficou criado no Meta.",
    };
  }
}

import "server-only";
import { getMeta, montarUrl, postMeta, todasPaginas, BASE_META } from "./meta";
import { aplicarNome, mensagemParaMeta, numeroWhatsapp, ROTULO_CURTO, type ConfigFormulario, type ConfigMeta, type ConjuntoMeta, type Interesse, type Local, type ObjetivoMeta } from "./modelos";
import { baixar, linkTemporario } from "./armazenamento";
import { hojeISO } from "./datas";

// Montagem de campanhas no Meta a partir de um modelo. Tudo é criado PAUSADO.

// ---------- buscas de segmentação ----------

/**
 * Cidades, estados e países. Busca só no Brasil (com mais resultados, para cidades pequenas não sumirem
 * atrás de cidades de outros países com nome parecido) e também no mundo todo.
 */
export async function buscarLocais(q: string, token: string): Promise<Local[]> {
  type R = { key: string; name: string; type: string; region?: string; country_code?: string };
  const tipos = JSON.stringify(["city", "region", "country"]);
  const erros: string[] = [];
  const buscar = (params: Record<string, string>) =>
    getMeta<{ data: R[] }>(montarUrl("search", token, { type: "adgeolocation", q, location_types: tipos, locale: "pt_BR", ...params }))
      .then((r) => r.data, (e) => { erros.push(e instanceof Error ? e.message : String(e)); return [] as R[]; });
  const [brasil, mundo] = await Promise.all([buscar({ country_code: "BR", limit: "50" }), buscar({ limit: "25" })]);
  if (!brasil.length && !mundo.length && erros.length) throw new Error(`O Meta não respondeu à busca: ${erros[0]}`);
  const vistos = new Set<string>();
  return [...brasil, ...mundo]
    .filter((x) => ["city", "region", "country"].includes(x.type) && !vistos.has(x.key) && vistos.add(x.key))
    // Brasil primeiro
    .sort((a, b) => Number(b.country_code === "BR") - Number(a.country_code === "BR"))
    .map((x) => ({
      key: x.key,
      tipo: x.type as Local["tipo"],
      nome: x.type === "city" ? `${x.name}${x.region ? ` (${x.region})` : ""}` : x.type === "region" ? `${x.name} (estado)` : x.name,
    }));
}

type ResultadoSegmentacao = {
  id: string; name: string; type?: string; path?: string[];
  audience_size_lower_bound?: number; audience_size_upper_bound?: number;
};

const paraInteresse = (x: ResultadoSegmentacao, tipoPadrao: string): Interesse => ({
  id: String(x.id), nome: x.name, tipo: x.type ?? tipoPadrao,
  caminho: x.path?.slice(0, -1).join(" › ") || undefined,
  publico: x.audience_size_upper_bound ?? x.audience_size_lower_bound,
});

/** Sem acento e minúsculo, para comparar o termo buscado com os nomes. */
const simples = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Listas fixas do Meta que não têm busca por texto (comportamentos, eventos da vida, setores…): baixa e guarda 6 h. */
const CLASSES_CATEGORIA = ["behaviors", "life_events", "industries", "income", "family_statuses", "education_statuses", "relationship_statuses"];
let categorias: { quando: number; itens: Interesse[] } | null = null;
async function categoriasDoMeta(token: string) {
  if (categorias && Date.now() - categorias.quando < 6 * 3_600_000) return categorias.itens;
  const listas = await Promise.all(CLASSES_CATEGORIA.map((classe) =>
    getMeta<{ data: ResultadoSegmentacao[] }>(montarUrl("search", token, { type: "adTargetingCategory", class: classe, locale: "pt_BR", limit: "1000" }))
      .then((r) => r.data.map((x) => paraInteresse(x, classe)), () => [] as Interesse[]),
  ));
  const itens = listas.flat();
  if (itens.length) categorias = { quando: Date.now(), itens };
  return itens;
}

/**
 * Segmentação detalhada como no Gerenciador: interesses, comportamentos, dados demográficos (cargos, setores,
 * formação, eventos da vida…). Junta várias buscas do Meta, porque nenhuma sozinha traz tudo:
 * a da conta (a mesma do Gerenciador), em português e sem idioma (muitos interesses só têm nome em inglês),
 * interesses, cargos, empregadores e as listas fixas de comportamentos e dados demográficos.
 */
export async function buscarInteresses(q: string, token: string, contaId?: string | null): Promise<Interesse[]> {
  const erros: string[] = [];
  const buscar = (caminho: string, params: Record<string, string>, tipoPadrao: string) =>
    getMeta<{ data: ResultadoSegmentacao[] }>(montarUrl(caminho, token, params))
      .then((r) => r.data.map((x) => paraInteresse(x, tipoPadrao)), (e) => { erros.push(msgErro(e)); return [] as Interesse[]; });
  const termo = simples(q);
  const buscas: Promise<Interesse[]>[] = [
    ...(contaId ? [
      buscar(`${contaId}/targetingsearch`, { q, limit: "100", locale: "pt_BR" }, "interests"),
      buscar(`${contaId}/targetingsearch`, { q, limit: "100" }, "interests"),
    ] : []),
    buscar("search", { type: "adinterest", q, limit: "60", locale: "pt_BR" }, "interests"),
    buscar("search", { type: "adinterest", q, limit: "60" }, "interests"),
    buscar("search", { type: "adworkposition", q, limit: "25", locale: "pt_BR" }, "work_positions"),
    buscar("search", { type: "adworkemployer", q, limit: "15", locale: "pt_BR" }, "work_employers"),
    categoriasDoMeta(token).then((lista) => lista.filter((x) => simples(`${x.nome} ${x.caminho ?? ""}`).includes(termo))),
  ];
  const vistos = new Set<string>();
  const itens: Interesse[] = [];
  for (const lista of await Promise.all(buscas)) {
    for (const x of lista) {
      const chave = `${x.tipo}:${x.id}`;
      if (!vistos.has(chave)) { vistos.add(chave); itens.push(x); }
    }
  }
  if (!itens.length && erros.length) throw new Error(`O Meta não respondeu à busca: ${[...new Set(erros)][0]}`);
  // mais parecidos primeiro: começa com o termo, depois contém o termo, depois o resto; empate = maior público
  const nota = (x: Interesse) => { const n = simples(x.nome); return n.startsWith(termo) ? 0 : n.includes(termo) ? 1 : 2; };
  return itens.sort((a, b) => nota(a) - nota(b) || (b.publico ?? 0) - (a.publico ?? 0)).slice(0, 100);
}

/**
 * Sugestões parecidas com os itens já escolhidos (como o Gerenciador mostra ao clicar no campo).
 * Usa as sugestões da conta; sem conta, a sugestão de interesses pelo nome.
 */
export async function sugerirInteresses(escolhidos: Interesse[], token: string, contaId?: string | null): Promise<Interesse[]> {
  if (!escolhidos.length) return [];
  const ja = new Set(escolhidos.map((x) => x.id));
  let lista: Interesse[] = [];
  if (contaId) {
    const alvo = escolhidos.slice(0, 10).map((x) => ({ type: x.tipo ?? "interests", id: x.id }));
    lista = await getMeta<{ data: ResultadoSegmentacao[] }>(montarUrl(`${contaId}/targetingsuggestions`, token, {
      targeting_list: JSON.stringify(alvo), limit: "30", locale: "pt_BR",
    })).then((r) => r.data.map((x) => paraInteresse(x, "interests")), () => []);
  }
  if (!lista.length) {
    const nomes = escolhidos.filter((x) => !x.tipo || x.tipo === "interests").slice(0, 10).map((x) => x.nome);
    if (nomes.length) {
      lista = await getMeta<{ data: ResultadoSegmentacao[] }>(montarUrl("search", token, {
        type: "adinterestsuggestion", interest_list: JSON.stringify(nomes), limit: "30", locale: "pt_BR",
      })).then((r) => r.data.map((x) => paraInteresse(x, "interests")), () => []);
    }
  }
  return lista.filter((x) => !ja.has(x.id)).slice(0, 20);
}

// ---------- ativos da conta ----------

type Opcao = { id: string; nome: string };
const msgErro = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Páginas, Instagram e pixels de uma conta. Tenta vários caminhos, porque contas acessadas pela BM do cliente
 * nem sempre liberam todos:
 *  1. páginas promovidas pela conta (precisa de pages_show_list / pages_manage_ads);
 *  2. páginas e Instagram usados nos anúncios que a conta já tem (só precisa de ads_read);
 *  3. páginas da BM dona da conta;
 *  4. páginas do seu perfil.
 * Se nada vier, devolve os motivos para aparecerem na tela.
 */
export async function ativosDaConta(contaId: string, token: string) {
  const erros: string[] = [];
  const tentar = async <T,>(rotulo: string, f: () => Promise<T[]>) => {
    try {
      return await f();
    } catch (e) {
      erros.push(`${rotulo}: ${msgErro(e)}`);
      return [] as T[];
    }
  };
  type Pg = { id: string; name?: string; instagram_business_account?: { id: string; username?: string } };
  const listar = (caminho: string) => todasPaginas<Pg>(montarUrl(caminho, token, { fields: "id,name,instagram_business_account{id,username}", limit: "100" }));

  const [promovidas, contasIg, pixels, criativos, conta, doPerfil] = await Promise.all([
    tentar("páginas da conta", () => listar(`${contaId}/promote_pages`)),
    tentar("Instagram da conta", () => todasPaginas<{ id: string; username?: string }>(montarUrl(`${contaId}/instagram_accounts`, token, { fields: "id,username", limit: "100" }))),
    tentar("pixels", () => todasPaginas<{ id: string; name: string }>(montarUrl(`${contaId}/adspixels`, token, { fields: "id,name", limit: "100" }))),
    // anúncios que já existem na conta: de onde vêm a página e o Instagram usados
    tentar("anúncios da conta", async () => (await getMeta<{ data: {
      object_story_spec?: { page_id?: string; instagram_user_id?: string; instagram_actor_id?: string };
      effective_object_story_id?: string; instagram_user_id?: string; instagram_actor_id?: string;
    }[] }>(montarUrl(`${contaId}/adcreatives`, token, {
      fields: "object_story_spec{page_id,instagram_user_id,instagram_actor_id},effective_object_story_id,instagram_user_id,instagram_actor_id",
      limit: "100",
    }))).data),
    getMeta<{ name?: string; business?: { id: string } }>(montarUrl(contaId, token, { fields: "name,business" })).catch(() => null),
    tentar("páginas do perfil", () => listar("me/accounts")),
  ]);
  // páginas da BM dona da conta (servem também para descobrir nomes)
  const daBm = conta?.business?.id
    ? (await Promise.all(["owned_pages", "client_pages"].map((b) => tentar(`páginas da BM (${b})`, () => listar(`${conta.business!.id}/${b}`))))).flat()
    : [];

  // dicionários de nomes: tudo o que veio com nome, de qualquer fonte
  const nomePagina = new Map<string, string>();
  const nomeIg = new Map<string, string>();
  const igDaPagina = new Map<string, string>();
  for (const p of [...promovidas, ...daBm, ...doPerfil]) {
    if (p.name) nomePagina.set(p.id, p.name);
    const ig = p.instagram_business_account;
    if (ig) {
      igDaPagina.set(p.id, ig.id);
      if (ig.username) nomeIg.set(ig.id, `@${ig.username}`);
    }
  }
  for (const i of contasIg) if (i.username) nomeIg.set(i.id, `@${i.username}`);

  // páginas e Instagram que importam para esta conta: os promovidos e os usados nos anúncios
  const paginas = new Set(promovidas.map((p) => p.id));
  const instagram = new Set(contasIg.map((i) => i.id));
  const postDaPagina = new Map<string, string>();
  for (const c of criativos) {
    const pg = c.object_story_spec?.page_id ?? c.effective_object_story_id?.split("_")[0];
    if (pg) {
      paginas.add(pg);
      if (c.effective_object_story_id && !postDaPagina.has(pg)) postDaPagina.set(pg, c.effective_object_story_id);
    }
    const ig = c.object_story_spec?.instagram_user_id ?? c.instagram_user_id ?? c.object_story_spec?.instagram_actor_id ?? c.instagram_actor_id;
    if (ig) instagram.add(ig);
  }
  // sem nada na conta: as páginas da BM e, por último, as do perfil
  if (!paginas.size) for (const p of daBm.length ? daBm : doPerfil) paginas.add(p.id);
  for (const id of paginas) {
    const ig = igDaPagina.get(id);
    if (ig) instagram.add(ig);
  }

  // nomes que faltam: um por um (uma recusa não derruba os outros) e, para páginas, quem publicou o post do anúncio
  await Promise.all([...paginas].filter((id) => !nomePagina.has(id)).slice(0, 20).map(async (id) => {
    const r = await getMeta<Pg>(montarUrl(id, token, { fields: "name,instagram_business_account{id,username}" })).catch(() => null);
    const nome = r?.name ?? (postDaPagina.has(id)
      ? (await getMeta<{ from?: { name?: string } }>(montarUrl(postDaPagina.get(id)!, token, { fields: "from{name}" })).catch(() => null))?.from?.name
      : undefined);
    if (nome) nomePagina.set(id, nome);
    if (r?.instagram_business_account) {
      instagram.add(r.instagram_business_account.id);
      if (r.instagram_business_account.username) nomeIg.set(r.instagram_business_account.id, `@${r.instagram_business_account.username}`);
    }
  }));
  await Promise.all([...instagram].filter((id) => !nomeIg.has(id)).slice(0, 20).map(async (id) => {
    const r = await getMeta<{ username?: string; name?: string }>(montarUrl(id, token, { fields: "username,name" })).catch(() => null);
    if (r?.username) nomeIg.set(id, `@${r.username}`);
  }));

  // sem nome mesmo assim: um rótulo que diz de onde veio, em vez do número solto
  const deOnde = conta?.name ? ` de ${conta.name}` : "";
  const semNomePg = [...paginas].filter((id) => !nomePagina.has(id));
  const semNomeIg = [...instagram].filter((id) => !nomeIg.has(id));
  const rotulo = (base: string, lista: string[], id: string) =>
    `${base}${deOnde}${lista.length > 1 ? ` (${lista.indexOf(id) + 1})` : ""}`;
  const opcoes = (ids: Set<string>, nomes: Map<string, string>, base: string, sem: string[]): Opcao[] =>
    [...ids].map((id) => ({ id, nome: nomes.get(id) ?? rotulo(base, sem, id) })).sort((a, b) => a.nome.localeCompare(b.nome));
  return {
    paginas: opcoes(paginas, nomePagina, "Página usada nos anúncios", semNomePg),
    instagram: opcoes(instagram, nomeIg, "Instagram usado nos anúncios", semNomeIg),
    pixels: pixels.map((p) => ({ id: p.id, nome: p.name })),
    erro: paginas.size ? undefined : `Nenhuma página encontrada para esta conta. ${erros.join(" · ")}`,
  };
}

/**
 * Números de WhatsApp que dá para usar com a página: o conectado à página (o que o Gerenciador usa por padrão) e,
 * se o login tiver acesso, os números das contas do WhatsApp Business da BM dona da conta de anúncio.
 */
export async function numerosWhatsapp(contaId: string, paginaId: string, token: string) {
  const lista = new Map<string, { numero: string; nome: string; daPagina: boolean }>();
  const tokenPagina = await tokenDaPagina(paginaId, token).catch(() => token);
  type Pg = { whatsapp_number?: string; name?: string };
  const pg = await getMeta<Pg>(montarUrl(paginaId, tokenPagina, { fields: "whatsapp_number,name" }))
    .catch(() => getMeta<Pg>(montarUrl(paginaId, token, { fields: "whatsapp_number,name" })).catch(() => null));
  const daPagina = numeroWhatsapp(pg?.whatsapp_number);
  if (daPagina) lista.set(daPagina, { numero: daPagina, nome: `conectado à página${pg?.name ? ` ${pg.name}` : ""}`, daPagina: true });
  // números do WhatsApp Business da BM (pode faltar permissão: segue só com o da página)
  const bm = await getMeta<{ business?: { id: string } }>(montarUrl(contaId, token, { fields: "business" })).then((x) => x.business?.id, () => undefined);
  if (bm) {
    type Waba = { name?: string; phone_numbers?: { data?: { display_phone_number?: string; verified_name?: string }[] } };
    for (const borda of ["owned_whatsapp_business_accounts", "client_whatsapp_business_accounts"]) {
      const wabas = await todasPaginas<Waba>(montarUrl(`${bm}/${borda}`, token, { fields: "name,phone_numbers{display_phone_number,verified_name}", limit: "50" })).catch(() => [] as Waba[]);
      for (const w of wabas) for (const n of w.phone_numbers?.data ?? []) {
        const numero = numeroWhatsapp(n.display_phone_number);
        if (numero && !lista.has(numero)) lista.set(numero, { numero, nome: n.verified_name || w.name || "WhatsApp Business", daPagina: false });
      }
    }
  }
  return [...lista.values()].sort((a, b) => Number(b.daPagina) - Number(a.daPagina));
}

/** O Meta exige o token da própria página para listar e criar formulários. */
/**
 * Por que o login do Facebook não dá acesso à página: falta a permissão ou a página não foi escolhida no
 * "Login com Facebook para Empresas" (ele pergunta quais páginas liberar). Usa o debug_token do app.
 */
async function diagnosticoPagina(paginaId: string, token: string) {
  const app = `${process.env.META_APP_ID ?? ""}|${process.env.META_APP_SECRET ?? ""}`;
  const d = await getMeta<{ data?: { scopes?: string[]; granular_scopes?: { scope: string; target_ids?: string[] }[] } }>(
    montarUrl("debug_token", app, { input_token: token }),
  ).then((r) => r.data, () => null);
  if (!d) return "Não consegui conferir as permissões do login do Facebook.";
  const faltando = ["pages_show_list", "pages_manage_ads"].filter((p) => !d.scopes?.includes(p));
  if (faltando.length) {
    return `O login do Facebook conectado no painel não tem a permissão ${faltando.join(" e ")}. ` +
      "Confira se elas estão na configuração do Login do app no Meta e clique em “Conectar / reconectar perfil” em Configurações, aceitando tudo.";
  }
  const alvos = d.granular_scopes?.find((g) => g.scope === "pages_manage_ads" || g.scope === "pages_show_list")?.target_ids;
  if (alvos && !alvos.includes(paginaId)) {
    return "Esta página não foi liberada no login do Facebook. Em Configurações, clique em “Conectar / reconectar perfil” e, " +
      "na tela de escolher as páginas, marque esta página (ou “todas as páginas atuais e futuras”).";
  }
  return "O Meta não liberou o acesso à página para o painel.";
}

/** O Meta exige o token da própria página para listar e criar formulários. */
export async function tokenDaPagina(paginaId: string, token: string) {
  const direto = await getMeta<{ access_token?: string }>(montarUrl(paginaId, token, { fields: "access_token" }))
    .then((r) => r.access_token, () => undefined);
  if (direto) return direto;
  // segundo caminho: a lista de páginas do perfil traz o token de cada uma
  const doPerfil = await todasPaginas<{ id: string; access_token?: string }>(montarUrl("me/accounts", token, { fields: "id,access_token", limit: "100" }))
    .then((l) => l.find((p) => p.id === paginaId)?.access_token, () => undefined);
  if (doPerfil) return doPerfil;
  throw new Error(`Sem acesso aos formulários desta página. ${await diagnosticoPagina(paginaId, token)}`);
}

/** Formulários instantâneos ativos da página. */
export async function formulariosDaPagina(paginaId: string, token: string) {
  const tokenPagina = await tokenDaPagina(paginaId, token);
  const forms = await todasPaginas<{ id: string; name: string; status: string }>(
    montarUrl(`${paginaId}/leadgen_forms`, tokenPagina, { fields: "id,name,status", limit: "100" }),
  );
  // arquivados também (o painel reativa o escolhido); ativos primeiro
  return forms.filter((f) => f.status === "ACTIVE" || f.status === "ARCHIVED")
    .sort((a, b) => Number(a.status !== "ACTIVE") - Number(b.status !== "ACTIVE"))
    .map((f) => ({ id: f.id, nome: f.name, arquivado: f.status !== "ACTIVE" }));
}

/** Reativa um formulário arquivado (o anúncio não aceita formulário arquivado). */
async function reativarFormulario(formularioId: string, paginaId: string, token: string) {
  const tokenPagina = await tokenDaPagina(paginaId, token);
  const f = await getMeta<{ status?: string }>(montarUrl(formularioId, tokenPagina, { fields: "status" })).catch(() => null);
  if (f?.status === "ARCHIVED") await postMeta(formularioId, tokenPagina, { status: "ACTIVE" });
}

type Politica = { rotulo: string; params: Record<string, string> };

/**
 * A API exige política de privacidade (ou um conteúdo legal já existente). Candidatas, nesta ordem:
 * 1. o link do modelo; 2. o conteúdo legal e o link dos formulários da página (o que o Gerenciador reaproveita);
 * 3. o site cadastrado na página do Facebook. A criação tenta uma por uma até o Meta aceitar.
 */
async function politicasCandidatas(paginaId: string, tokenPagina: string, f: ConfigFormulario): Promise<Politica[]> {
  const texto = f.politicaTexto || "Política de privacidade";
  const porLink = (rotulo: string, url: string, linkText = texto): Politica =>
    ({ rotulo, params: { privacy_policy: JSON.stringify({ url, link_text: linkText }) } });
  const lista: Politica[] = [];
  if (f.politicaUrl) lista.push(porLink("link do modelo", f.politicaUrl));

  type Form = { id: string; name?: string; privacy_policy_url?: string; legal_content?: { id?: string; privacy_policy?: { url?: string; link_text?: string } } };
  // dois jeitos de ler: o campo legal_content pode não estar disponível em todas as versões/páginas
  const ler = (campos: string) => getMeta<{ data: Form[] }>(montarUrl(`${paginaId}/leadgen_forms`, tokenPagina, { fields: campos, limit: "25" }))
    .then((r) => r.data, () => [] as Form[]);
  const [completos, simples] = await Promise.all([ler("id,name,legal_content{id,privacy_policy}"), ler("id,name,privacy_policy_url")]);
  for (const x of completos) {
    const url = x.legal_content?.privacy_policy?.url;
    if (url) lista.push(porLink(`política do formulário “${x.name ?? x.id}”`, url, x.legal_content?.privacy_policy?.link_text || texto));
    if (x.legal_content?.id) lista.push({ rotulo: `conteúdo legal do formulário “${x.name ?? x.id}”`, params: { legal_content_id: x.legal_content.id } });
  }
  for (const x of simples) if (x.privacy_policy_url) lista.push(porLink(`política do formulário “${x.name ?? x.id}”`, x.privacy_policy_url));

  const site = await getMeta<{ website?: string }>(montarUrl(paginaId, tokenPagina, { fields: "website" })).then((r) => r.website, () => undefined);
  const primeiroSite = site?.split(/\s+/).find((u) => /^https?:\/\//i.test(u)) ?? (site && /^[\w.-]+\.[a-z]{2,}/i.test(site) ? `https://${site.split(/\s+/)[0]}` : undefined);
  if (primeiroSite) lista.push(porLink("site cadastrado na página", primeiroSite));

  // sem repetidos (o mesmo link pode aparecer em vários formulários)
  const vistos = new Set<string>();
  return lista.filter((p) => { const k = JSON.stringify(p.params); return !vistos.has(k) && !!vistos.add(k); }).slice(0, 6);
}

/** Cria um formulário instantâneo na página a partir do modelo. Devolve o id do formulário. */
/** Parâmetros de rastreamento do formulário ({utm_source: "facebook", …}), se houver. */
function rastreamento(f: ConfigFormulario): Record<string, string> {
  const params = Object.fromEntries((f.parametros ?? []).map((p) => [p.chave.trim(), p.valor.trim()] as const).filter(([k, v]) => k && v));
  return Object.keys(params).length ? { tracking_parameters: JSON.stringify(params) } : {};
}

export async function criarFormulario(paginaId: string, token: string, f: ConfigFormulario, vars: Record<string, string>) {
  const tokenPagina = await tokenDaPagina(paginaId, token);
  // As chaves seguem o padrão do Gerenciador de Anúncios (o próprio texto: "qual_seu_faturamento?", "de_10_a_50_mil"):
  // é a chave que vai para a planilha/exportação e para o CRM, então "pergunta_4"/"opcao_4_1" não diziam nada.
  const montarPerguntas = (chave: (texto: string) => string) => {
    const usadas = new Set<string>();
    const unica = (k: string, reserva: string) => {
      const base = k || reserva;
      let n = 2, r = base;
      while (usadas.has(r)) r = `${base}_${n++}`;
      usadas.add(r);
      return r;
    };
    return f.perguntas.map((p, i) => {
      if (p.tipo !== "CUSTOM") return { type: p.tipo };
      const opcoes = p.opcoes.map((o) => o.trim()).filter(Boolean);
      const daPergunta = new Set<string>();
      return {
        type: "CUSTOM", key: unica(chave(p.rotulo), `pergunta_${i + 1}`), label: p.rotulo,
        ...(opcoes.length && {
          options: opcoes.map((o, j) => {
            let k = chave(o) || `opcao_${j + 1}`, n = 2;
            const b = k;
            while (daPergunta.has(k)) k = `${b}_${n++}`;
            daPergunta.add(k);
            return { key: k, value: o };
          }),
        }),
      };
    });
  };
  const chaveMeta = (t: string) => t.trim().toLowerCase().replace(/\s+/g, "_").slice(0, 100);
  // reserva, se o Meta recusar acento/pontuação na chave: só letras, números e _
  const chaveSimples = (t: string) => chaveMeta(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_]/g, "").replace(/_+/g, "_").replace(/^_|_$/g, "");
  let perguntas = montarPerguntas(chaveMeta);
  const base = {
    name: aplicarNome(f.nome, vars),
    locale: f.idioma || "PT_BR",
    // parâmetros de rastreamento: vão junto com cada lead (o CRM lê como UTM)
    ...rastreamento(f),
    ...(f.tituloPerguntas && { question_page_custom_headline: f.tituloPerguntas }),
    is_optimized_for_quality: f.tipo === "intencao" ? "true" : "false",
    ...(f.introTitulo && {
      context_card: JSON.stringify({ title: f.introTitulo, style: "PARAGRAPH_STYLE", content: [f.introTexto || f.introTitulo] }),
    }),
  };
  // tela final: o botão (WhatsApp nativo tem formas diferentes de mandar o número; a última reserva é o link wa.me)
  const telaFinal = (botao: Record<string, string>) => JSON.stringify({
    title: f.agradecimentoTitulo || "Obrigado!",
    body: f.agradecimentoTexto || "Em breve entraremos em contato.",
    ...botao,
  });
  const botoes: { botao: Record<string, string>; aviso?: string }[] = [];
  if (f.botaoTipo === "whatsapp") {
    const texto = f.botaoTexto || "Falar no WhatsApp";
    const numero = numeroWhatsapp(f.botaoWhatsapp) || numeroWhatsapp((await getMeta<{ whatsapp_number?: string }>(
      montarUrl(paginaId, tokenPagina, { fields: "whatsapp_number" })).catch(() => null))?.whatsapp_number);
    if (numero.startsWith("55")) botoes.push({ botao: { button_type: "WHATSAPP", button_text: texto, business_phone_number: numero.slice(2), country_code: "BR" } });
    if (numero) botoes.push({ botao: { button_type: "WHATSAPP", button_text: texto, business_phone_number: `+${numero}` } });
    botoes.push({ botao: { button_type: "WHATSAPP", button_text: texto } });
    if (numero) botoes.push({
      botao: { button_type: "VIEW_WEBSITE", button_text: texto, website_url: `https://wa.me/${numero}` },
      aviso: "O Meta não aceitou o botão nativo de WhatsApp na tela final do formulário; ficou um botão com o link do WhatsApp (wa.me), que abre a mesma conversa.",
    });
  } else if (f.botaoTipo === "site" && f.botaoUrl.trim()) {
    botoes.push({ botao: { button_type: "VIEW_WEBSITE", button_text: f.botaoTexto || "Saiba mais", website_url: f.botaoUrl.trim() } });
  } else {
    botoes.push({ botao: { button_type: "VIEW_ON_FACEBOOK", button_text: f.botaoTexto || "Ver página" } });
  }
  const politicas = await politicasCandidatas(paginaId, tokenPagina, f);
  if (!politicas.length) {
    throw new Error(
      "o Meta exige uma política de privacidade e não encontrei nenhuma para reaproveitar nesta página " +
      "(nenhum formulário com política e nenhum site cadastrado na página). Informe o link da política no modelo de formulário.",
    );
  }
  // tenta cada política até o Meta aceitar; botão recusado: a próxima forma do botão; outros erros param na hora
  const tentativas: string[] = [];
  const ehPolitica = (e: unknown) => /privacy|legal_content|privacidade|conte[uú]do legal/i.test(msgErro(e));
  let b = 0;
  for (const pol of politicas) {
    for (;;) {
      try {
        const r = await postMeta(`${paginaId}/leadgen_forms`, tokenPagina, {
          ...base, questions: JSON.stringify(perguntas), thank_you_page: telaFinal(botoes[b].botao), ...pol.params,
        });
        return { id: String(r.id), aviso: botoes[b].aviso };
      } catch (e) {
        // chave recusada (acento, "?"…): de novo com a chave simples, ainda com o texto da resposta
        const simples = montarPerguntas(chaveSimples);
        if (/\bkey\b|chave/i.test(msgErro(e)) && JSON.stringify(perguntas) !== JSON.stringify(simples)) { perguntas = simples; continue; }
        if (ehPolitica(e)) { tentativas.push(`${pol.rotulo}: ${msgErro(e)}`); break; }
        if (b < botoes.length - 1) { b++; continue; }
        throw e;
      }
    }
  }
  throw new Error(`o Meta recusou as políticas de privacidade encontradas. Tentativas: ${tentativas.join(" | ")}. Informe o link da política no modelo de formulário.`);
}

// ---------- mídia ----------

export async function subirImagem(contaId: string, token: string, caminho: string) {
  const arquivo = await baixar(caminho);
  const bytes = Buffer.from(await arquivo.arrayBuffer()).toString("base64");
  const r = await postMeta(`${contaId}/adimages`, token, { bytes });
  const img = Object.values((r.images ?? {}) as Record<string, { hash: string }>)[0];
  if (!img?.hash) throw new Error("O Meta não devolveu a imagem enviada.");
  return img.hash;
}

/** Envia o vídeo (o Meta baixa do link temporário) e espera ficar pronto. Devolve o id e uma miniatura. */
async function subirVideo(contaId: string, token: string, caminho: string, nome: string) {
  const url = await linkTemporario(caminho);
  const r = await postMeta(`${contaId}/advideos`, token, { file_url: url, name: nome });
  return esperarVideo(String(r.id), token, nome);
}

/** Espera o Meta processar o vídeo e devolve o id e a miniatura (o anúncio de vídeo precisa dela). */
export async function esperarVideo(id: string, token: string, nome: string) {
  for (let i = 0; i < 40; i++) {
    const v = await getMeta<{ status?: { video_status?: string }; picture?: string; thumbnails?: { data?: { uri: string; is_preferred?: boolean }[] } }>(
      montarUrl(id, token, { fields: "status,picture,thumbnails" }),
    );
    const st = v.status?.video_status;
    if (st === "error") throw new Error(`O Meta não conseguiu processar o vídeo ${nome}.`);
    // a miniatura da lista é a real; "picture" pode ser uma imagem provisória
    const miniatura = v.thumbnails?.data?.find((t) => t.is_preferred)?.uri ?? v.thumbnails?.data?.[0]?.uri ?? v.picture;
    if (st === "ready" && miniatura) return { id, miniatura };
    await new Promise((res) => setTimeout(res, 5000));
  }
  throw new Error(`O vídeo ${nome} ainda está sendo processado pelo Meta; tente montar de novo em alguns minutos.`);
}

// ---------- vídeo enviado em partes (sem passar pelo Storage, que limita o arquivo a 50 MB) ----------

const BASE_VIDEO = BASE_META.replace("graph.facebook.com", "graph-video.facebook.com");

async function postVideo(contaId: string, token: string, corpo: FormData) {
  corpo.set("access_token", token);
  const res = await fetch(`${BASE_VIDEO}/${contaId}/advideos`, { method: "POST", body: corpo, cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (json.error) throw new Error(json.error.error_user_msg || json.error.message);
  return json;
}

/** Começa o envio em partes: o Meta devolve a sessão e qual pedaço do arquivo mandar primeiro. */
export async function iniciarEnvioVideo(contaId: string, token: string, tamanho: number) {
  const f = new FormData();
  f.set("upload_phase", "start");
  f.set("file_size", String(tamanho));
  const r = await postVideo(contaId, token, f);
  return { sessao: String(r.upload_session_id), videoId: String(r.video_id), inicio: Number(r.start_offset), fim: Number(r.end_offset) };
}

/** Manda um pedaço (de `inicio` até onde o Meta pediu) e recebe o próximo; inicio === fim = acabou. */
export async function enviarParteVideo(contaId: string, token: string, sessao: string, inicio: number, parte: Blob) {
  const f = new FormData();
  f.set("upload_phase", "transfer");
  f.set("upload_session_id", sessao);
  f.set("start_offset", String(inicio));
  f.set("video_file_chunk", parte, "parte");
  const r = await postVideo(contaId, token, f);
  return { inicio: Number(r.start_offset), fim: Number(r.end_offset) };
}

export async function concluirEnvioVideo(contaId: string, token: string, sessao: string, nome: string) {
  const f = new FormData();
  f.set("upload_phase", "finish");
  f.set("upload_session_id", sessao);
  f.set("title", nome);
  await postVideo(contaId, token, f);
}

// ---------- montagem ----------

const GENEROS = { todos: undefined, homens: [1], mulheres: [2] } as const;

function agruparPorTipo(itens: Interesse[]) {
  const grupos: Record<string, { id: string; name: string }[]> = {};
  for (const i of itens) {
    const tipo = !i.tipo || i.tipo === "user_adclusters" ? "interests" : i.tipo;
    (grupos[tipo] ??= []).push({ id: i.id, name: i.nome });
  }
  return grupos;
}

export function segmentacao(c: ConfigMeta, p: ConjuntoMeta) {
  // locais do próprio conjunto (cópia) valem no lugar da localização geral
  const locais = p.locais?.length ? p.locais : c.locais;
  // o que o conjunto exclui não pode estar incluído (o Meta recusa: "localização conflitante")
  const excl = ((p.extras ?? {}).excluded_geo_locations ?? {}) as { cities?: { key: string }[]; regions?: { key: string }[]; countries?: string[] };
  const excluidas = new Set([...(excl.cities ?? []).map((x) => `city:${x.key}`), ...(excl.regions ?? []).map((x) => `region:${x.key}`), ...(excl.countries ?? []).map((x) => `country:${x}`)]);
  const valem = locais.filter((l) => !excluidas.has(`${l.tipo}:${l.key}`));
  const cidades = valem.filter((l) => l.tipo === "city")
    .map((l) => (l.raio ? { key: l.key, radius: l.raio, distance_unit: "kilometer" } : { key: l.key }));
  const regioes = valem.filter((l) => l.tipo === "region").map((l) => ({ key: l.key }));
  const paises = valem.filter((l) => l.tipo === "country").map((l) => l.key);
  return {
    // extras do conjunto copiado (exclusões de locais, públicos personalizados, posicionamentos…): do jeito que estavam
    ...(p.extras ?? {}),
    geo_locations: {
      location_types: ["home", "recent"],
      ...(p.geoExtra ?? {}),
      ...(cidades.length && { cities: cidades }),
      ...(regioes.length && { regions: regioes }),
      ...(paises.length && { countries: paises }),
    },
    // com o público Advantage+ ligado, o Meta exige idade máxima 65 e mínima de até 25 (controle); a faixa escolhida
    // vai como sugestão de idade (age_range), igual ao Gerenciador
    age_min: p.advantage ? Math.min(p.idadeControle ?? p.idadeMin, 25) : p.idadeMin,
    age_max: p.advantage ? 65 : p.idadeMax,
    ...(p.advantage && { age_range: [Math.max(18, p.idadeMin), Math.min(65, p.idadeMax)] }),
    ...(GENEROS[p.generos] && { genders: GENEROS[p.generos] }),
    // tipos diferentes no mesmo bloco = "OU" (a pessoa precisa bater com pelo menos um item), como no Gerenciador
    ...(p.interesses.length && { flexible_spec: [agruparPorTipo(p.interesses)] }),
    targeting_automation: { advantage_audience: p.advantage ? 1 : 0 },
  };
}

export type DadosMontagem = {
  contaId: string; token: string; clienteNome: string; objetivo: ObjetivoMeta; config: ConfigMeta;
  paginaId: string; instagramId: string | null; formularioId: string | null; pixelId: string | null;
  /** cada criativo pode ter a copy própria (nome do anúncio, texto, título, descrição); sem ela, vale a do modelo */
  criativos: { caminho: string; nome: string; tipo: string; videoId?: string; hash?: string; nomeAnuncio?: string; texto?: string; titulo?: string; descricao?: string }[];
  /** objetivo mensagens: o número de WhatsApp do anúncio (vazio = o conectado à página) */
  whatsappNumero?: string | null;
  /** objetivo formulário: em vez de um formulário existente, cria um novo na página a partir deste modelo */
  modeloFormulario?: ConfigFormulario | null;
  /** se nenhum anúncio puder ser criado, manter campanha, conjuntos e formulário (pausados) em vez de desfazer */
  manterSemAnuncios?: boolean;
  /**
   * Onde criar: sem nada = campanha nova. { campanhaId } = conjuntos novos numa campanha que já existe.
   * { campanhaId, conjunto } = só anúncios novos num conjunto que já existe.
   */
  destino?: { campanhaId: string; campanhaNome: string; orcamentoNaCampanha: boolean; conjunto?: { id: string; nome: string } } | null;
};

/**
 * Campanha → um conjunto por público do modelo → os mesmos anúncios (um por criativo) em cada conjunto. Tudo PAUSADO.
 * Cada criativo é enviado e criado uma vez só e reaproveitado nos conjuntos.
 * Se a campanha ou um conjunto falharem, apaga tudo. Se um criativo falhar, segue com os outros e avisa.
 */
export async function montarNoMeta(d: DadosMontagem) {
  const c = d.config;
  const dest = d.destino ?? null;
  // sem criativo só faz sentido criando campanha/conjuntos (o anúncio sobe depois pelo Gerenciador)
  if (!d.criativos.length && (dest?.conjunto || !d.manterSemAnuncios)) throw new Error("Escolha pelo menos um criativo.");
  if (!dest?.conjunto && !c.conjuntos.length) throw new Error("O modelo não tem conjuntos.");
  const cidade = c.locais.find((l) => l.tipo === "city")?.nome.replace(/\s*\(.*\)$/, "") ?? c.locais[0]?.nome ?? "";
  const data = hojeISO().split("-").reverse().slice(0, 2).join("/");
  const vars = { cliente: d.clienteNome, objetivo: ROTULO_CURTO[d.objetivo], data, cidade };
  const campanhaNome = aplicarNome(c.nomeCampanha, vars);
  const centavos = (v: number) => String(Math.round(v * 100));
  if (d.objetivo === "site" && !d.pixelId) throw new Error("Escolha o pixel.");

  // 0. formulário novo (modelo ou criado na montagem). Se a montagem falhar depois, ele fica ativo na página
  // para ser reaproveitado (antes era arquivado, e sumia da lista).
  let formularioCriado: string | null = null;
  const avisos: string[] = [];
  if (d.objetivo === "formulario" && d.modeloFormulario) {
    try {
      const f = await criarFormulario(d.paginaId, d.token, d.modeloFormulario, vars);
      d = { ...d, formularioId: f.id };
      formularioCriado = f.id;
      if (f.aviso) avisos.push(f.aviso);
    } catch (e) {
      throw new Error(`Formulário: ${msgErro(e)}`);
    }
  } else if (d.objetivo === "formulario" && d.formularioId) {
    try {
      await reativarFormulario(d.formularioId, d.paginaId, d.token);
    } catch (e) {
      throw new Error(`Não consegui reativar o formulário arquivado: ${msgErro(e)}`);
    }
  }
  if (d.objetivo === "formulario" && !d.formularioId) throw new Error("Escolha o formulário.");
  const avisoFormulario = (e: unknown) =>
    formularioCriado ? new Error(`${msgErro(e)} (o formulário novo foi criado e ficou na página: dá para escolher ele na próxima tentativa)`) : e;

  // 1. campanha (ou a que já existe)
  const objetivoMeta = d.objetivo === "mensagens" ? "OUTCOME_ENGAGEMENT" : "OUTCOME_LEADS";
  let campanhaId: string;
  const campanhaNomeFinal = dest ? dest.campanhaNome : campanhaNome;
  if (dest) {
    campanhaId = dest.campanhaId;
  } else {
    try {
      const campanha = await postMeta(`${d.contaId}/campaigns`, d.token, {
        name: campanhaNome,
        objective: objetivoMeta,
        status: "PAUSED",
        special_ad_categories: "[]",
        ...(c.orcamentoEm === "campanha"
          ? { daily_budget: centavos(c.orcamentoDiario), bid_strategy: "LOWEST_COST_WITHOUT_CAP" }
          : { is_adset_budget_sharing_enabled: "false" }),
      });
      campanhaId = String(campanha.id);
    } catch (e) {
      throw avisoFormulario(e);
    }
  }
  // orçamento: na campanha (CBO) ou em cada conjunto; numa campanha existente, vale o que ela já usa
  const orcamentoNaCampanha = dest ? dest.orcamentoNaCampanha : c.orcamentoEm === "campanha";
  // o que foi criado aqui (para desfazer se der errado)
  const criadosConjuntos: string[] = [];

  try {
    // 2. um conjunto por público
    const destino =
      d.objetivo === "formulario" ? { optimization_goal: "LEAD_GENERATION", destination_type: "ON_AD", promoted_object: { page_id: d.paginaId } }
      : d.objetivo === "mensagens" ? {
          optimization_goal: "CONVERSATIONS", destination_type: "WHATSAPP",
          // número escolhido (a página pode ter mais de um); sem ele, o Meta usa o conectado à página
          promoted_object: { page_id: d.paginaId, ...(numeroWhatsapp(d.whatsappNumero) && { whatsapp_phone_number: numeroWhatsapp(d.whatsappNumero) }) } as Record<string, string>,
        }
      : { optimization_goal: "OFFSITE_CONVERSIONS", destination_type: "WEBSITE", promoted_object: { pixel_id: d.pixelId, custom_event_type: "LEAD" } };
    const inicio = new Date(Date.now() + 10 * 60_000).toISOString();
    const conjuntos: { id: string; nome: string }[] = dest?.conjunto ? [dest.conjunto] : [];
    for (const p of dest?.conjunto ? [] : c.conjuntos) {
      const nome = aplicarNome(p.nome, vars);
      try {
        const criar = () => postMeta(`${d.contaId}/adsets`, d.token, {
          name: nome,
          campaign_id: campanhaId,
          status: "PAUSED",
          billing_event: "IMPRESSIONS",
          optimization_goal: destino.optimization_goal,
          destination_type: destino.destination_type,
          promoted_object: JSON.stringify(destino.promoted_object),
          targeting: JSON.stringify(segmentacao(c, p)),
          ...(!orcamentoNaCampanha && { daily_budget: centavos(p.orcamentoDiario), bid_strategy: "LOWEST_COST_WITHOUT_CAP" }),
          start_time: inicio,
        });
        const r = await criar().catch(async (e) => {
          // número de WhatsApp recusado: cria com o número conectado à página e avisa
          const po = destino.promoted_object as Record<string, string>;
          if (!po.whatsapp_phone_number) throw e;
          delete po.whatsapp_phone_number;
          avisos.push(`O Meta não aceitou o número de WhatsApp escolhido (${msgErro(e)}); os conjuntos usam o número conectado à página. Confira no Gerenciador.`);
          return criar();
        });
        conjuntos.push({ id: String(r.id), nome });
        criadosConjuntos.push(String(r.id));
      } catch (e) {
        throw new Error(`Conjunto “${nome}”: ${e instanceof Error ? e.message : e}`);
      }
    }

    // 3. criativos (uma vez cada) e um anúncio por criativo em cada conjunto
    const textos = c.textos.map((t) => t.trim()).filter(Boolean);
    const titulos = c.titulos.map((t) => t.trim()).filter(Boolean);
    let anuncios = 0;
    const falhas: string[] = [];
    for (const [i, cr] of d.criativos.entries()) {
      const nomeBase = { ...vars, n: String(i + 1), arquivo: cr.nome.replace(/\.\w+$/, "") };
      try {
        const ehVideo = cr.tipo.startsWith("video");
        // vídeo grande já foi direto para o Meta pelo navegador (cr.videoId); os outros passam pelo Storage
        // imagem da biblioteca da conta já tem o hash; a enviada agora está no Storage
        const midia = !ehVideo ? { hash: cr.hash ?? await subirImagem(d.contaId, d.token, cr.caminho) }
          : cr.videoId ? await esperarVideo(cr.videoId, d.token, cr.nome)
          : await subirVideo(d.contaId, d.token, cr.caminho, cr.nome);
        const padraoNome = cr.nomeAnuncio?.trim() || c.nomeAnuncio;
        const nomeCriativo = aplicarNome(padraoNome, { ...nomeBase, conjunto: "" }).replace(/\s*-\s*$/, "");
        const link =
          d.objetivo === "site" ? c.url
          : d.objetivo === "mensagens" ? "https://api.whatsapp.com/send"
          : "http://fb.me/"; // link padrão do Meta para formulário instantâneo
        // no vídeo não existe "link" fora do botão; no WhatsApp o botão não pode levar link
        const cta =
          d.objetivo === "formulario" ? { type: c.cta, value: { link, lead_gen_form_id: d.formularioId } }
          : d.objetivo === "mensagens" ? (ehVideo ? { type: "WHATSAPP_MESSAGE" } : { type: "WHATSAPP_MESSAGE", value: { app_destination: "WHATSAPP" } })
          : { type: c.cta, value: { link } };
        const texto = cr.texto?.trim() ? cr.texto : textos.length ? textos[i % textos.length] : "";
        const titulo = cr.titulo?.trim() ? cr.titulo : titulos.length ? titulos[i % titulos.length] : "";
        const descricao = cr.descricao?.trim() ? cr.descricao : c.descricao;
        const story = ehVideo
          ? { page_id: d.paginaId, video_data: {
              video_id: (midia as { id: string }).id, image_url: (midia as { miniatura: string }).miniatura,
              message: texto, title: titulo, call_to_action: cta,
            } }
          : { page_id: d.paginaId, link_data: {
              image_hash: (midia as { hash: string }).hash, link, message: texto, name: titulo,
              ...(descricao && { description: descricao }), call_to_action: cta,
            } };
        if (d.instagramId) Object.assign(story, { instagram_user_id: d.instagramId });
        // WhatsApp: modelo de mensagem (saudação + mensagem pré-preenchida ou perguntas rápidas)
        if (d.objetivo === "mensagens") Object.assign(ehVideo ? story.video_data! : story.link_data!, { page_welcome_message: mensagemParaMeta(c.whatsapp) });
        // "Parâmetros de URL" do anúncio (site e formulário): o Meta troca {{ad.name}} etc. pelos nomes reais
        const parametrosUrl = d.objetivo !== "mensagens" ? c.parametrosUrl.trim().replace(/^[?&]+/, "") : "";
        const criativo = await postMeta(`${d.contaId}/adcreatives`, d.token, {
          name: nomeCriativo,
          object_story_spec: JSON.stringify(story),
          ...(parametrosUrl && { url_tags: parametrosUrl }),
        });
        for (const cj of conjuntos) {
          try {
            await postMeta(`${d.contaId}/ads`, d.token, {
              name: aplicarNome(padraoNome, { ...nomeBase, conjunto: cj.nome }),
              adset_id: cj.id, status: "PAUSED", creative: JSON.stringify({ creative_id: criativo.id }),
            });
            anuncios++;
          } catch (e) {
            falhas.push(`${cr.nome} em “${cj.nome}”: ${e instanceof Error ? e.message : e}`);
          }
        }
      } catch (e) {
        falhas.push(`${cr.nome}: ${e instanceof Error ? e.message : e}`);
      }
    }
    // o mesmo motivo repetido em cada conjunto vira uma linha só
    const motivos = [...new Set(falhas.map((f) => f.replace(/^.*?: /, "")))];
    const resumo = motivos.length === 1 && falhas.length > 1 ? [`${falhas.length} anúncio(s): ${motivos[0]}`] : falhas;
    if (!anuncios && !d.manterSemAnuncios) throw new Error(`Nenhum anúncio foi criado. ${resumo.join(" | ")}`);
    return { campanhaId, campanhaNome: campanhaNomeFinal, conjuntos: dest?.conjunto ? 0 : conjuntos.length, anuncios, falhas: resumo, formularioCriado, avisos };
  } catch (e) {
    // desfaz: campanha nova → apaga a campanha (conjuntos e anúncios vão junto); campanha que já existia → só os
    // conjuntos criados agora. O formulário fica para reaproveitar.
    const apagar = dest ? criadosConjuntos : [campanhaId];
    for (const id of apagar) await fetch(`${BASE_META}/${id}?access_token=${encodeURIComponent(d.token)}`, { method: "DELETE" }).catch(() => null);
    throw avisoFormulario(e);
  }
}

// ---------- Criar dentro do que já existe (conjunto numa campanha, anúncio num conjunto) ----------

export type DestinoMeta = {
  contaId: string;              // "act_…"
  campanhaId: string;
  campanhaNome: string;
  orcamentoNaCampanha: boolean; // campanha com orçamento (CBO): os conjuntos novos ficam sem orçamento próprio
  objetivo: ObjetivoMeta | null; // null = a campanha aceita mais de um (formulário ou site): a pessoa escolhe
  objetivoMeta: string;
  conjunto?: { id: string; nome: string };
};

/** Lê a campanha (ou o conjunto) de destino no Meta para criar dentro dela. */
export async function lerDestinoMeta(token: string, alvo: { campanha?: string | null; conjunto?: string | null }): Promise<DestinoMeta> {
  type Camp = { id: string; name: string; account_id: string; objective: string; daily_budget?: string; lifetime_budget?: string };
  const porObjetivo = (o: string): ObjetivoMeta | null => (o === "OUTCOME_ENGAGEMENT" ? "mensagens" : null);
  if (alvo.conjunto) {
    const a = await getMeta<{ id: string; name: string; account_id: string; destination_type?: string; campaign: Camp }>(montarUrl(alvo.conjunto, token, {
      fields: "id,name,account_id,destination_type,campaign{id,name,account_id,objective,daily_budget,lifetime_budget}",
    }));
    const t = a.destination_type ?? "";
    const objetivo: ObjetivoMeta | null = t === "ON_AD" ? "formulario" : /WHATSAPP|MESSENGER|INSTAGRAM_DIRECT|MESSAGING/.test(t) ? "mensagens"
      : t === "WEBSITE" ? "site" : porObjetivo(a.campaign.objective);
    return {
      contaId: `act_${a.account_id}`, campanhaId: a.campaign.id, campanhaNome: a.campaign.name, objetivoMeta: a.campaign.objective,
      orcamentoNaCampanha: Boolean(Number(a.campaign.daily_budget) || Number(a.campaign.lifetime_budget)), objetivo,
      conjunto: { id: a.id, nome: a.name },
    };
  }
  if (!alvo.campanha) throw new Error("Campanha não informada.");
  const c = await getMeta<Camp>(montarUrl(alvo.campanha, token, { fields: "id,name,account_id,objective,daily_budget,lifetime_budget" }));
  return {
    contaId: `act_${c.account_id}`, campanhaId: c.id, campanhaNome: c.name, objetivoMeta: c.objective,
    orcamentoNaCampanha: Boolean(Number(c.daily_budget) || Number(c.lifetime_budget)), objetivo: porObjetivo(c.objective),
  };
}

// ---------- Biblioteca de mídia da conta (como a do Gerenciador) e prévias ----------

export type MidiaConta = { tipo: "video" | "imagem"; id: string; nome: string; miniatura: string | null; duracao?: number | null; largura?: number; altura?: number; criadoEm?: string };

/** Vídeos ou imagens da conta de anúncio, mais recentes primeiro (com paginação do Meta). */
export async function bibliotecaDaConta(contaId: string, token: string, tipo: "video" | "imagem", depois?: string | null) {
  if (tipo === "video") {
    const r = await getMeta<{ data: { id: string; title?: string; picture?: string; length?: number; created_time?: string }[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      montarUrl(`${contaId}/advideos`, token, { fields: "id,title,picture,length,created_time", limit: "40", ...(depois ? { after: depois } : {}) }));
    return {
      itens: r.data.map((v): MidiaConta => ({ tipo: "video", id: v.id, nome: v.title || `Vídeo ${v.id}`, miniatura: v.picture ?? null, duracao: v.length ?? null, criadoEm: v.created_time })),
      depois: r.paging?.next ? r.paging.cursors?.after ?? null : null,
    };
  }
  const r = await getMeta<{ data: { hash: string; name?: string; url?: string; permalink_url?: string; width?: number; height?: number; created_time?: string }[]; paging?: { cursors?: { after?: string }; next?: string } }>(
    montarUrl(`${contaId}/adimages`, token, { fields: "hash,name,url,permalink_url,width,height,created_time", limit: "40", ...(depois ? { after: depois } : {}) }));
  return {
    itens: r.data.map((i): MidiaConta => ({ tipo: "imagem", id: i.hash, nome: i.name || "Imagem", miniatura: i.url ?? i.permalink_url ?? null, largura: i.width, altura: i.height, criadoEm: i.created_time })),
    depois: r.paging?.next ? r.paging.cursors?.after ?? null : null,
  };
}

/** Link do arquivo do vídeo para tocar com som no painel. */
export async function fonteDoVideo(videoId: string, token: string) {
  const v = await getMeta<{ source?: string; picture?: string }>(montarUrl(videoId, token, { fields: "source,picture" }));
  return { fonte: v.source ?? null, miniatura: v.picture ?? null };
}

export const FORMATOS_PREVIA = {
  MOBILE_FEED_STANDARD: "Feed do Facebook",
  INSTAGRAM_STANDARD: "Feed do Instagram",
  INSTAGRAM_STORY: "Stories do Instagram",
  INSTAGRAM_REELS: "Reels do Instagram",
  FACEBOOK_STORY_MOBILE: "Stories do Facebook",
} as const;

/** Prévia oficial do Meta para o anúncio (o endereço do iframe que o Meta devolve). */
export async function previaDoAnuncio(adId: string, token: string, formato: keyof typeof FORMATOS_PREVIA) {
  const r = await getMeta<{ data: { body?: string }[] }>(montarUrl(`${adId}/previews`, token, { ad_format: formato }));
  const html = r.data[0]?.body ?? "";
  const src = /src="([^"]+)"/.exec(html)?.[1]?.replace(/&amp;/g, "&") ?? null;
  return { src };
}

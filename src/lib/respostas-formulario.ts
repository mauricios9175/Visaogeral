import "server-only";
import { db, type ContaAnuncio } from "./db";
import { montarUrl, todasPaginas } from "./meta";
import { tokenDaPagina } from "./meta-montar";
import { tokenDaConta } from "./sync";

// Tradução das respostas dos formulários instantâneos antigos do painel: até dez/2026 a montagem dava às perguntas e
// respostas chaves genéricas ("pergunta_4", "opcao_4_1"), e é a chave que chega na planilha e no CRM.
// O texto de cada chave vem dos próprios formulários das páginas do cliente no Meta (guardado por 6 horas).

export const CHAVE_GENERICA = /^(pergunta_\d+|opcao_\d+_\d+)$/;
const TEM_GENERICA = /\b(pergunta_\d+|opcao_\d+_\d+)\b/;

export type FormTraducao = {
  id: string; nome: string; criado: string; pagina: string;
  perguntas: { chave: string; texto: string; opcoes: { chave: string; texto: string }[] }[];
};
type Guardado = { em: string; forms: FormTraducao[] };

type FormApi = {
  id: string; name?: string; created_time?: string;
  questions?: { key?: string; label?: string; type?: string; options?: { key?: string; value?: string }[] }[];
};

const VALIDADE = 6 * 3600_000;

async function buscarNoMeta(clienteId: string): Promise<FormTraducao[]> {
  const { data } = await db().from("contas_anuncio").select("*").eq("cliente_id", clienteId);
  const contas = (data ?? []) as ContaAnuncio[];
  const forms = new Map<string, FormTraducao>();
  const paginasVistas = new Set<string>();
  for (const c of contas) {
    const token = await tokenDaConta(c);
    if (!token) continue;
    const paginas = await todasPaginas<{ id: string; name?: string }>(montarUrl(`${c.id}/promote_pages`, token, { fields: "id,name", limit: "50" }))
      .catch(() => [] as { id: string; name?: string }[]);
    for (const p of paginas) {
      if (paginasVistas.has(p.id)) continue;
      paginasVistas.add(p.id);
      const tokenPagina = await tokenDaPagina(p.id, token).catch(() => token);
      const lista = await todasPaginas<FormApi>(montarUrl(`${p.id}/leadgen_forms`, tokenPagina, {
        fields: "id,name,created_time,questions{key,label,type,options{key,value}}", limit: "50",
      })).catch(() => [] as FormApi[]);
      for (const f of lista) {
        const perguntas = (f.questions ?? [])
          .filter((q) => q.key && (CHAVE_GENERICA.test(q.key) || (q.options ?? []).some((o) => o.key && CHAVE_GENERICA.test(o.key))))
          .map((q) => ({
            chave: q.key!, texto: q.label ?? q.key!,
            opcoes: (q.options ?? []).filter((o) => o.key).map((o) => ({ chave: o.key!, texto: o.value ?? o.key! })),
          }));
        // só os formulários com chaves genéricas precisam de tradução
        if (perguntas.length) forms.set(f.id, { id: f.id, nome: f.name ?? f.id, criado: f.created_time ?? "", pagina: p.name ?? p.id, perguntas });
      }
    }
  }
  return [...forms.values()].sort((a, b) => b.criado.localeCompare(a.criado));
}

/** Formulários do cliente com chaves genéricas (do mais novo ao mais antigo). `forcar` busca de novo no Meta. */
export async function formulariosParaTraduzir(clienteId: string, forcar = false): Promise<FormTraducao[]> {
  const chave = `formularios:${clienteId}`;
  const { data } = await db().from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  const salvo = data?.valor as Guardado | undefined;
  if (!forcar && salvo && Date.now() - Date.parse(salvo.em) < VALIDADE) return salvo.forms;
  try {
    const forms = await buscarNoMeta(clienteId);
    await db().from("configuracoes").upsert({ chave, valor: { em: new Date().toISOString(), forms }, atualizado_em: new Date().toISOString() });
    return forms;
  } catch {
    return salvo?.forms ?? [];
  }
}

export type Tradutor = {
  /** Troca "pergunta_4" pelo texto da pergunta (só se todos os formulários concordam). */
  pergunta: (chave: string) => string;
  /** Traduz os campos de um lead (nome e valor); devolve os mesmos campos se não houver o que traduzir. */
  campos: (campos: Record<string, string> | null | undefined, criadoEm?: string | null) => Record<string, string> | null;
  /** Só as respostas do formulário (já traduzidas), para mostrar no lead. */
  respostas: (campos: Record<string, string> | null | undefined, criadoEm?: string | null) => [string, string][];
};

export function tradutor(forms: FormTraducao[]): Tradutor {
  const textoPergunta = new Map<string, Set<string>>();
  for (const f of forms) for (const q of f.perguntas) textoPergunta.set(q.chave, (textoPergunta.get(q.chave) ?? new Set()).add(q.texto));
  const pergunta = (k: string) => {
    const t = textoPergunta.get(k);
    return t && t.size === 1 ? [...t][0] : k;
  };

  /** Qual formulário usar para o lead: o citado nos campos (id ou nome); senão o mais novo criado antes do lead. */
  const formDoLead = (campos: Record<string, string>, criadoEm?: string | null) => {
    const valores = Object.values(campos).map(String);
    const citado = forms.find((f) => valores.some((v) => v.trim() === f.id || v.trim() === f.nome || (f.id.length >= 10 && new RegExp(`(^|\\D)${f.id}(\\D|$)`).test(v))));
    if (citado) return [citado];
    const antes = criadoEm ? forms.filter((f) => !f.criado || f.criado <= criadoEm) : forms;
    return [...antes, ...forms.filter((f) => !antes.includes(f))];
  };

  const traduzirValor = (v: string, ordem: FormTraducao[], chavePergunta?: string) => {
    if (!TEM_GENERICA.test(v)) return v;
    return v.replace(/\bopcao_\d+_\d+\b/g, (op) => {
      for (const f of ordem) {
        const qs = chavePergunta && CHAVE_GENERICA.test(chavePergunta) ? f.perguntas.filter((q) => q.chave === chavePergunta) : f.perguntas;
        for (const q of qs.length ? qs : f.perguntas) {
          const o = q.opcoes.find((x) => x.chave === op);
          if (o) return o.texto;
        }
      }
      return op;
    });
  };

  const campos: Tradutor["campos"] = (c, criadoEm) => {
    if (!c || !forms.length) return c ?? null;
    const lista = Object.entries(c);
    if (!lista.some(([k, v]) => CHAVE_GENERICA.test(k) || TEM_GENERICA.test(String(v)))) return c;
    const ordem = formDoLead(c, criadoEm);
    const out: Record<string, string> = {};
    for (const [k, v] of lista) {
      const nome = CHAVE_GENERICA.test(k) ? textoNoForm(ordem, k) ?? pergunta(k) : k;
      out[out[nome] !== undefined ? k : nome] = traduzirValor(String(v), ordem, k);
    }
    return out;
  };

  const respostas: Tradutor["respostas"] = (c, criadoEm) => {
    if (!c || !forms.length) return [];
    const ordem = formDoLead(c, criadoEm);
    return Object.entries(c)
      .filter(([k, v]) => CHAVE_GENERICA.test(k) || TEM_GENERICA.test(String(v)))
      .map(([k, v]) => [CHAVE_GENERICA.test(k) ? textoNoForm(ordem, k) ?? pergunta(k) : k, traduzirValor(String(v), ordem, k)]);
  };

  return { pergunta, campos, respostas };
}

function textoNoForm(ordem: FormTraducao[], chave: string) {
  for (const f of ordem) {
    const q = f.perguntas.find((x) => x.chave === chave);
    if (q) return q.texto;
  }
  return null;
}

/** Tradutor do cliente (sem formulários com chave genérica: não muda nada). */
export async function tradutorDoCliente(clienteId: string) {
  return tradutor(await formulariosParaTraduzir(clienteId).catch(() => []));
}

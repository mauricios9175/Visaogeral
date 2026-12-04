// Slides do relatório que cada empresa liga ou desliga (Configurações → Empresas e relatórios).
// Desligado = o slide sai da cópia (o modelo no Drive continua igual). Slides sem dados saem sozinhos, como antes.
// Os que têm caixinha na tela de gerar (vendas, destaques da IA, Meta × Google, motivos de perda, qualificação)
// vêm marcados ou não conforme a empresa, e dá para mudar só naquele relatório.

type Layout = "completo" | "mensal" | "simples";

export const SLIDES_RELATORIO = [
  { chave: "resumo", rotulo: "Resumo do período", padrao: true, layouts: ["mensal", "simples"] },
  { chave: "destaques", rotulo: "Destaques (IA)", padrao: true, layouts: ["mensal", "simples"] },
  { chave: "funil", rotulo: "Funil / pipeline do CRM", padrao: true, layouts: ["completo", "mensal"] },
  { chave: "investimento", rotulo: "Investimento por mês", padrao: true, layouts: ["completo", "mensal", "simples"] },
  { chave: "resultados", rotulo: "Resultados por mês", padrao: true, layouts: ["mensal", "simples"] },
  { chave: "custo", rotulo: "Custo por resultado por mês", padrao: true, layouts: ["mensal", "simples"] },
  { chave: "oportunidades", rotulo: "Evolução das oportunidades", padrao: true, layouts: ["completo"] },
  { chave: "taxas", rotulo: "Evolução das taxas", padrao: true, layouts: ["completo"] },
  { chave: "vendas", rotulo: "Vendas realizadas (nº e valor)", padrao: true, layouts: ["completo", "mensal"] },
  { chave: "conjuntos", rotulo: "Públicos", padrao: true, layouts: ["completo", "simples"] },
  { chave: "anuncios", rotulo: "Anúncios", padrao: true, layouts: ["completo", "mensal", "simples"] },
  { chave: "google", rotulo: "Campanhas do Google", padrao: true, layouts: ["completo", "mensal", "simples"] },
  { chave: "metaGoogle", rotulo: "Meta × Google (tabela e gráficos)", padrao: true, layouts: ["completo", "mensal", "simples"] },
  { chave: "qualificacao", rotulo: "Qualificação por UTM", padrao: true, layouts: ["completo"] },
  { chave: "motivosPerda", rotulo: "Motivos de perda", padrao: false, layouts: ["completo"] },
  { chave: "acoes", rotulo: "Ações e próximos passos", padrao: true, layouts: ["completo", "mensal", "simples"] },
] as const satisfies readonly { chave: string; rotulo: string; padrao: boolean; layouts: readonly Layout[] }[];

export type SlideRelatorio = (typeof SLIDES_RELATORIO)[number]["chave"];

/** Só o que difere do padrão fica guardado (slide novo no futuro já entra no padrão dele). */
export type EscolhaSlides = Partial<Record<SlideRelatorio, boolean>>;

export function slidesValidos(v: unknown): EscolhaSlides {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const r: EscolhaSlides = {};
  for (const s of SLIDES_RELATORIO) if (typeof o[s.chave] === "boolean" && o[s.chave] !== s.padrao) r[s.chave] = o[s.chave] as boolean;
  return r;
}

export function slideLigado(escolha: EscolhaSlides | null | undefined, chave: SlideRelatorio) {
  return escolha?.[chave] ?? SLIDES_RELATORIO.find((s) => s.chave === chave)!.padrao;
}

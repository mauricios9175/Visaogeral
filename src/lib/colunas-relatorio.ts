// Colunas de números das tabelas do relatório (públicos, anúncios e campanhas do Google), escolhidas por empresa
// em Configurações → Empresas e relatórios. A ordem aqui é a ordem na tabela.

export const COLUNAS_RELATORIO = [
  { chave: "resultados", rotulo: "Resultados", google: "Conversões" },
  { chave: "custo", rotulo: "Custo por resultado", google: "Custo por conversão" },
  { chave: "gasto", rotulo: "Valor gasto", google: "Valor gasto" },
  { chave: "ctr", rotulo: "CTR", google: "CTR" },
  { chave: "cliques", rotulo: "Cliques no link", google: "Cliques" },
  { chave: "impressoes", rotulo: "Impressões", google: "Impressões" },
  { chave: "cpc", rotulo: "CPC", google: "CPC" },
  { chave: "cpm", rotulo: "CPM", google: "CPM" },
] as const;

export type ColunaRelatorio = (typeof COLUNAS_RELATORIO)[number]["chave"];

/** Padrão: o que o cliente usa (o nome do público/anúncio inteiro importa mais que o resto). */
export const COLUNAS_PADRAO: ColunaRelatorio[] = ["resultados", "custo", "gasto", "ctr"];

/** Só colunas válidas, na ordem da tabela; nenhuma = o padrão. */
export function colunasValidas(v: unknown): ColunaRelatorio[] {
  const lista = Array.isArray(v) ? v.map(String) : [];
  const ok = COLUNAS_RELATORIO.map((c) => c.chave).filter((c) => lista.includes(c));
  return ok.length ? ok : [...COLUNAS_PADRAO];
}

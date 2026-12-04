"use client";

import { useState } from "react";

/** Copia a tabela chave → texto (separada por tab: cola em duas colunas na planilha). */
export function CopiarTraducao({ linhas }: { linhas: string[][] }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className="rounded-lg border border-borda px-3 py-1.5 text-xs hover:border-destaque"
      onClick={() => navigator.clipboard?.writeText(linhas.map((l) => l.join("\t")).join("\n")).then(() => { setOk(true); setTimeout(() => setOk(false), 2000); }, () => null)}>
      {ok ? "✓ Copiado" : "Copiar tabela para a planilha"}
    </button>
  );
}

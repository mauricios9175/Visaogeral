"use client";

import { useState } from "react";

export function CopiarSql({ sql }: { sql: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="space-y-2">
      <button type="button" onClick={() => navigator.clipboard.writeText(sql).then(() => { setOk(true); setTimeout(() => setOk(false), 2000); })}
        className="rounded-lg bg-destaque px-3 py-1.5 text-xs font-semibold text-white">{ok ? "✓ Copiado" : "Copiar"}</button>
      <pre className="max-h-72 overflow-auto rounded-lg border border-borda bg-fundo p-3 text-xs">{sql}</pre>
    </div>
  );
}

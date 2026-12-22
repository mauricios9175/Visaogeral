import { Suspense } from "react";
import { connection } from "next/server";
import { listarLeads, lerEtapas, SemTabela } from "@/lib/prospeccao";
import { listarTarefas } from "@/lib/tarefas";
import { leadDoLink } from "@/lib/prospeccao-tipos";
import { Prospeccao } from "@/components/prospeccao";
import { CopiarSql } from "./copiar-sql";

// o mesmo de supabase/migrations/0022_prospeccao.sql
const SQL = `-- 0022: Prospecção (Kanban de leads do próprio gestor). As etapas ficam em configuracoes ("prospeccao_etapas").
create table if not exists prospeccao_leads (
  id               uuid primary key default gen_random_uuid(),
  nome             text not null,               -- nome do contato
  empresa          text,
  telefone         text,
  email            text,
  instagram        text,
  site             text,
  cidade           text,
  nicho            text,
  origem           text,                        -- indicação, Instagram, prospecção ativa…
  valor            numeric(12,2),               -- valor da proposta (mensal)
  etapa            text not null,               -- id da etapa
  ordem            double precision not null default 0,
  proximo_contato  date,                        -- quando falar de novo (follow-up)
  motivo_perda     text,
  cliente_id       uuid references clientes(id) on delete set null,  -- virou cliente do painel
  anotacoes        jsonb not null default '[]', -- [{id, texto, em, sistema?}]
  etapa_em         timestamptz not null default now(),  -- desde quando está nesta etapa
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);
create index if not exists prospeccao_leads_etapa on prospeccao_leads (etapa, ordem);
alter table prospeccao_leads enable row level security;
`;

export default async function PaginaProspeccao() {
  await connection();
  const cabecalho = (
    <header>
      <h1 className="text-[26px] font-extrabold tracking-tight">Prospecção</h1>
      <p className="mt-1 text-sm text-texto-3">
        Seus leads em Kanban: arraste entre as etapas, clique no card para ver o contato, as anotações e as tarefas.
        As tarefas daqui também aparecem em Tarefas, no dia marcado.
      </p>
    </header>
  );
  const dados = await Promise.all([listarLeads(), lerEtapas(), listarTarefas().catch(() => [])]).catch((e) => {
    if (e instanceof SemTabela) return null;
    throw e;
  });
  if (dados) {
    const [leads, etapas, tarefas] = dados;
    return (
      <div className="space-y-5">
        {cabecalho}
        <Suspense>
          <Prospeccao leadsIniciais={leads} etapasIniciais={etapas} tarefasIniciais={tarefas.filter((t) => leadDoLink(t.link))} />
        </Suspense>
      </div>
    );
  }
  return (
      <div className="mx-auto max-w-3xl space-y-5">
        {cabecalho}
        <section className="space-y-3 rounded-2xl border border-atencao/40 bg-atencao-bg p-4 text-sm">
          <h2 className="text-base font-bold">Falta um passo (só uma vez): criar a tabela no Supabase</h2>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Abra o Supabase do painel → <b>SQL Editor</b> → <b>New query</b>.</li>
            <li>Cole o código abaixo (botão “Copiar”) e clique em <b>Run</b>.</li>
            <li>Volte aqui e recarregue a página.</li>
          </ol>
          <CopiarSql sql={SQL} />
        </section>
      </div>
    );
}

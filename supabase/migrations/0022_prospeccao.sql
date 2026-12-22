-- 0022: Prospecção (Kanban de leads do próprio gestor). As etapas ficam em configuracoes ("prospeccao_etapas").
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

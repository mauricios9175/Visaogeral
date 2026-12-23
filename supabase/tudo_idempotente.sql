-- Todas as migrações (0001 a 0023) num script só, seguro para rodar mais de uma vez:
-- cria apenas o que estiver faltando e não apaga dados.

create extension if not exists pgcrypto;

-- 0001: base
create table if not exists clientes (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null,
  nicho             text,
  cpl_meta          numeric(12,2),
  orcamento_mensal  numeric(12,2),
  roas_meta         numeric(8,2),
  ativo             boolean not null default true,
  criado_em         timestamptz not null default now()
);

create table if not exists tokens_meta (
  id            uuid primary key default gen_random_uuid(),
  fb_user_id    text not null unique,
  nome          text,
  token         text not null,
  expira_em     timestamptz,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists contas_anuncio (
  id            text primary key,
  cliente_id    uuid references clientes(id) on delete set null,
  nome          text not null,
  moeda         text,
  fuso          text,
  status        int,
  bm_nome       text,
  origem        text not null check (origem in ('bm', 'usuario')),
  token_id      uuid references tokens_meta(id) on delete set null,
  ativa_sync    boolean not null default true,
  ultima_sync   timestamptz,
  ultimo_erro   text,
  criado_em     timestamptz not null default now()
);
create index if not exists contas_anuncio_cliente_id_idx on contas_anuncio (cliente_id);

create table if not exists metricas_diarias (
  conta_id        text not null references contas_anuncio(id) on delete cascade,
  data            date not null,
  ad_id           text not null,
  ad_nome         text,
  adset_id        text,
  adset_nome      text,
  campaign_id     text,
  campaign_nome   text,
  gasto           numeric(14,2) not null default 0,
  impressoes      bigint not null default 0,
  alcance         bigint not null default 0,
  cliques         bigint not null default 0,
  cliques_link    bigint not null default 0,
  leads           int not null default 0,
  conversas       int not null default 0,
  compras         int not null default 0,
  valor_compras   numeric(14,2) not null default 0,
  atualizado_em   timestamptz not null default now(),
  primary key (conta_id, data, ad_id)
);
create index if not exists metricas_diarias_data_idx on metricas_diarias (data);
create index if not exists metricas_diarias_conta_campanha_idx on metricas_diarias (conta_id, campaign_id);

create table if not exists sync_execucoes (
  id            bigint generated always as identity primary key,
  modo          text not null,
  iniciado_em   timestamptz not null default now(),
  finalizado_em timestamptz,
  status        text not null default 'rodando',
  contas        int default 0,
  linhas        int default 0,
  erros         text
);

-- 0002: saldo das contas
alter table contas_anuncio add column if not exists pre_paga     boolean;
alter table contas_anuncio add column if not exists saldo        numeric(14,2);
alter table contas_anuncio add column if not exists saldo_texto  text;
alter table contas_anuncio add column if not exists limite_gasto numeric(14,2);
alter table contas_anuncio add column if not exists total_gasto  numeric(14,2);
alter table contas_anuncio add column if not exists saldo_em     timestamptz;

-- 0003: resultados por tipo
alter table metricas_diarias add column if not exists resultados     numeric(14,2) not null default 0;
alter table metricas_diarias add column if not exists resultado_tipo text;
alter table metricas_diarias add column if not exists resultado_acao text;

drop view if exists vw_cliente_dia;
create view vw_cliente_dia as
select
  c.cliente_id,
  m.data,
  sum(m.gasto)          as gasto,
  sum(m.impressoes)     as impressoes,
  sum(m.alcance)        as alcance,
  sum(m.cliques)        as cliques,
  sum(m.cliques_link)   as cliques_link,
  sum(m.leads)          as leads,
  sum(m.conversas)      as conversas,
  sum(m.compras)        as compras,
  sum(m.valor_compras)  as valor_compras,
  sum(case when m.resultado_tipo = 'conversas' then m.resultados
           when m.resultado_tipo is null then m.conversas else 0 end)           as res_conversas,
  sum(case when m.resultado_tipo = 'formulario' then m.resultados else 0 end)    as res_formulario,
  sum(case when m.resultado_tipo = 'lead_site' then m.resultados
           when m.resultado_tipo is null then m.leads else 0 end)               as res_lead_site,
  sum(case when m.resultado_tipo = 'conv_personalizada' then m.resultados else 0 end) as res_conv_personalizada,
  sum(case when m.resultado_tipo = 'compras' then m.resultados else 0 end)       as res_compras,
  sum(case when m.resultado_tipo = 'cadastro' then m.resultados else 0 end)      as res_cadastro,
  sum(case when m.resultado_tipo = 'outros' then m.resultados else 0 end)        as res_outros
from metricas_diarias m
join contas_anuncio c on c.id = m.conta_id
where c.cliente_id is not null
group by c.cliente_id, m.data;

-- 0004: status de campanhas, conjuntos e anúncios
create table if not exists status_meta (
  id             text primary key,
  conta_id       text not null references contas_anuncio(id) on delete cascade,
  nivel          text not null check (nivel in ('campanha', 'conjunto', 'anuncio')),
  status         text not null,
  atualizado_em  timestamptz not null default now()
);
create index if not exists status_meta_conta_id_idx on status_meta (conta_id);

-- 0005: CRM
create table if not exists crm_conexoes (
  cliente_id              uuid primary key references clientes(id) on delete cascade,
  tipo                    text not null check (tipo in ('rd_crm', 'kommo')),
  token                   text not null,
  subdominio              text,
  pipeline_id             text,
  pipeline_nome           text,
  etapa_qualificado       text,
  etapa_qualificado_nome  text,
  etapa_qualificado_ordem int,
  ultima_sync             timestamptz,
  ultimo_erro             text,
  criado_em               timestamptz not null default now()
);

create table if not exists crm_negocios (
  id              text primary key,
  cliente_id      uuid not null references clientes(id) on delete cascade,
  pipeline_id     text,
  nome            text,
  criado_em       timestamptz not null,
  fechado_em      timestamptz,
  etapa_id        text,
  etapa_nome      text,
  etapa_ordem     int,
  ganho           boolean,
  valor           numeric(14,2) not null default 0,
  origem          text,
  campanha        text,
  atualizado_em   timestamptz not null default now()
);
create index if not exists crm_negocios_criado_idx  on crm_negocios (cliente_id, criado_em);
create index if not exists crm_negocios_fechado_idx on crm_negocios (cliente_id, fechado_em);

-- 0006: CRM com todos os funis, fontes de anúncio e campos dos negócios
alter table crm_conexoes add column if not exists fontes_anuncio text[];
alter table crm_negocios add column if not exists pipeline_nome text;
alter table crm_negocios add column if not exists responsavel   text;
alter table crm_negocios add column if not exists campos        jsonb;

-- 0007: HighLevel / Ávora
alter table crm_conexoes drop constraint if exists crm_conexoes_tipo_check;
alter table crm_conexoes add constraint crm_conexoes_tipo_check check (tipo in ('rd_crm', 'highlevel', 'kommo'));
alter table crm_conexoes add column if not exists location_id text;

-- 0008: Empresas (agências parceiras / clientes próprios) e churn de clientes.
alter table clientes add column if not exists empresa  text;
alter table clientes add column if not exists churn_em date;

-- Preenche a empresa a partir do que estava escrito no nicho.
update clientes set empresa = case
    when nicho ilike 'propuls%' then 'Propulsão'
    when nicho ilike 'vic%'     then 'Viccon'
    else 'Clientes próprios'
  end
where empresa is null;

-- Limpa o nicho que só repetia a empresa ("Propulsão - Planejados" → "Planejados"; "Viccon" → vazio).
update clientes set nicho = nullif(trim(substring(nicho from position('-' in nicho) + 1)), '')
where nicho ilike 'propuls%-%';
update clientes set nicho = null where nicho ilike 'viccon' or nicho ilike 'vicon';

-- Clientes já desativados contam como churn a partir de hoje.
update clientes set churn_em = current_date where ativo = false and churn_em is null;

-- Segurança: só o servidor (chave secreta) acessa as tabelas.
alter table clientes          enable row level security;
alter table tokens_meta       enable row level security;
alter table contas_anuncio    enable row level security;
alter table metricas_diarias  enable row level security;
alter table sync_execucoes    enable row level security;
alter table status_meta       enable row level security;
alter table crm_conexoes      enable row level security;
alter table crm_negocios      enable row level security;
-- 0009: Google Ads (login com Google, contas diretas e de MCC, métricas diárias por campanha).

-- Logins com Google (refresh token do OAuth). Um por e-mail.
create table if not exists tokens_google (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  refresh_token text not null,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Contas de anúncio do Google Ads (id = customer id só com dígitos, ex.: 1234567890).
create table if not exists contas_google (
  id                text primary key,
  cliente_id        uuid references clientes(id) on delete set null,
  nome              text not null,
  moeda             text,
  fuso              text,
  status            text,          -- ENABLED, SUSPENDED, CANCELED…
  login_customer_id text,          -- MCC usado para acessar (ou a própria conta, se o acesso é direto)
  gerente_nome      text,          -- nome do MCC (ex.: agência) ou "Acesso direto"
  token_id          uuid references tokens_google(id) on delete set null,
  ativa_sync        boolean not null default true,
  ultima_sync       timestamptz,
  ultimo_erro       text,
  criado_em         timestamptz not null default now()
);
create index if not exists contas_google_cliente_idx on contas_google (cliente_id);

-- Métricas diárias por campanha.
create table if not exists metricas_google (
  conta_id          text not null references contas_google(id) on delete cascade,
  data              date not null,
  campaign_id       text not null,
  campaign_nome     text,
  campaign_status   text,          -- ENABLED, PAUSED, REMOVED
  canal             text,          -- SEARCH, PERFORMANCE_MAX, DISPLAY, VIDEO…
  gasto             numeric(14,2) not null default 0,
  impressoes        bigint not null default 0,
  cliques           bigint not null default 0,
  conversoes        numeric(14,2) not null default 0,
  valor_conversoes  numeric(14,2) not null default 0,
  conversoes_acao   jsonb,         -- {"Clique no WhatsApp": 3, "Formulário": 2}
  atualizado_em     timestamptz not null default now(),
  primary key (conta_id, data, campaign_id)
);
create index if not exists metricas_google_data_idx on metricas_google (data);

alter table tokens_google   enable row level security;
alter table contas_google   enable row level security;
alter table metricas_google enable row level security;
-- 0010: Painel de criativos (métricas de vídeo por anúncio/dia e dados do criativo).

alter table metricas_diarias add column if not exists video_plays    bigint not null default 0;
alter table metricas_diarias add column if not exists video_3s       bigint not null default 0; -- reproduções de 3 segundos (gancho)
alter table metricas_diarias add column if not exists video_p25      bigint not null default 0;
alter table metricas_diarias add column if not exists video_p50      bigint not null default 0;
alter table metricas_diarias add column if not exists video_p75      bigint not null default 0;
alter table metricas_diarias add column if not exists video_p100     bigint not null default 0;
alter table metricas_diarias add column if not exists video_thruplay bigint not null default 0;

-- Um registro por anúncio: miniatura, tipo e link do post. Atualizado a cada sincronização.
create table if not exists criativos_meta (
  ad_id          text primary key,
  conta_id       text not null references contas_anuncio(id) on delete cascade,
  tipo           text,   -- VIDEO, PHOTO, SHARE (carrossel/link), STATUS…
  thumbnail_url  text,
  imagem_url     text,
  video_id       text,
  titulo         text,
  texto          text,
  link           text,   -- post no Instagram ou Facebook
  atualizado_em  timestamptz not null default now()
);
create index if not exists criativos_meta_conta_idx on criativos_meta (conta_id);

alter table criativos_meta enable row level security;
-- 0011: UTMs dos negócios do CRM (primeiro toque do lead), para saber de onde vêm leads e vendas.
alter table crm_negocios add column if not exists utm_source   text;
alter table crm_negocios add column if not exists utm_medium   text;
alter table crm_negocios add column if not exists utm_campaign text;
alter table crm_negocios add column if not exists utm_content  text;
alter table crm_negocios add column if not exists utm_term     text;
alter table crm_negocios add column if not exists atribuicao   jsonb;   -- dados brutos: {"primeiro": {...}, "ultimo": {...}}
alter table crm_negocios add column if not exists utm_buscada  boolean not null default false; -- já consultou o contato no CRM
-- 0012: Ações rápidas (pausar/ativar/orçamento) com histórico, e saldo do Google pelas recargas.

-- Orçamento atual de campanhas e conjuntos do Meta (preenchido na sincronização)
alter table status_meta add column if not exists orcamento_diario numeric(14,2);
alter table status_meta add column if not exists orcamento_total  numeric(14,2);

-- Orçamento diário das campanhas do Google (na linha do dia)
alter table metricas_google add column if not exists orcamento_diario        numeric(14,2);
alter table metricas_google add column if not exists orcamento_compartilhado boolean;

-- Tudo o que foi feito pelo painel: vira o histórico de otimizações
create table if not exists acoes_log (
  id           bigint generated always as identity primary key,
  criado_em    timestamptz not null default now(),
  plataforma   text not null check (plataforma in ('meta', 'google')),
  cliente_id   uuid references clientes(id) on delete set null,
  conta_id     text,
  nivel        text,          -- campanha, conjunto, anuncio
  objeto_id    text not null,
  objeto_nome  text,
  acao         text not null, -- pausar, ativar, orcamento
  antes        text,
  depois       text,
  ok           boolean not null,
  erro         text
);
create index if not exists acoes_log_cliente_idx on acoes_log (cliente_id, criado_em desc);

-- Google pré-pago: a API não informa o saldo, então ele é calculado pelas recargas registradas
create table if not exists recargas_google (
  id         bigint generated always as identity primary key,
  conta_id   text not null references contas_google(id) on delete cascade,
  data       date not null,
  valor      numeric(14,2) not null,
  tipo       text not null default 'recarga' check (tipo in ('recarga', 'saldo')), -- saldo = "o saldo era X nesta data"
  criado_em  timestamptz not null default now()
);
create index if not exists recargas_google_conta_idx on recargas_google (conta_id, data);

-- Orçamento da conta do Google (limite de gastos), quando configurado
alter table contas_google add column if not exists limite_conta  numeric(14,2);
alter table contas_google add column if not exists gasto_limite  numeric(14,2);

alter table acoes_log       enable row level security;
alter table recargas_google enable row level security;
-- 0013: Modelos de campanha (montar campanha, conjunto e anúncios a partir de um modelo pronto).

create table if not exists modelos (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null,
  plataforma     text not null default 'meta' check (plataforma in ('meta', 'google')),
  objetivo       text not null,          -- meta: formulario, mensagens, site · google: pesquisa
  config         jsonb not null default '{}'::jsonb,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);

-- Últimas escolhas de cada cliente (página, Instagram, formulário, pixel, cidades), para já vir preenchido
alter table clientes add column if not exists padroes_meta jsonb;

alter table modelos enable row level security;
-- 0014: Qual campo do CRM corresponde a cada UTM (cada cliente nomeia de um jeito: "Campanha", "Criativo", "Público"…).
alter table crm_conexoes add column if not exists mapa_utm jsonb;  -- {"campaign": "Campanha", "content": "Criativo", …}
-- 0015: Histórico mensal de cada cliente (o que antes ficava na planilha) e etapa de propostas no CRM.
-- Cada mês é gravado uma vez e fica salvo: o painel só recalcula o mês atual e o anterior.

create table if not exists historico_mensal (
  cliente_id         uuid not null references clientes(id) on delete cascade,
  mes                date not null,                     -- 1º dia do mês
  gasto_meta         numeric(14,2) not null default 0,
  gasto_google       numeric(14,2) not null default 0,
  resultados_meta    numeric(12,2) not null default 0,  -- resultados das plataformas (leads, conversas…)
  resultados_google  numeric(12,2) not null default 0,
  crm                boolean not null default false,    -- os números abaixo vieram do CRM?
  leads              integer,
  interessados       integer,
  propostas          integer,
  vendas             integer,
  faturamento        numeric(14,2),
  ajustes            jsonb,                             -- valores corrigidos à mão: {"leads": 98, "vendas": 3}
  observacao         text,
  atualizado_em      timestamptz not null default now(),
  primary key (cliente_id, mes)
);
alter table historico_mensal enable row level security;

-- Segunda etapa do funil (Propostas, Projetos, Agendamentos…) e como cada cliente chama as etapas
alter table crm_conexoes add column if not exists etapa_proposta        text;
alter table crm_conexoes add column if not exists etapa_proposta_nome   text;
alter table crm_conexoes add column if not exists etapa_proposta_ordem  int;
alter table crm_conexoes add column if not exists pipeline_proposta_id  text;
alter table crm_conexoes add column if not exists rotulos               jsonb;  -- {"interessados": "Qualificados", "propostas": "Projetos"}
-- 0016: Relatório no Google Slides (modelo da Propulsão copiado e preenchido pelo painel).

-- Configurações gerais do painel (ex.: qual apresentação do Drive é o modelo do relatório)
create table if not exists configuracoes (
  chave          text primary key,
  valor          jsonb not null,
  atualizado_em  timestamptz not null default now()
);

-- Relatórios gerados (para achar de novo o link)
create table if not exists relatorios_gerados (
  id          bigint generated always as identity primary key,
  cliente_id  uuid references clientes(id) on delete cascade,
  periodo     text,
  link        text not null,
  criado_em   timestamptz not null default now()
);
create index if not exists relatorios_gerados_cliente_idx on relatorios_gerados (cliente_id, criado_em desc);

alter table configuracoes      enable row level security;
alter table relatorios_gerados enable row level security;
-- 0017: Pasta do Google Drive de cada cliente, onde os relatórios são salvos ({"id": "...", "nome": "Relatórios Midas"}).
alter table clientes add column if not exists pasta_drive jsonb;
-- 0018: Funil do relatório montado por cliente (passos com as etapas do CRM que contam em cada um).
-- {"soAnuncio": true, "leads": "Leads", "vendas": "Vendas", "passos": [{"nome": "Interessados", "etapas": ["id1"]}, …]}
alter table crm_conexoes    add column if not exists funil  jsonb;
-- Valores de cada passo no mês: [{"nome": "Interessados", "valor": 8}, {"nome": "Propostas", "valor": 6}]
alter table historico_mensal add column if not exists passos jsonb;
-- 0019: Valor das propostas no histórico: soma do valor de todas as oportunidades do funil do cliente no mês.
alter table historico_mensal add column if not exists valor_propostas numeric(14,2);
-- 0020: Motivo de perda de cada negócio do CRM (Ávora: motivo de perda da oportunidade; RD: motivo de perda).
alter table crm_negocios add column if not exists motivo_perda text;
-- 0021: Notificações no celular (push): aparelhos inscritos e avisos já enviados (para não repetir).
create table if not exists push_inscricoes (
  endpoint   text primary key,
  chaves     jsonb not null,          -- {p256dh, auth} da inscrição do navegador
  aparelho   text,
  criado_em  timestamptz not null default now()
);
create table if not exists push_enviados (
  chave       text primary key,       -- alerta + dia: o mesmo alerta não é enviado de novo no mesmo dia
  enviado_em  timestamptz not null default now()
);
alter table push_inscricoes enable row level security;
alter table push_enviados   enable row level security;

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

-- 0023: Prospecção: o lead tem status (em aberto, ganho, perdido) e continua na etapa onde ganhou ou perdeu,
-- para saber em que etapa cada lead foi perdido.
alter table prospeccao_leads add column if not exists status    text not null default 'aberto';
alter table prospeccao_leads add column if not exists status_em timestamptz;
-- leads que estavam em etapas do tipo "ganho"/"perdido" (modelo antigo) passam a ter esse status
update prospeccao_leads l set status = e.valor->>'tipo', status_em = l.etapa_em
from (select jsonb_array_elements(valor) as valor from configuracoes where chave = 'prospeccao_etapas') e
where l.status = 'aberto' and e.valor->>'id' = l.etapa and e.valor->>'tipo' in ('ganho', 'perdido');
update prospeccao_leads set status = case etapa when 'fechado' then 'ganho' else 'perdido' end, status_em = etapa_em
where status = 'aberto' and etapa in ('fechado', 'perdido')
  and not exists (select 1 from configuracoes where chave = 'prospeccao_etapas');

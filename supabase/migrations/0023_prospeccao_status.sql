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

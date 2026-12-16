import Link from "next/link";
import { Ordenavel } from "@/components/ordenavel";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { dinheiro, inteiro, pct, quandoFoi } from "@/lib/formato";
import { chavePasso, conferirMes, funilDoCliente, lerHistorico, mesDe, nomeMes, nomesDosPassos, somarMeses, type MesConsolidado } from "@/lib/historico";
import type { FunilCliente } from "@/lib/funil";
import { configRelatorio, linkApresentacao, ORDEM_QUALIFICACAO, TITULO_QUALIFICACAO } from "@/lib/relatorio-slides";
import { chaveEmpresa, LAYOUTS, listarEmpresas } from "@/lib/empresas";
import { slideLigado } from "@/lib/slides-relatorio";
import { EMPRESA_PADRAO } from "@/lib/db";
import { DIMENSOES_UTM, detalheDosMeses, type DetalheMes, type NumerosPlataforma, type Situacao } from "@/lib/consultas";
import { SituacaoLeads } from "@/components/situacao";
import { hojeISO } from "@/lib/datas";
import { Aviso, Voltar } from "@/components/ui";
import { BotaoEnviar } from "@/components/botao";
import { EscolherPasta } from "@/components/escolher-pasta";
import { BuscarHistorico } from "@/components/buscar-historico";
import { salvarInicio, atualizarMesesRecentes, criarModeloRelatorio, gerarRelatorioSlides, salvarAjusteMes } from "../../../../acoes-historico";

export const maxDuration = 300;

const campo = "rounded-lg border border-borda bg-fundo px-2 py-1.5 text-sm outline-none focus:border-destaque";
const botao = "rounded-lg border border-borda bg-superficie px-3 py-1.5 text-sm hover:border-destaque";
const botaoPrimario = "rounded-lg bg-destaque px-3 py-1.5 text-sm font-medium text-white";

const taxa = (v: number | null) => pct(v == null ? null : v * 100);

export default async function Historico({ params, searchParams }: PageProps<"/clientes/[id]/historico">) {
  const { id } = await params;
  const { msg, ano, conferir } = (await searchParams) as { msg?: string; ano?: string; conferir?: string };
  const [{ data: cliente }, { meses, erro, inicio, escondidos, gravados }, funil, { data: ultima }, config, { data: logins }, { data: gerados }] = await Promise.all([
    // pasta_drive vem do SQL 0017
    db().from("clientes").select("id, nome, empresa, pasta_drive").eq("id", id).maybeSingle()
      .then((r) => (r.error ? db().from("clientes").select("id, nome, empresa").eq("id", id).maybeSingle() : r)),
    lerHistorico(id),
    funilDoCliente(id),
    db().from("historico_mensal").select("atualizado_em").eq("cliente_id", id).order("atualizado_em", { ascending: false }).limit(1),
    configRelatorio().catch(() => null),
    db().from("tokens_google").select("id, email").order("email"),
    db().from("relatorios_gerados").select("periodo, link, criado_em").eq("cliente_id", id).order("criado_em", { ascending: false }).limit(5),
  ]);
  if (!cliente) notFound();
  const empresaDoCliente = (cliente as { empresa?: string | null }).empresa || EMPRESA_PADRAO;
  const empresas = await listarEmpresas().catch(() => []);
  const daEmpresa = empresas.find((e) => chaveEmpresa(e.nome) === chaveEmpresa(empresaDoCliente));

  const hoje = hojeISO();
  const anos = [...new Set(meses.map((m) => m.mes.slice(0, 4)))];
  const anoSel = ano && anos.includes(ano) ? ano : null;
  // padrão: últimos 12 meses; ?ano=2025 mostra o ano inteiro
  // do mais antigo (em cima) para o mais recente (embaixo)
  const visiveis = (anoSel ? meses.filter((m) => m.mes.startsWith(anoSel)) : meses.slice(0, 12)).reverse();
  const total = somarMeses(visiveis);
  // calculado na hora pelo CRM: de cada mês, abertos/perdidos de hoje e a divisão Meta × Google
  const detalhes = await detalheDosMeses(id, visiveis.map((m) => m.mes)).catch(() => new Map<string, DetalheMes>());
  const detalheTotal = somarDetalhes([...detalhes.values()]);
  // colunas dos passos: as do funil atual do cliente e as que aparecem nos meses já gravados
  const passos = [...new Set([...funil.passos.map((p) => p.nome), ...nomesDosPassos(visiveis)])];
  const temValorPropostas = visiveis.some((m) => m.valorPropostas != null);
  const temGoogle = meses.some((m) => m.gastoGoogle > 0);
  // relatório: até o dia 10 o padrão é o mês passado; depois, o mês atual
  const opcoesMes = Array.from({ length: 13 }, (_, i) => mesDe(hoje, -i));
  const mesPadrao = Number(hoje.slice(8, 10)) <= 10 ? mesDe(hoje, -1) : mesDe(hoje);

  return (
    <div className="space-y-6">
      <div>
        <Voltar href={`/clientes/${id}`}>Voltar para {cliente.nome}</Voltar>
        <h1 className="text-xl font-semibold">Histórico de {cliente.nome}</h1>
        <p className="text-sm text-texto-2">
          Um registro por mês, como a planilha: investimento (Meta + Google), funil do CRM e vendas. Cada mês fica salvo;
          o painel atualiza sozinho só o mês atual (e o anterior até o dia 10). Clique num mês para corrigir algum número.
          {ultima?.[0] && <> Última atualização {quandoFoi(ultima[0].atualizado_em)}.</>}
        </p>
      </div>
      {msg && <Aviso>{msg}</Aviso>}
      {erro && <Aviso>Rode o SQL 0015 no Supabase para usar o histórico ({erro}).</Aviso>}

      <section className="flex flex-wrap items-end gap-3 rounded-2xl border border-borda bg-superficie p-4">
        <BuscarHistorico clienteId={id} opcoes={Array.from({ length: 37 }, (_, i) => mesDe(hoje, -i))} gravados={gravados} />
        {meses.length > 0 && (
          <form action={atualizarMesesRecentes}>
            <input type="hidden" name="cliente_id" value={id} />
            <BotaoEnviar className={botao} aguardando="Atualizando…">Atualizar mês atual e anterior</BotaoEnviar>
          </form>
        )}
        <p className="basis-full text-xs text-texto-3">
          Só precisa buscar o passado uma vez. O funil ({[funil.leads, ...funil.passos.map((p) => p.nome), funil.vendas].join(" → ")})
          {funil.soAnuncio ? ", contando só os leads de anúncio," : ""} é montado na{" "}
          <Link href={`/clientes/${id}/crm#funil`} className="underline">configuração do CRM</Link>. Mudou o funil? Clique em
          “Buscar e gravar” de novo para recalcular os meses.
        </p>
      </section>

      <section id="relatorio" className="space-y-3 rounded-2xl border border-borda bg-superficie p-4">
        <h2 className="font-medium">Relatório no Google Slides</h2>
        {!config ? (
          <>
            <p className="text-sm text-texto-2">
              Primeiro passo (uma vez só): o painel cria no seu Google Drive a pasta dos relatórios e o primeiro modelo. Depois, cada relatório
              é uma cópia do modelo da empresa do cliente, já preenchida, que você edita à vontade. Mudanças de design feitas no modelo valem para os
              próximos relatórios (só não apague os textos entre {"{{ }}"}).
            </p>
            {(logins ?? []).length === 0 ? (
              <p className="text-sm text-texto-3">Conecte um login do Google em <Link href="/configuracoes#google" className="underline">Configurações</Link>.</p>
            ) : (
              <form action={criarModeloRelatorio} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="cliente_id" value={id} />
                <label className="flex flex-col gap-1 text-sm">
                  Em qual Google Drive?
                  <select name="token_id" className={campo}>
                    {(logins ?? []).map((l) => <option key={l.id} value={l.id}>{l.email}</option>)}
                  </select>
                </label>
                <BotaoEnviar className={botaoPrimario} aguardando="Criando…">Criar modelo no meu Drive</BotaoEnviar>
              </form>
            )}
          </>
        ) : (
          <>
            <EscolherPasta clienteId={id} atual={(cliente as { pasta_drive?: { id: string; nome: string } | null }).pasta_drive ?? null} />
            <form action={gerarRelatorioSlides} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="cliente_id" value={id} />
              <label className="flex flex-col gap-1 text-sm">
                Período
                <select name="mes" defaultValue={mesPadrao.slice(0, 7)} className={`${campo} capitalize`}>
                  {opcoesMes.map((m) => <option key={m} value={m.slice(0, 7)}>{nomeMes(m)}{m === mesDe(hoje) ? " (até hoje)" : ""}</option>)}
                  <option value="livre">Outro período (datas ao lado)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Modelo
                <select name="modelo" defaultValue={daEmpresa?.nome ?? ""} className={campo}>
                  {empresas.map((e) => <option key={e.nome} value={e.nome}>{e.nome} · {LAYOUTS[e.layout].nome}{e.nome === daEmpresa?.nome ? " (deste cliente)" : ""}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">De<input type="date" name="de" className={campo} /></label>
              <label className="flex flex-col gap-1 text-sm">Até<input type="date" name="ate" className={campo} /></label>
              <fieldset className="flex flex-col gap-1 text-sm">
                <legend className="mb-1">Qualificação por <span className="text-xs text-texto-3">(um slide para cada; nenhuma = sem qualificação)</span></legend>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {ORDEM_QUALIFICACAO.map((d) => (
                    <label key={d} className="flex items-center gap-1.5" title={DIMENSOES_UTM.find((x) => x.chave === d)?.dica}>
                      <input type="checkbox" name="qualificacao" value={d} defaultChecked={slideLigado(daEmpresa?.slides, "qualificacao") && (d === "utm_medium" || d === "utm_content")} />
                      {TITULO_QUALIFICACAO[d]} <span className="text-xs text-texto-3">({d})</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="flex items-center gap-2 self-center text-sm">
                <input type="checkbox" name="agrupar" defaultChecked />
                Juntar públicos e anúncios de mesmo nome
              </label>
              <label className="flex items-center gap-2 self-center text-sm">
                <input type="checkbox" name="vendas" defaultChecked={slideLigado(daEmpresa?.slides, "vendas")} />
                Slide de vendas realizadas <span className="text-xs text-texto-3">(número e valor, mês a mês)</span>
              </label>
              <label className="flex items-center gap-2 self-center text-sm">
                <input type="checkbox" name="resumo_ia" defaultChecked={slideLigado(daEmpresa?.slides, "destaques")} />
                Destaques escritos pela IA <span className="text-xs text-texto-3">(layouts Mensal e Simples)</span>
              </label>
              {temGoogle && (
                <label className="flex items-center gap-2 self-center text-sm">
                  <input type="checkbox" name="meta_google" defaultChecked={slideLigado(daEmpresa?.slides, "metaGoogle")} />
                  Slide Meta × Google <span className="text-xs text-texto-3">(leads e vendas do CRM por plataforma)</span>
                </label>
              )}
              <label className="flex items-center gap-2 self-center text-sm">
                <input type="checkbox" name="motivos_perda" defaultChecked={slideLigado(daEmpresa?.slides, "motivosPerda")} />
                Slide de motivos de perda <span className="text-xs text-texto-3">(do CRM)</span>
              </label>
              <BotaoEnviar className={botaoPrimario} aguardando="Gerando…" aviso="Leva uns 20 segundos.">Gerar relatório</BotaoEnviar>
            </form>
            <p className="text-xs text-texto-3">
              Para um período que não é um mês, escolha “Outro período” e preencha as datas. Os gráficos mostram até 6 meses do
              histórico. Slides sem dados (ex.: Google, para quem não tem) saem do relatório. Modelo no Drive de {config.email}:{" "}
              {daEmpresa?.modeloId && <><a href={linkApresentacao(daEmpresa.modeloId)} target="_blank" rel="noreferrer" className="underline">editar o modelo de {daEmpresa.nome} ↗</a>. </>}
              Layout, cores, fonte, colunas e quais slides entram ficam em{" "}
              <Link href="/configuracoes/empresas" className="underline">Configurações → Empresas e relatórios</Link>.
              Qualificação por UTM e motivos de perda aparecem no layout Completo.
            </p>
            {(gerados ?? []).length > 0 && (
              <ul className="space-y-1 text-sm">
                {(gerados ?? []).map((g) => (
                  <li key={g.link}>
                    <a href={g.link} target="_blank" rel="noreferrer" className="text-destaque underline">{g.periodo}</a>
                    <span className="text-texto-3"> · gerado {quandoFoi(g.criado_em)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {(meses.length > 0 || escondidos > 0) && (
        <>
          <div className="flex flex-wrap items-center gap-1 text-sm">
            <Link href={`/clientes/${id}/historico`} className={`rounded-md px-3 py-1 ${!anoSel ? "bg-superficie font-medium" : "text-texto-2 hover:text-texto"}`}>
              {meses.length < 12 ? "Todos os meses" : "Últimos 12 meses"}
            </Link>
            {anos.map((a) => (
              <Link key={a} href={`/clientes/${id}/historico?ano=${a}`} className={`rounded-md px-3 py-1 ${anoSel === a ? "bg-superficie font-medium" : "text-texto-2 hover:text-texto"}`}>
                {a}
              </Link>
            ))}
            {/* meses antes deste somem da tabela, dos totais e dos gráficos do relatório (continuam gravados) */}
            <form action={salvarInicio} className="ml-auto flex items-center gap-2 text-xs text-texto-2">
              <input type="hidden" name="cliente_id" value={id} />
              <label className="flex items-center gap-1.5" title="Meses antes deste não aparecem aqui nem no relatório. Nada é apagado.">
                Começar em
                <select name="inicio" defaultValue={inicio?.slice(0, 7) ?? ""} className="rounded-md border border-borda bg-fundo px-2 py-1 capitalize">
                  <option value="">todos os meses</option>
                  {[...gravados].reverse().map((m) => <option key={m} value={m.slice(0, 7)}>{nomeMes(m)}</option>)}
                </select>
              </label>
              <BotaoEnviar className="rounded-md border border-borda px-2.5 py-1 hover:border-destaque" aguardando="Salvando…">Aplicar</BotaoEnviar>
              {escondidos > 0 && <span className="text-texto-3">{escondidos} mês(es) anterior(es) escondido(s)</span>}
            </form>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-borda bg-superficie">
            <Ordenavel chave="historico" compacto="ligado" situacao={detalhes.size > 0} plataformas={detalhes.size > 0 || temGoogle}><table className="w-full min-w-[1100px] text-sm">
              <thead className="text-left text-xs text-texto-3">
                <tr className="border-b border-borda">
                  <th className="px-3 py-2 font-normal">Mês</th>
                  <th className="px-3 py-2 text-right font-normal">Investimento</th>
                  <th className="px-3 py-2 text-right font-normal">{funil.leads}</th>
                  {passos.map((p) => <th key={p} className="px-3 py-2 text-right font-normal">{p}</th>)}
                  <th className="px-3 py-2 text-right font-normal">{funil.vendas}</th>
                  <th className="px-3 py-2 text-right font-normal">Valor das vendas</th>
                  {temValorPropostas && <th className="px-3 py-2 text-right font-normal">Valor das propostas</th>}
                  {passos.map((p) => <th key={p} className="px-3 py-2 text-right font-normal">Tx. {p.toLowerCase()}</th>)}
                  <th className="px-3 py-2 text-right font-normal">Conv. em {funil.vendas.toLowerCase()}</th>
                  <th className="px-3 py-2 text-right font-normal">ROAS</th>
                  <th className="px-3 py-2 text-right font-normal">CPL</th>
                  <th className="px-3 py-2 text-right font-normal">CPL qualificado</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map((m) => <LinhaMes key={m.mes} m={m} passos={passos} temValorPropostas={temValorPropostas} temGoogle={temGoogle} detalhe={detalhes.get(m.mes)} />)}
              </tbody>
              {total && visiveis.length > 1 && (
                <tfoot className="border-t border-borda font-medium">
                  <LinhaMes m={{ ...total, mes: anoSel ? `Total ${anoSel}` : visiveis.length < 12 ? `Total (${visiveis.length} meses)` : "Total 12 meses" }} passos={passos} temValorPropostas={temValorPropostas} temGoogle={temGoogle} detalhe={detalheTotal} total />
                </tfoot>
              )}
            </table></Ordenavel>
          </div>

          <Conferir clienteId={id} meses={visiveis.map((m) => m.mes)} mes={conferir && /^\d{4}-\d{2}-01$/.test(conferir) ? conferir : null} />

          <section className="space-y-2">
            <h2 className="font-medium">Corrigir um mês</h2>
            <p className="text-sm text-texto-2">
              Deixe em branco para usar o número automático. Valores corrigidos aparecem com * na tabela e não são
              sobrescritos pela atualização automática.
            </p>
            <div className="space-y-2">
              {visiveis.map((m) => <EditarMes key={m.mes} clienteId={id} m={m} passos={passos} funil={funil} />)}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

/** Soma os meses (linha de total). */
function somarDetalhes(lista: DetalheMes[]): DetalheMes | undefined {
  if (!lista.length) return undefined;
  const sit = (xs: (Situacao | undefined)[]) => xs.reduce<Situacao>((t, x) => ({ abertos: t.abertos + (x?.abertos ?? 0), perdidos: t.perdidos + (x?.perdidos ?? 0) }), { abertos: 0, perdidos: 0 });
  const nomes = [...new Set(lista.flatMap((d) => [...d.passos.keys()]))];
  const plat = (p: "meta" | "google" | "outros"): NumerosPlataforma => ({
    leads: lista.reduce((t, d) => t + d.plataforma[p].leads, 0),
    passos: new Map(nomes.map((n) => [n, lista.reduce((t, d) => t + (d.plataforma[p].passos.get(n) ?? 0), 0)])),
    vendas: lista.reduce((t, d) => t + d.plataforma[p].vendas, 0),
    faturamento: lista.reduce((t, d) => t + d.plataforma[p].faturamento, 0),
  });
  return {
    leads: sit(lista.map((d) => d.leads)),
    passos: new Map(nomes.map((n) => [n, sit(lista.map((d) => d.passos.get(n)))])),
    plataforma: { meta: plat("meta"), google: plat("google"), outros: plat("outros") },
  };
}

/** Embaixo de um número: quanto veio do Meta e quanto do Google (só com o botão "Meta e Google" ligado). */
function PorPlataforma({ d, valor, formato = inteiro }: {
  d?: DetalheMes; valor: (n: NumerosPlataforma) => number | null; formato?: (v: number | null) => string;
}) {
  if (!d) return null;
  const outros = valor(d.plataforma.outros);
  return (
    <span className="so-plataforma whitespace-nowrap text-[11px] font-normal text-texto-3">
      Meta {formato(valor(d.plataforma.meta))} · Google {formato(valor(d.plataforma.google))}
      {outros ? <> · outros {formato(outros)}</> : null}
    </span>
  );
}

function LinhaMes({ m, passos, temValorPropostas, temGoogle, total, detalhe }: {
  m: MesConsolidado; passos: string[]; temValorPropostas: boolean; temGoogle: boolean; total?: boolean; detalhe?: DetalheMes;
}) {
  const situacao = detalhe;
  const cplDe = (gasto: number, leads: number) => (leads ? gasto / leads : null);
  const celula = "px-3 py-2 text-right tabular-nums";
  const passo = (nome: string) => m.passos.find((p) => p.nome === nome);
  const marca = (c: string) => (m.ajustado.includes(c) ? <span className="text-destaque" title="corrigido à mão">*</span> : null);
  return (
    <tr className={total ? "" : "border-b border-borda/60 last:border-0"}>
      <td className="px-3 py-2 capitalize" data-valor={total ? undefined : m.mes}>
        {total ? m.mes : nomeMes(m.mes)}
        {m.observacao && <span className="block text-xs normal-case text-texto-3">{m.observacao}</span>}
      </td>
      <td className={celula}>
        {dinheiro(m.investimento)}{marca("investimento")}
        {(temGoogle || detalhe) && !m.ajustado.includes("investimento") && (
          <span className="so-detalhe block whitespace-nowrap text-[11px] text-texto-3">Meta {dinheiro(m.gastoMeta)} · Google {dinheiro(m.gastoGoogle)}</span>
        )}
      </td>
      <td className={celula} data-valor={m.leads ?? undefined}>{inteiro(m.leads)}{marca("leads")}<SituacaoLeads s={situacao?.leads} /><PorPlataforma d={detalhe} valor={(n) => n.leads} /></td>
      {passos.map((p) => (
        <td key={p} className={celula} data-valor={passo(p)?.valor ?? undefined}>
          {inteiro(passo(p)?.valor)}{marca(chavePasso(p))}<SituacaoLeads s={situacao?.passos.get(p)} /><PorPlataforma d={detalhe} valor={(n) => n.passos.get(p) ?? 0} />
        </td>
      ))}
      <td className={celula} data-valor={m.vendas ?? undefined}>{inteiro(m.vendas)}{marca("vendas")}<PorPlataforma d={detalhe} valor={(n) => n.vendas} /></td>
      <td className={celula} data-valor={m.faturamento ?? undefined}>
        {dinheiro(m.faturamento)}{marca("faturamento")}<PorPlataforma d={detalhe} valor={(n) => n.faturamento} formato={dinheiro} />
      </td>
      {temValorPropostas && <td className={celula}>{dinheiro(m.valorPropostas)}{marca("valor_propostas")}</td>}
      {passos.map((p) => <td key={p} className={celula}>{taxa(passo(p)?.taxa ?? null)}</td>)}
      <td className={celula}>{taxa(m.conversaoVendas)}</td>
      <td className={celula}>{m.roas == null ? "—" : `${m.roas.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}x`}</td>
      <td className={celula} data-valor={m.cpl ?? undefined}>
        {dinheiro(m.cpl)}
        {detalhe && (
          <span className="so-plataforma whitespace-nowrap text-[11px] text-texto-3">
            Meta {dinheiro(cplDe(m.gastoMeta, detalhe.plataforma.meta.leads))} · Google {dinheiro(cplDe(m.gastoGoogle, detalhe.plataforma.google.leads))}
          </span>
        )}
      </td>
      <td className={celula}>{dinheiro(m.cplQualificado)}</td>
    </tr>
  );
}

function EditarMes({ clienteId, m, passos, funil }: { clienteId: string; m: MesConsolidado; passos: string[]; funil: FunilCliente }) {
  const campos: { nome: string; rotulo: string; valor: number | null }[] = [
    { nome: "investimento", rotulo: "Investimento (R$)", valor: m.investimento },
    { nome: "leads", rotulo: funil.leads, valor: m.leads },
    ...passos.map((p) => ({ nome: chavePasso(p), rotulo: p, valor: m.passos.find((x) => x.nome === p)?.valor ?? null })),
    { nome: "vendas", rotulo: funil.vendas, valor: m.vendas },
    { nome: "faturamento", rotulo: "Valor das vendas (R$)", valor: m.faturamento },
    { nome: "valor_propostas", rotulo: "Valor das propostas (R$)", valor: m.valorPropostas },
  ];
  return (
    <details className="rounded-2xl border border-borda bg-superficie">
      <summary className="cursor-pointer px-4 py-2 text-sm capitalize">
        {nomeMes(m.mes)}{m.ajustado.length > 0 && <span className="normal-case text-texto-3"> · {m.ajustado.length} valor(es) corrigido(s)</span>}
      </summary>
      <form action={salvarAjusteMes} className="space-y-3 border-t border-borda p-4">
        <input type="hidden" name="cliente_id" value={clienteId} />
        <input type="hidden" name="mes" value={m.mes} />
        <input type="hidden" name="campos" value={campos.map((c) => c.nome).join("|")} />
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {campos.map((c) => (
            <label key={c.nome} className="flex flex-col gap-1 text-sm">
              {c.rotulo}
              <input
                name={c.nome} inputMode="decimal" className={campo}
                defaultValue={m.ajustado.includes(c.nome) ? String(c.valor ?? "") : ""}
                placeholder={c.valor == null || m.ajustado.includes(c.nome) ? "automático" : `auto: ${c.valor.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}`}
              />
            </label>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-sm">
          Observação do mês <span className="text-xs text-texto-3">(opcional; aparece na tabela)</span>
          <input name="observacao" defaultValue={m.observacao ?? ""} className={campo} placeholder="Ex.: feirão, campanha pausada 10 dias…" />
        </label>
        <BotaoEnviar className={botaoPrimario}>Salvar {nomeMes(m.mes)}</BotaoEnviar>
      </form>
    </details>
  );
}

/** Lista o que entrou na conta de um mês (vendas uma a uma, leads por funil e por fonte) para comparar com o CRM. */
async function Conferir({ clienteId, meses, mes }: { clienteId: string; meses: string[]; mes: string | null }) {
  const c = mes ? await conferirMes(clienteId, mes).catch((e: unknown) => ({ erro: e instanceof Error ? e.message : String(e) })) : null;
  const dia = (iso: string | null) => (iso ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(iso)) : "—");
  const tabela = "w-full text-sm";
  const th = "px-3 py-1.5 text-left text-xs font-normal text-texto-3";
  const td = "px-3 py-1.5";
  return (
    <section id="conferir" className="space-y-3 rounded-2xl border border-borda bg-superficie p-4">
      <h2 className="font-medium">Conferir um mês com o CRM</h2>
      <form action={`/clientes/${clienteId}/historico#conferir`} className="flex flex-wrap items-end gap-2">
        <select name="conferir" defaultValue={mes ?? meses.at(-1)} className={`${campo} capitalize`}>
          {[...meses].reverse().map((m) => <option key={m} value={m}>{nomeMes(m)}</option>)}
        </select>
        <button className={botao}>Conferir</button>
        <span className="text-xs text-texto-3">Mostra cada venda contada e o que ficou de fora, com o motivo.</span>
      </form>
      {c && "erro" in c && <Aviso>Erro: {c.erro}</Aviso>}
      {c === null && mes && <p className="text-sm text-texto-3">Este cliente não tem CRM conectado.</p>}
      {c && !("erro" in c) && (
        <div className="space-y-4">
          {c.repetidos.extras > 0 && (
            <Aviso>
              {c.repetidos.nomes} nome(s) aparecem mais de uma vez entre os leads do mês ({c.repetidos.extras} lead(s) a mais).
              Pode ser lead duplicado no CRM. Ex.: {c.repetidos.exemplos.map((x) => `${x.nome} (${x.n}x)`).join(", ")}.
            </Aviso>
          )}
          <div>
            <h3 className="text-sm font-medium">
              Vendas fechadas em {nomeMes(mes!)}: {c.vendas.filter((v) => !v.motivo).length} contada(s)
              ({dinheiro(c.vendas.filter((v) => !v.motivo).reduce((t, v) => t + v.valor, 0))})
              {c.vendas.some((v) => v.motivo) && <>, {c.vendas.filter((v) => v.motivo).length} de fora</>}
            </h3>
            <p className="text-xs text-texto-3">Venda = oportunidade com status <b>ganho</b>, no mês em que foi marcada como ganha.</p>
            <div className="mt-1 overflow-x-auto">
              <Ordenavel><table className={tabela}>
                <thead><tr><th className={th}>Nome</th><th className={th}>Funil · etapa</th><th className={th}>Fonte</th><th className={`${th} text-right`}>Valor</th><th className={th}>Entrou</th><th className={th}>Ganha em</th><th className={th}>Na conta?</th></tr></thead>
                <tbody>
                  {c.vendas.map((v, i) => (
                    <tr key={i} className={`border-t border-borda/60 ${v.motivo ? "text-texto-3" : ""}`}>
                      <td className={td}>{v.nome}</td>
                      <td className={td}>{v.funil ?? "—"}{v.etapa ? ` · ${v.etapa}` : ""}</td>
                      <td className={td}>{v.fonte || "—"}</td>
                      <td className={`${td} text-right tabular-nums`}>{dinheiro(v.valor)}</td>
                      <td className={td}>{dia(v.criado)}</td>
                      <td className={td}>{dia(v.fechado)}</td>
                      <td className={td}>{v.motivo ? `não: ${v.motivo}` : "sim"}</td>
                    </tr>
                  ))}
                  {!c.vendas.length && <tr><td className={td} colSpan={7}>Nenhuma oportunidade marcada como ganha neste mês.</td></tr>}
                </tbody>
              </table></Ordenavel>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {([["Leads que entraram, por funil", c.leadsPorFunil], ["Leads que entraram, por fonte", c.leadsPorFonte], ["Vendas do mês, por funil", c.vendasPorFunil]] as const).map(([titulo, linhas]) => (
              <div key={titulo}>
                <h3 className="text-sm font-medium">{titulo} <span className="font-normal text-texto-3">({linhas.reduce((t, l) => t + l.total, 0)} no total)</span></h3>
                <Ordenavel><table className={tabela}>
                  <thead><tr><th className={th}></th><th className={`${th} text-right`}>Criados</th><th className={`${th} text-right`}>Na conta</th></tr></thead>
                  <tbody>
                    {linhas.slice(0, 15).map((l) => (
                      <tr key={l.nome} className={`border-t border-borda/60 ${l.contados ? "" : "text-texto-3"}`}>
                        <td className={td}>{l.nome}</td>
                        <td className={`${td} text-right tabular-nums`}>{inteiro(l.total)}</td>
                        <td className={`${td} text-right tabular-nums`}>{inteiro(l.contados)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></Ordenavel>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

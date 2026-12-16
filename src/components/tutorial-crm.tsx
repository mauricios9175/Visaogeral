"use client";

import { useState, type ReactNode } from "react";

// Tutorial de conexão de cada CRM, dentro da tela "Conectar CRM" (mesmo texto de docs/tutorial-crm.md).

type Tipo = "rd_crm" | "highlevel" | "kommo";

const ESCOPOS_AVORA = [
  { nome: "Ver oportunidades", codigo: "opportunities.readonly", para: "negócios, funis, etapas, ganhos/perdidos, valor, motivos de perda" },
  { nome: "Ver contatos", codigo: "contacts.readonly", para: "origem/UTM do lead e campos do contato" },
  { nome: "Ver locais", codigo: "locations.readonly", para: "dados da subconta" },
  { nome: "Ver campos personalizados", codigo: "locations/customFields.readonly", para: "nomes dos campos (Orçamento, utm…, respostas)" },
];

function Copiar({ texto, rotulo = "copiar" }: { texto: string; rotulo?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className="rounded border border-borda px-1.5 text-[11px] text-texto-2 hover:border-destaque hover:text-texto"
      onClick={() => navigator.clipboard?.writeText(texto).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }, () => null)}>
      {ok ? "✓ copiado" : rotulo}
    </button>
  );
}

const Passos = ({ children }: { children: ReactNode }) => <ol className="list-decimal space-y-1.5 pl-5">{children}</ol>;
const Dica = ({ children }: { children: ReactNode }) => <div className="space-y-1 rounded-lg bg-fundo p-3 text-xs text-texto-3">{children}</div>;

export function TutorialCrm({ atual, conectado }: { atual: Tipo; conectado: boolean }) {
  const [aba, setAba] = useState<Tipo | "geral" | "erros">(atual);
  const abas: { k: typeof aba; t: string }[] = [
    { k: "rd_crm", t: "RD Station" }, { k: "highlevel", t: "Ávora" }, { k: "kommo", t: "Kommo" },
    { k: "geral", t: "Depois de conectar" }, { k: "erros", t: "Deu erro?" },
  ];
  return (
    <details open={!conectado} className="rounded-xl border border-borda text-sm">
      <summary className="cursor-pointer px-3 py-2 text-texto-2">📘 Tutorial: como conectar cada CRM</summary>
      <div className="border-t border-borda">
        <div className="flex flex-wrap gap-1 border-b border-borda p-2" role="tablist">
          {abas.map((a) => (
            <button key={a.k} type="button" role="tab" aria-selected={aba === a.k} onClick={() => setAba(a.k)}
              className={`rounded-md px-3 py-1 text-xs ${aba === a.k ? "bg-fundo font-semibold text-texto" : "text-texto-2 hover:text-texto"}`}>
              {a.t}
            </button>
          ))}
        </div>
        <div className="space-y-3 p-3 text-texto-2">
          <p className="text-xs text-critico">⚠️ O token é uma senha: cole só aqui no painel. Nunca mande por chat, e-mail ou WhatsApp.</p>

          {aba === "rd_crm" && (
            <>
              <p>Você precisa só do <b>token</b>.</p>
              <Passos>
                <li>Entre no RD Station CRM com um usuário que <b>vê todas as negociações</b> (de preferência o administrador). Usuário que só vê as próprias = o painel também só vê essas.</li>
                <li>Clique no seu <b>nome</b> (canto superior direito) → <b>Perfil</b>.</li>
                <li>Copie o <b>Token</b>.</li>
                <li>Aqui: CRM <b>RD Station CRM</b> → cole no campo <b>Token</b> → <b>Conectar</b>.</li>
              </Passos>
              <Dica>
                <p><b>Campo “Campanha” do negócio:</b> o painel entende que é o <b>público</b> de onde o lead veio. Vira a Mídia (utm_medium) quando não há UTM; pelo nome descobre Facebook (<code>[IG]</code>, <code>[FB]</code>, Meta) ou Google (<code>Google</code>, <code>[GG]</code>).</p>
                <p><b>UTMs completas:</b> crie campos personalizados no <b>negócio</b> com <code>utm_source</code>, <code>utm_medium</code>, <code>utm_campaign</code>, <code>utm_content</code>, <code>utm_term</code> no nome. O painel lê sozinho.</p>
              </Dica>
            </>
          )}

          {aba === "highlevel" && (
            <>
              <p>Você precisa do <b>token</b> da Integração Privada e do <b>ID da subconta</b>.</p>
              <Passos>
                <li>No Ávora, dentro da subconta do cliente: <b>Configurações</b> → <b>Integrações Privado</b> → <b>Criar nova integração</b>.</li>
                <li>Dê um nome (ex.: <i>Painel</i>).</li>
                <li>
                  Em <b>Escopos</b>, marque só estes 4 (cole o código na busca para achar rápido):
                  <ul className="mt-1.5 space-y-1">
                    {ESCOPOS_AVORA.map((e) => (
                      <li key={e.codigo} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <b className="text-texto">{e.nome}</b>
                        <code className="rounded bg-fundo px-1.5 py-0.5 text-xs">{e.codigo}</code>
                        <Copiar texto={e.codigo} />
                        <span className="text-xs text-texto-3">{e.para}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs text-texto-3">Nenhum outro: o painel só lê. Sem “Ver contatos”, os negócios vêm sem a origem/UTM.</p>
                </li>
                <li><b>Criar</b> → copie o token.</li>
                <li>O <b>ID da subconta</b> está no endereço do navegador, depois de <code>/location/</code>: app.avoracrm.com.br/v2/location/<b className="text-texto">aBcD1234EfGh</b>/…</li>
                <li>Aqui: CRM <b>Ávora (HighLevel)</b> → cole o <b>Token</b> e o <b>ID da subconta</b> → <b>Conectar</b>.</li>
              </Passos>
              <Dica>
                <p><b>UTM do lead:</b> quando a oportunidade não traz a UTM, o painel usa o <b>último acesso</b> do contato. Para conferir, clique na linha da tabela “Origem por UTM” na página do cliente.</p>
              </Dica>
            </>
          )}

          {aba === "kommo" && (
            <>
              <p>Você precisa do <b>token de longa duração</b> e do <b>endereço da conta</b>.</p>
              <Passos>
                <li>Entre no Kommo como <b>administrador</b>.</li>
                <li><b>Configurações</b> → <b>Integrações</b> → <b>Criar integração</b> (canto superior direito).</li>
                <li>Marque <b>“Integração privada”</b>, dê um nome (ex.: <i>Painel</i>), deixe o acesso <b>CRM</b> marcado e salve.</li>
                <li>Abra a integração → aba <b>Chaves e escopos</b> → <b>Gerar token de longa duração</b> (escolha a <b>validade mais longa</b>) e copie.</li>
                <li>O <b>endereço da conta</b> é o do navegador, ex.: <code>minhaempresa.kommo.com</code>.</li>
                <li>Aqui: CRM <b>Kommo</b> → cole o <b>Token</b> e o <b>Endereço da conta</b> → <b>Conectar</b>.</li>
              </Passos>
              <Dica>
                <p><b>O token vence</b> na data escolhida: anote. Quando vencer, aparece erro de token. Gere outro e cole em “Atualizar e testar”.</p>
                <p><b>UTMs:</b> vêm dos campos de rastreamento do Kommo (UTM_SOURCE, UTM_CAMPAIGN…) ou de campos com “utm” no nome.</p>
              </Dica>
            </>
          )}

          {aba === "geral" && (
            <Passos>
              <li>Ao conectar, o painel puxa sozinho os <b>últimos 6 meses</b>, aos poucos (aparece “⏳ CRM novo”).</li>
              <li><b>2. Funil e etapa de qualificação:</b> a partir de qual etapa o lead conta como qualificado (ex.: SDR + consultores → 1ª etapa do funil de consultores).</li>
              <li><b>Funil do relatório:</b> os passos que você apresenta e <b>quais funis entram</b>. CRM com duas empresas separadas por funil? Marque só os desta: os outros ficam fora de todos os números do cliente.</li>
              <li><b>3. Fontes de anúncio:</b> confira as pré-marcadas e salve (custo por lead e ROAS usam só elas).</li>
              <li><b>4. UTMs:</b> só se estiverem em campos com outro nome; normalmente o painel acha sozinho.</li>
              <li><b>Sincronizar CRM agora</b> e confira os números na página do cliente.</li>
            </Passos>
          )}

          {aba === "erros" && (
            <ul className="space-y-2">
              <li><b className="text-texto">Token inválido ou sem permissão:</b> copiado errado, vencido (Kommo) ou sem os escopos (Ávora). Gere de novo.</li>
              <li><b className="text-texto">Sem acesso a esta subconta (Ávora):</b> o ID da subconta está errado ou o token é de outra subconta.</li>
              <li><b className="text-texto">Sem permissão para ler contatos (Ávora):</b> falta “Ver contatos” (<code>contacts.readonly</code>). Edite a integração no Ávora.</li>
              <li><b className="text-texto">Números somando duas empresas:</b> em “Funil do relatório”, marque só os funis desta empresa.</li>
              <li><b className="text-texto">Tabela de UTM vazia:</b> Ávora → falta “Ver contatos”; RD → crie os campos <code>utm_…</code> no negócio. Depois, “Sincronizar CRM agora”.</li>
              <li><b className="text-texto">Anúncio estranho na tabela de UTM:</b> clique na linha para ver os leads e de onde veio cada um.</li>
              <li><b className="text-texto">Trocar o token:</b> cole o novo em “1. Conexão” → “Atualizar e testar” (campo vazio mantém o atual).</li>
            </ul>
          )}
        </div>
      </div>
    </details>
  );
}

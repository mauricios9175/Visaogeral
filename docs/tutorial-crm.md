# Como conectar o CRM de um cliente no painel

O painel **só lê** o CRM. Ele traz os negócios, a etapa em que estão, se viraram venda, o valor, a origem e as UTMs, e **não altera nada** lá.

> ⚠️ O token é uma senha. Cole direto na tela do painel e nunca mande por chat, e-mail ou WhatsApp.

---

## Passo a passo geral (vale para todos)

1. No painel, abra o cliente → **Conectar CRM** (ou **Configurar CRM**, se já tiver).
2. Em **1. Conexão**, escolha o CRM e cole o token. Siga as seções abaixo para achar o token de cada CRM.
3. Clique em **Conectar**. O painel testa na hora e, se der certo, começa a puxar os **últimos 6 meses** sozinho, aos poucos. Enquanto isso aparece "⏳ CRM novo".
4. Depois, configure as partes abaixo, na mesma tela:
   - **2. Funil e etapa de qualificação**: a partir de qual etapa o lead conta como *qualificado*. Exemplo: com funil de SDR e funil de consultores, escolha a 1ª etapa do funil de consultores.
   - **Funil do relatório e do histórico**: os passos que você apresenta ao cliente (Interessados, Propostas, Agendamentos…), quais etapas contam em cada passo e **quais funis do CRM entram**.
     - Se o CRM tem duas empresas separadas por funil, marque só os funis desta empresa. Os outros ficam fora de todos os números do cliente.
     - O histórico dos últimos 12 meses é recalculado sozinho, na próxima hora.
   - **3. Quais fontes são de anúncio?**: confira as fontes pré-marcadas (Facebook, Google, Ads…) e salve. O custo por lead e o ROAS usam só as fontes de anúncio.
   - **4. De onde vêm as UTMs?**: só se as UTMs estiverem em campos personalizados com nomes diferentes. Normalmente o painel acha sozinho.
5. Clique em **Sincronizar CRM agora** e confira os números na página do cliente.

---

## RD Station CRM

**O que você precisa:** só o **token**.

1. Entre no RD Station CRM com um usuário que **vê todas as negociações**, de preferência o administrador. Se o usuário só vê as próprias, o painel também só vai ver essas.
2. Clique no seu **nome**, no canto superior direito → **Perfil**.
3. Copie o **Token** que aparece lá.
4. No painel: CRM **RD Station CRM** → cole no campo **Token** → **Conectar**.

**Bom saber no RD:**
- **Campo "Campanha" do negócio:** o painel considera que ele guarda o **público** (conjunto de anúncios) de onde o lead veio.
  - Ele vira a **Mídia** (utm_medium) quando não há UTM.
  - Pelo nome, o painel descobre se é Facebook ou Google: `[IG]`, `[FB]` ou `Meta` contam como Facebook; `Google` ou `[GG]` contam como Google.
  - Se a Fonte do negócio estiver vazia, ele marca como "Campanha do RD (anúncio)".
- **UTMs completas:** crie campos personalizados no **negócio** com `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` e `utm_term` no nome. O painel lê sozinho.
- **Motivo de perda:** vem do motivo preenchido ao perder o negócio.

---

## Ávora (HighLevel)

**O que você precisa:** o **token** da Integração Privada e o **ID da subconta**.

1. No Ávora, dentro da subconta do cliente: **Configurações** → **Integrações Privado** → **Criar nova integração**.
2. Dê um nome (ex.: *Painel*).
3. Em **Escopos**, marque só estes 4 (digite o código na busca para achar rápido):

   | No Ávora | Código | Para quê |
   |---|---|---|
   | Ver oportunidades | `opportunities.readonly` | Negócios, funis, etapas, ganhos/perdidos, valor, motivos de perda |
   | Ver contatos | `contacts.readonly` | Origem/UTM do lead (primeiro e último acesso) e campos do contato |
   | Ver locais | `locations.readonly` | Dados da subconta |
   | Ver campos personalizados | `locations/customFields.readonly` | Nomes dos campos (Orçamento, utm_campaign, respostas do formulário…) |

   Não marque nenhum que não termine em `.readonly`.
4. Clique em **Criar** e copie o token.
5. Pegue o **ID da subconta**: ele aparece no endereço do navegador, depois de `/location/`.
   Exemplo: `app.avoracrm.com.br/v2/location/`**`aBcD1234EfGh`**`/...`
6. No painel: CRM **Ávora (HighLevel)** → cole o **Token** e o **ID da subconta** → **Conectar**.

**Bom saber no Ávora:**
- **Sem "Ver contatos":** os negócios vêm, mas **sem a origem/UTM**. A tabela de UTM fica vazia e aparece um aviso de permissão.
- **UTM do lead:** quando a oportunidade não traz a UTM, o painel usa o **último acesso** do contato, que é o anúncio que trouxe a pessoa desta vez.
  - Para conferir, clique na linha da tabela **Origem por UTM**: aparecem o primeiro e o último acesso de cada lead.
- **Motivos de perda:** a seção "Motivos de perda do Ávora" mostra se o painel consegue ler a lista.

---

## Kommo

**O que você precisa:** o **token de longa duração** e o **endereço da conta**.

1. Entre no Kommo como **administrador**.
2. **Configurações** → **Integrações** → **Criar integração** (canto superior direito).
3. Marque **"Integração privada"**, dê um nome (ex.: *Painel*), deixe o acesso **CRM** marcado e salve.
4. Abra a integração → aba **Chaves e escopos** → **Gerar token de longa duração**. Escolha a **validade mais longa** e copie.
5. O **endereço da conta** é o que aparece no navegador. Exemplo: `minhaempresa.kommo.com`.
6. No painel: CRM **Kommo** → cole o **Token** e o **Endereço da conta** → **Conectar**.

**Bom saber no Kommo:**
- **UTMs:** vêm dos campos de rastreamento do Kommo (UTM_SOURCE, UTM_CAMPAIGN…) ou de campos com "utm" no nome.
- **Etiquetas:** as tags do lead aparecem junto com os campos.
- **Token vencido:** o token de longa duração **vence** na data escolhida. Quando vencer, o painel mostra erro de token. Gere outro e cole em **Atualizar e testar**.

---

## Deu erro? Confira

| Mensagem | O que fazer |
|---|---|
| *Token inválido ou sem permissão* | Token copiado errado, vencido (Kommo) ou sem os escopos (Ávora). Gere de novo. |
| *Sem acesso a esta subconta* (Ávora) | O ID da subconta está errado ou o token é de outra subconta. |
| *Não tem permissão para ler contatos* (Ávora) | Falta o escopo **Ver contatos** (`contacts.readonly`). Edite a integração no Ávora e marque. |
| Números somando duas empresas | Em **Funil do relatório**, marque só os funis desta empresa. |
| Tabela de UTM vazia | Ávora: falta "Ver contatos". RD: crie os campos `utm_…` no negócio. Depois clique em **Sincronizar CRM agora**. |
| Anúncio antigo/estranho na tabela de UTM | Clique na linha para ver os leads e de onde veio cada um. |

Trocar o token depois: é só colar o novo em **1. Conexão** → **Atualizar e testar**. Deixar o campo vazio mantém o token atual.

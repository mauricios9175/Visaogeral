import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { Voltar } from "@/components/ui";
import { formulariosParaTraduzir } from "@/lib/respostas-formulario";
import { CopiarTraducao } from "./copiar";

export const maxDuration = 120;

// Tradução dos formulários antigos montados pelo painel: "pergunta_4" e "opcao_4_1" → o texto de verdade.
export default async function Formularios({ params, searchParams }: PageProps<"/clientes/[id]/formularios">) {
  const { id } = await params;
  const { atualizar } = (await searchParams) as { atualizar?: string };
  const { data: cliente } = await db().from("clientes").select("id, nome").eq("id", id).maybeSingle();
  if (!cliente) notFound();
  const forms = await formulariosParaTraduzir(id, atualizar === "1").catch(() => []);
  const data = (iso: string) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Voltar href={`/clientes/${id}`}>Voltar para {cliente.nome}</Voltar>
        <h1 className="text-xl font-semibold">Respostas dos formulários</h1>
        <p className="text-sm text-texto-2">
          Formulários montados pelo painel até dez/2026 mandavam as respostas como <code>pergunta_4</code> e <code>opcao_4_1</code>.
          No painel (lista de negócios e planilha do CRM) elas já aparecem traduzidas. Para a planilha do Google, use a tabela de cada formulário abaixo.
          Os formulários novos já saem com o texto.
        </p>
        <p className="mt-1 text-xs text-texto-3">
          Lidos das páginas do cliente no Meta (guardados por 6 horas) ·{" "}
          <Link href={`/clientes/${id}/formularios?atualizar=1`} className="text-destaque underline">buscar de novo agora</Link>
        </p>
      </div>

      {!forms.length && (
        <p className="rounded-2xl border border-borda bg-superficie p-4 text-sm text-texto-2">
          Nenhum formulário com respostas “opcao_…” nas páginas deste cliente. Se você sabe que tem, confira se a conta de anúncio está ligada ao cliente
          e se o acesso do Meta tem permissão de leads na página, depois clique em “buscar de novo agora”.
        </p>
      )}

      {forms.map((f) => {
        const linhas = f.perguntas.flatMap((q) => [[q.chave, q.texto], ...q.opcoes.map((o) => [o.chave, o.texto])]);
        return (
          <section key={f.id} className="space-y-3 rounded-2xl border border-borda bg-superficie p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-semibold">{f.nome}</h2>
                <p className="text-xs text-texto-3">{f.pagina} · criado em {data(f.criado)} · id {f.id}</p>
              </div>
              <CopiarTraducao linhas={linhas} />
            </div>
            <div className="space-y-3">
              {f.perguntas.map((q) => (
                <div key={q.chave} className="text-sm">
                  <div><code className="text-xs text-texto-3">{q.chave}</code> → <span className="font-medium">{q.texto}</span></div>
                  {q.opcoes.length > 0 && (
                    <ul className="ml-4 mt-1 space-y-0.5 border-l border-borda pl-3">
                      {q.opcoes.map((o) => (
                        <li key={o.chave}><code className="text-xs text-texto-3">{o.chave}</code> → {o.texto}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {forms.length > 0 && (
        <p className="text-xs text-texto-3">
          Na planilha do Google: cole a tabela copiada numa aba nova (ex.: “Tradução”, colunas A e B) e, ao lado da resposta, use{" "}
          <code>=PROCV(M2; Tradução!A:B; 2; FALSO)</code>. Ou use Editar → Localizar e substituir com cada linha.
          Atenção: formulários diferentes podem usar a mesma chave para respostas diferentes. Use a tabela do formulário daquele lead.
        </p>
      )}
    </div>
  );
}

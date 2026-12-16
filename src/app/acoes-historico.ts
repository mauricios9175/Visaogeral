"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { CAMPOS_AJUSTAVEIS, gravarHistorico, mesDe, salvarInicioHistorico } from "@/lib/historico";
import { hojeISO, somarDias } from "@/lib/datas";
import { criarModeloNoDrive, gerarRelatorio, linkApresentacao, ORDEM_QUALIFICACAO } from "@/lib/relatorio-slides";

function voltar(clienteId: string, msg: string): never {
  revalidatePath(`/clientes/${clienteId}/historico`);
  redirect(`/clientes/${clienteId}/historico?msg=${encodeURIComponent(msg)}`);
}

const numero = (v: FormDataEntryValue | null) => {
  let s = String(v ?? "").trim().replace(/^R\$\s*/, "").replace(/%$/, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return s === "" || Number.isNaN(Number(s)) ? null : Number(s);
};

/** Recalcula só o mês atual e o anterior (sem buscar o CRM inteiro de novo). */
export async function atualizarMesesRecentes(form: FormData) {
  const clienteId = String(form.get("cliente_id"));
  let msg: string;
  try {
    const hoje = hojeISO();
    const r = await gravarHistorico(clienteId, mesDe(hoje, -1), hoje);
    msg = `Mês atual e anterior atualizados.` + (r.erros.length ? ` Avisos: ${r.erros.join(" · ")}` : "");
  } catch (e) {
    msg = `Erro: ${e instanceof Error ? e.message : e}`;
  }
  voltar(clienteId, msg);
}

/** Correção manual de um mês: campo vazio volta a usar o número automático. */
export async function salvarAjusteMes(form: FormData) {
  const clienteId = String(form.get("cliente_id"));
  const mes = String(form.get("mes"));
  // campos fixos + os passos do funil ("passo:<nome>") que estavam na tela
  const nomes = [...new Set([...CAMPOS_AJUSTAVEIS, ...String(form.get("campos") ?? "").split("|").filter((c) => c.startsWith("passo:"))])];
  const ajustes = Object.fromEntries(nomes.map((c) => [c, numero(form.get(c))] as const).filter(([, v]) => v != null));
  const observacao = String(form.get("observacao") ?? "").trim() || null;
  const { error } = await db().from("historico_mensal")
    .update({ ajustes: Object.keys(ajustes).length ? ajustes : null, observacao })
    .eq("cliente_id", clienteId).eq("mes", mes);
  voltar(clienteId, error ? `Erro: ${error.message}` : "Mês salvo.");
}

/** Sobe o modelo da Propulsão para o Drive do login escolhido (uma vez só). */
export async function criarModeloRelatorio(form: FormData) {
  const clienteId = String(form.get("cliente_id"));
  let msg: string;
  try {
    const c = await criarModeloNoDrive(String(form.get("token_id")));
    msg = `Modelo criado no Drive de ${c.email}, na pasta “Relatórios · Visão Geral”: ${linkApresentacao(c.modeloId)}`;
  } catch (e) {
    msg = `Erro ao criar o modelo: ${e instanceof Error ? e.message : e}`;
  }
  voltar(clienteId, msg);
}

/** Copia o modelo e preenche com os números do período escolhido. */
export async function gerarRelatorioSlides(form: FormData) {
  const clienteId = String(form.get("cliente_id"));
  const mes = String(form.get("mes") ?? "");
  let desde = String(form.get("de") ?? "");
  let ate = String(form.get("ate") ?? "");
  if (mes !== "livre") {
    desde = `${mes}-01`;
    ate = [somarDias(mesDe(desde, 1), -1), hojeISO()].sort()[0];
  }
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(desde) || !iso.test(ate) || desde > ate) voltar(clienteId, "Escolha um período válido.");
  const escolhidas = form.getAll("qualificacao").map(String);
  const qualificacoes = ORDEM_QUALIFICACAO.filter((d) => escolhidas.includes(d));
  let msg: string;
  try {
    const modelo = String(form.get("modelo") ?? "");
    const r = await gerarRelatorio({
      clienteId, desde, ate, qualificacoes, agrupar: form.get("agrupar") === "on", motivosPerda: form.get("motivos_perda") === "on", metaGoogle: form.get("meta_google") === "on", vendas: form.get("vendas") === "on",
      ...(modelo ? { empresaModelo: modelo } : {}), resumoIA: form.get("resumo_ia") === "on",
    });
    msg = `Relatório de ${r.periodo} pronto: ${r.link}`;
  } catch (e) {
    msg = `Erro ao gerar o relatório: ${e instanceof Error ? e.message : e}`;
  }
  voltar(clienteId, msg);
}

/** Pasta do Drive onde ficam os relatórios deste cliente (escolhida no seletor do Google). */
export async function salvarPastaCliente(clienteId: string, pasta: { id: string; nome: string } | null) {
  const { error } = await db().from("clientes").update({ pasta_drive: pasta }).eq("id", clienteId);
  if (error) throw new Error(`${error.message} (rode o SQL 0017 no Supabase)`);
  revalidatePath(`/clientes/${clienteId}/historico`);
}

/** "Começar em": meses antes dele somem da tabela, dos totais e do relatório (continuam gravados). */
export async function salvarInicio(form: FormData) {
  const clienteId = String(form.get("cliente_id"));
  const mes = String(form.get("inicio") ?? "");
  const valido = /^\d{4}-\d{2}$/.test(mes) ? `${mes}-01` : null;
  await salvarInicioHistorico(clienteId, valido);
  voltar(clienteId, valido ? `Histórico e relatório agora começam em ${valido.slice(5, 7)}/${valido.slice(0, 4)}.` : "Todos os meses voltaram a aparecer.");
}

import { NextResponse, type NextRequest } from "next/server";
import {
  anotar, apagarAnotacao, criarLead, mudarStatus, salvarFiltros, excluirLead, listarLeads, lerEtapas, moverLead, mudarLead, salvarEtapas, virarCliente, SemTabela,
} from "@/lib/prospeccao";
import { criarTarefa, excluirTarefa, listarTarefas, mudarTarefa } from "@/lib/tarefas";
import { CAMPOS_LEAD, leadDoLink, linkDoLead, type Etapa, type FiltroSalvo, type MudancaLead, type Status } from "@/lib/prospeccao-tipos";

// Prospecção (protegido pelo login do painel). Respostas trazem o lead mudado (ou a lista) para a tela ficar igual ao banco.
//   POST { op: "criar", lead }                 → { lead }
//   POST { op: "mudar", id, mudanca }          → { lead }
//   POST { op: "mover", id, etapa, ordem }     → { lead }
//   POST { op: "anotar", id, texto }           → { lead }
//   POST { op: "apagarAnotacao", id, anotacaoId } → { lead }
//   POST { op: "excluir", id }                 → { ok }
//   POST { op: "virarCliente", id }            → { lead, clienteId }
//   POST { op: "status", id, status, motivo? }  → { lead }
//   POST { op: "filtros", filtros }            → { filtros }
//   POST { op: "etapas", etapas }              → { etapas }
//   POST { op: "tarefa", id, texto, data? }    → { tarefas }   (tarefas de leads, que também aparecem em Tarefas)
//   POST { op: "tarefaFeita", tarefaId, feita } / { op: "tarefaExcluir", tarefaId } → { tarefas }
async function tarefasDeLeads() {
  return (await listarTarefas()).filter((t) => leadDoLink(t.link));
}

function mudanca(m: unknown): MudancaLead {
  const o = (m ?? {}) as Record<string, unknown>;
  return Object.fromEntries(CAMPOS_LEAD.filter((c) => c in o).map((c) => [c, o[c]])) as MudancaLead;
}

export async function POST(request: NextRequest) {
  const corpo = await request.json().catch(() => ({}));
  const id = String(corpo.id ?? "");
  try {
    switch (corpo.op) {
      case "listar":
        return NextResponse.json({ leads: await listarLeads(), etapas: await lerEtapas(), tarefas: await tarefasDeLeads() });
      case "criar":
        return NextResponse.json({ lead: await criarLead({ ...mudanca(corpo.lead), etapa: String(corpo.lead?.etapa ?? "") }) });
      case "mudar":
        return NextResponse.json({ lead: await mudarLead(id, mudanca(corpo.mudanca)) });
      case "mover":
        return NextResponse.json({ lead: await moverLead(id, String(corpo.etapa ?? ""), Number(corpo.ordem)) });
      case "anotar":
        return NextResponse.json({ lead: await anotar(id, String(corpo.texto ?? "")) });
      case "apagarAnotacao":
        return NextResponse.json({ lead: await apagarAnotacao(id, String(corpo.anotacaoId ?? "")) });
      case "excluir": {
        await excluirLead(id);
        // as tarefas abertas do lead apagado também saem
        for (const t of await tarefasDeLeads()) if (leadDoLink(t.link) === id) await excluirTarefa(t.id);
        return NextResponse.json({ ok: true, tarefas: await tarefasDeLeads() });
      }
      case "virarCliente":
        return NextResponse.json(await virarCliente(id));
      case "status":
        return NextResponse.json({ lead: await mudarStatus(id, String(corpo.status) as Status, typeof corpo.motivo === "string" ? corpo.motivo : null) });
      case "filtros":
        return NextResponse.json({ filtros: await salvarFiltros((Array.isArray(corpo.filtros) ? corpo.filtros : []) as FiltroSalvo[]) });
      case "etapas":
        return NextResponse.json({ etapas: await salvarEtapas((Array.isArray(corpo.etapas) ? corpo.etapas : []) as Etapa[]) });
      case "tarefa": {
        const texto = String(corpo.texto ?? "").trim();
        if (!texto) throw new Error("Escreva a tarefa.");
        const quem = String(corpo.quem ?? "").trim();
        await criarTarefa({
          texto: quem ? `${texto} · ${quem}` : texto,
          clienteId: null, // é um lead, não um cliente do painel
          data: corpo.data ? String(corpo.data) : null,
          link: linkDoLead(id),
        });
        return NextResponse.json({ tarefas: await tarefasDeLeads() });
      }
      case "tarefaFeita":
        await mudarTarefa(String(corpo.tarefaId), { feita: !!corpo.feita });
        return NextResponse.json({ tarefas: await tarefasDeLeads() });
      case "tarefaExcluir":
        await excluirTarefa(String(corpo.tarefaId));
        return NextResponse.json({ tarefas: await tarefasDeLeads() });
      default:
        return NextResponse.json({ erro: "op inválida" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof SemTabela) return NextResponse.json({ erro: "Falta criar a tabela da Prospecção no Supabase (veja o aviso no topo da tela)." }, { status: 400 });
    return NextResponse.json({ erro: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { DIMENSOES_UTM, leadsDaUtm, type DimensaoUtm } from "@/lib/consultas";

// Leads de uma linha da tabela "Origem por UTM" (protegido pelo login do painel).
// GET ?cliente=&de=&ate=&dim=utm_content&nome=…[&utmc=…][&utmf=…] → { leads }
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const cliente = q.get("cliente") ?? "", de = q.get("de") ?? "", ate = q.get("ate") ?? "";
  const dim = q.get("dim") as DimensaoUtm;
  if (!/^[0-9a-f-]{36}$/.test(cliente) || !/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate) || !DIMENSOES_UTM.some((d) => d.chave === dim)) {
    return NextResponse.json({ erro: "Parâmetros inválidos" }, { status: 400 });
  }
  try {
    const leads = await leadsDaUtm(cliente, { desde: de, ate }, dim, q.get("nome") ?? "", { campanhas: q.getAll("utmc"), funis: q.getAll("utmf") });
    return NextResponse.json({ leads: leads ?? [] });
  } catch (e) {
    return NextResponse.json({ erro: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

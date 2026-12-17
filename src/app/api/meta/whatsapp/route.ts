import { NextResponse, type NextRequest } from "next/server";
import { db, type ContaAnuncio } from "@/lib/db";
import { numerosWhatsapp } from "@/lib/meta-montar";
import { tokenDaConta } from "@/lib/sync";

// Números de WhatsApp da página (e da BM da conta), para a montagem: GET ?conta=act_…&pagina=… → { numeros }
export async function GET(request: NextRequest) {
  const conta = request.nextUrl.searchParams.get("conta") ?? "";
  const pagina = request.nextUrl.searchParams.get("pagina") ?? "";
  const { data } = await db().from("contas_anuncio").select("*").eq("id", conta).maybeSingle();
  const token = data ? await tokenDaConta(data as ContaAnuncio) : undefined;
  if (!token || !/^\d+$/.test(pagina)) return NextResponse.json({ numeros: [] });
  return NextResponse.json({ numeros: await numerosWhatsapp(conta, pagina, token).catch(() => []) });
}

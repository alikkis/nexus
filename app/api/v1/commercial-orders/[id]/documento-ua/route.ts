/**
 * GET /api/v1/commercial-orders/[id]/documento-ua?tipo=rakhunok|nakladna|akt&data=AAAA-MM-DD
 *
 * Fatura, nota de entrega e ato ucranianos do pedido, em PDF. Só para
 * organização da Ucrânia. Nada é gravado: o documento é derivado do pedido, e o
 * número é o do pedido.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { logoDaCamada } from "@/lib/branding/logo";
import { marcaDaOrganizacaoDeSettings } from "@/lib/branding/organizacao";
import { baixarLogoDaUrl } from "@/lib/comercial/emitente-pdf";
import { idsDoLote } from "@/lib/comercial/ids-do-lote";
import { montarPedidosPdf } from "@/lib/comercial/montar-pedidos";
import { diaDeHojeNoFuso } from "@/lib/contacts/carteira-leitura";
import { enderecoEmLinha } from "@/lib/contacts/endereco-em-linha";
import { lerRegiao } from "@/lib/regiao/regiao";
import { createClient } from "@/lib/supabase/server";
import {
  conteudoDoDocumento,
  renderDocumentoUa,
  TIPOS_DE_DOCUMENTO_UA,
} from "@/lib/ucrania/documento-pdf";
import { lerDocumentosUa, PAIS_UA } from "@/lib/ucrania/requisitos";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  tipo: z.enum(TIPOS_DE_DOCUMENTO_UA),
  data: z.iso.date().optional(),
});

interface LinhaDaOrganizacao {
  legal_name: string;
  cnpj: string | null;
  phone: string | null;
  logradouro: string | null;
  numero_end: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  cep: string | null;
  timezone: string | null;
  settings: unknown;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "commercial_orders" });
  if (!authz.ok) return authz.response;

  const q = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) return fail("validation_failed", "Parâmetros inválidos.", 400, { requestId });

  const ids = idsDoLote((await params).id);
  if (ids.length === 0) return fail("not_found", "Pedido não encontrado.", 404, { requestId });

  const supabase = await createClient();
  const [{ data: orgRaw }, pedidos] = await Promise.all([
    supabase
      .from("organizations")
      .select(
        "legal_name, cnpj, phone, logradouro, numero_end, complemento, bairro, cidade, uf, cep, timezone, settings",
      )
      .eq("id", authz.org.orgId)
      .maybeSingle(),
    montarPedidosPdf(supabase, authz.org.orgId, ids),
  ]);
  const org = orgRaw as unknown as LinhaDaOrganizacao | null;
  const pedido = pedidos[0];
  if (!org || !pedido) return fail("not_found", "Pedido não encontrado.", 404, { requestId });

  const regiao = lerRegiao(org.settings);
  if (regiao.pais !== PAIS_UA || pedido.status === "cancelado") {
    return fail(
      "conflict",
      "Documento disponível só para organização da Ucrânia e pedido não cancelado.",
      409,
      { requestId },
    );
  }

  if (conteudoDoDocumento(pedido, q.data.tipo).linhas.length === 0) {
    return fail("conflict", "O pedido não tem item para este documento.", 409, { requestId });
  }

  // Só o logo da PRÓPRIA organização: o da instalação é de quem vende o sistema,
  // e não pode assinar a fatura de outra empresa.
  const logo =
    q.data.tipo === "rakhunok"
      ? await baixarLogoDaUrl(
          logoDaCamada(marcaDaOrganizacaoDeSettings(org.settings)?.logo_path, null),
        )
      : null;

  const buf = await renderDocumentoUa({
    tipo: q.data.tipo,
    data: q.data.data ?? diaDeHojeNoFuso(new Date(), org.timezone ?? undefined),
    pedido,
    logo,
    registroDoCliente: pedido.cliente.registro_ua ?? null,
    vendedor: {
      ...lerDocumentosUa(org.settings, org.cnpj),
      nome: org.legal_name,
      codigo: org.cnpj,
      telefone: org.phone,
      endereco: enderecoEmLinha(org) || null,
      cidade: org.cidade,
      moeda: regiao.moeda,
    },
  });

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${q.data.tipo}-${pedido.numero}.pdf"`,
      "X-Request-Id": requestId,
    },
  });
}

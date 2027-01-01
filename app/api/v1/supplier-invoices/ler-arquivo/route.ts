/**
 * POST /api/v1/supplier-invoices/ler-arquivo — a nota a partir do PDF ou da foto.
 *
 * Guarda o arquivo, lê o que der e abre um RASCUNHO para conferência. Ler mal
 * não é erro: o rascunho nasce com avisos e com o arquivo ao lado, e a pessoa
 * completa. Ordem: leitor sem IA primeiro (grátis e sem mandar o documento para
 * fora), IA só quando ele não achou linhas.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { casarProdutos, erroDaNota } from "@/lib/compras/nota-do-fornecedor";
import { apagarArquivo, arquivoDaRequisicao, guardarArquivo } from "@/lib/compras/nota-do-fornecedor-servidor";
import { logger } from "@/lib/logger";
import { moedaDaOrganizacao } from "@/lib/regiao/servidor";
import { createClient } from "@/lib/supabase/server";
import { lerNotaDoFornecedor, type NotaLida } from "@/lib/ucrania/ler-nota";
import { lerNotaComIa } from "@/lib/ucrania/ler-nota-ia";
import { totaisComPdv } from "@/lib/ucrania/pdv";
import { trechosDoPdf } from "@/lib/ucrania/trechos-do-pdf";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const SEM_LEITURA: NotaLida = lerNotaDoFornecedor([]);
const digitos = (s: string | null) => (s ?? "").replace(/\D/g, "");

export async function POST(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "supplier_invoices" });
  if (!authz.ok) return authz.response;
  const orgId = authz.org.orgId;

  const limite = await checkRateLimit(`nota-fornecedor:${orgId}`, 20, 60);
  if (!limite.allowed) {
    return fail("rate_limited", "Muitas leituras em pouco tempo. Espere um minuto e tente de novo.", 429, {
      requestId,
      headers: { "Retry-After": "60" },
    });
  }
  const arquivo = await arquivoDaRequisicao(req);
  if ("erro" in arquivo) return fail("validation_failed", arquivo.erro, arquivo.status, { requestId });

  let lida = SEM_LEITURA;
  if (arquivo.ext === "pdf") {
    try {
      lida = lerNotaDoFornecedor(await trechosDoPdf(arquivo.bytes));
    } catch (e) {
      // PDF com senha ou corrompido: guarda assim mesmo, a pessoa digita.
      logger.info("[nota-fornecedor] PDF ilegível", { organization_id: orgId, motivo: e instanceof Error ? e.message : String(e) });
    }
  }
  if (lida.linhas.length === 0) lida = (await lerNotaComIa(orgId, arquivo.bytes, arquivo.mime)) ?? lida;

  const supabase = await createClient();
  const [org, fornecedores, produtos] = await Promise.all([
    supabase.from("organizations").select("cnpj").eq("id", orgId).maybeSingle(),
    supabase.from("suppliers").select("id, nome, cnpj").eq("organization_id", orgId).eq("ativo", true).limit(2000),
    supabase.from("catalog_products").select("id, codigo, nome").eq("organization_id", orgId).eq("ativo", true).order("id").limit(5000),
  ]);
  if (org.error || fornecedores.error || produtos.error) {
    return fail("internal_error", "Erro ao ler o cadastro.", 500, { requestId });
  }

  // O código da própria empresa não é o do fornecedor: a leitura pegou o comprador.
  const proprio = digitos(org.data?.cnpj ?? null);
  if (lida.fornecedor_codigo && lida.fornecedor_codigo === proprio) {
    lida = { ...lida, fornecedor_nome: null, fornecedor_codigo: null, avisos: [...new Set([...lida.avisos, "sem_fornecedor" as const])] };
  }
  const nome = lida.fornecedor_nome?.toLowerCase();
  const fornecedor = lida.fornecedor_codigo
    ? fornecedores.data.find((f) => digitos(f.cnpj) === lida.fornecedor_codigo)
    : fornecedores.data.find((f) => nome !== undefined && f.nome.toLowerCase() === nome);

  const conferidas = fornecedor
    ? await supabase
        .from("supplier_invoice_items")
        .select("codigo, descricao, product_id, supplier_invoices!inner(supplier_id, status)")
        .eq("organization_id", orgId)
        .eq("supplier_invoices.supplier_id", fornecedor.id)
        .eq("supplier_invoices.status", "recebida")
        .not("product_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(1000)
    : null;
  const casados = casarProdutos(
    lida.linhas,
    produtos.data,
    (conferidas?.data ?? []).flatMap((c) => (c.product_id ? [{ ...c, product_id: c.product_id }] : [])),
  );

  const caminho = await guardarArquivo(orgId, arquivo);
  if (!caminho) return fail("internal_error", "Erro ao guardar o arquivo.", 500, { requestId });

  const { data: nota, error } = await supabase
    .from("supplier_invoices")
    .insert({
      organization_id: orgId,
      supplier_id: fornecedor?.id ?? null,
      fornecedor_nome: lida.fornecedor_nome ?? fornecedor?.nome ?? null,
      fornecedor_codigo: lida.fornecedor_codigo ?? fornecedor?.cnpj ?? null,
      numero: lida.numero,
      data_emissao: lida.data_emissao,
      moeda: await moedaDaOrganizacao(supabase, orgId),
      pdv_incluido: lida.pdv_incluido,
      ...totaisComPdv(lida.linhas, lida.pdv_incluido),
      origem: "arquivo",
      arquivo_path: caminho,
      arquivo_nome: arquivo.nome,
      avisos: lida.avisos,
      created_by: authz.user.id,
    })
    .select("id")
    .single();
  const erroLinhas =
    nota && lida.linhas.length > 0
      ? (
          await supabase.from("supplier_invoice_items").insert(
            lida.linhas.map((l, ordem) => ({
              ...l,
              codigo: l.codigo?.slice(0, 80) ?? null,
              descricao: l.descricao.slice(0, 500),
              unidade: l.unidade?.slice(0, 20) ?? null,
              organization_id: orgId,
              supplier_invoice_id: nota.id,
              ordem,
              product_id: casados[ordem] ?? null,
            })),
          )
        ).error
      : null;
  if (error || !nota || erroLinhas) {
    if (nota) await supabase.from("supplier_invoices").delete().eq("organization_id", orgId).eq("id", nota.id);
    await apagarArquivo(caminho);
    const conhecido = erroDaNota(error ?? {});
    if (conhecido) return fail(conhecido.codigo, conhecido.texto, conhecido.status, { requestId });
    return fail("internal_error", "Erro ao criar a nota.", 500, { requestId });
  }

  await audit({
    action: "supplier_invoice.created",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "supplier_invoice",
    resourceId: nota.id,
    requestId,
    metadata: { origem: "arquivo", itens: lida.linhas.length, avisos: lida.avisos },
  });
  return ok({ id: nota.id, itens: lida.linhas.length, avisos: lida.avisos }, { requestId, status: 201 });
}

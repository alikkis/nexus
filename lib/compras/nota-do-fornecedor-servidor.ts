import { randomUUID } from "node:crypto";

import { detectarTipoImagem, mimeDaImagem } from "@/lib/comercial/imagem";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";

import type { LinhaDaCompra } from "./nota-do-fornecedor";

type Cliente = Awaited<ReturnType<typeof createClient>>;

export const BALDE_DAS_NOTAS = "supplier-invoices";
const MAX_BYTES = 20 * 1024 * 1024;

export interface ArquivoDaNota {
  bytes: Uint8Array;
  nome: string;
  ext: string;
  mime: string;
}

/** O tipo sai dos BYTES; o que o navegador declarou não conta. */
export async function arquivoDaRequisicao(req: Request): Promise<ArquivoDaNota | { erro: string; status: number }> {
  const grande = { erro: "O arquivo passa de 20 MB.", status: 413 };
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BYTES + 1_000_000) return grande;
  const arquivo = (await req.formData().catch(() => null))?.get("file");
  if (!(arquivo instanceof File) || arquivo.size <= 0) return { erro: "Escolha o arquivo da nota.", status: 422 };
  if (arquivo.size > MAX_BYTES) return grande;
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const nome = arquivo.name.slice(0, 200) || "nota";
  if (new TextDecoder("latin1").decode(bytes.subarray(0, 5)) === "%PDF-") {
    return { bytes, nome, ext: "pdf", mime: "application/pdf" };
  }
  const imagem = detectarTipoImagem(bytes);
  if (imagem) return { bytes, nome, ext: imagem, mime: mimeDaImagem(imagem) };
  return { erro: "Envie a nota em PDF ou foto (JPG, PNG ou WebP).", status: 422 };
}

/** Guarda no bucket privado e devolve o caminho, sempre dentro da pasta da organização. */
export async function guardarArquivo(orgId: string, a: ArquivoDaNota): Promise<string | null> {
  const caminho = `${orgId}/${randomUUID()}.${a.ext}`;
  const { error } = await createAdminClient()
    .storage.from(BALDE_DAS_NOTAS)
    .upload(caminho, a.bytes, { contentType: a.mime, upsert: false });
  return error ? null : caminho;
}

export async function apagarArquivo(caminho: string): Promise<void> {
  await createAdminClient().storage.from(BALDE_DAS_NOTAS).remove([caminho]);
}

/** As linhas da compra com o que já entrou no estoque sem nota. `null` = compra inexistente nesta org. */
export async function linhasDaCompra(
  supabase: Cliente,
  orgId: string,
  compraId: string,
): Promise<(LinhaDaCompra & { produto_codigo: string; produto_nome: string; custo_unit_cents: number })[] | null> {
  const { data, error } = await supabase
    .from("purchase_order_items")
    .select("id, product_id, produto_codigo, produto_nome, quantidade, recebido_qtd, custo_unit_cents")
    .eq("organization_id", orgId)
    .eq("purchase_order_id", compraId)
    .order("created_at")
    .order("id");
  if (error || !data || data.length === 0) return null;
  const { data: cobertas, error: erroCobertas } = await supabase
    .from("supplier_invoice_items")
    .select("purchase_order_item_id, compra_qtd, supplier_invoices!inner(status)")
    .eq("organization_id", orgId)
    .eq("supplier_invoices.status", "recebida")
    .in("purchase_order_item_id", data.map((i) => i.id));
  if (erroCobertas) return null;
  return data.map((i) => ({
    ...i,
    sem_nota: Math.max(
      0,
      i.recebido_qtd -
        (cobertas ?? []).filter((c) => c.purchase_order_item_id === i.id).reduce((s, c) => s + c.compra_qtd, 0),
    ),
  }));
}

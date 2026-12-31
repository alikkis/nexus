/**
 * FILA DA MONTAGEM F2 — leitura paginada no servidor, sem corte de 200.
 *
 * Mesma regra de negócio da produção (`/app/expedicao/nova`): só entram
 * pedidos embarcáveis (`STATUS_EMBARCAVEIS`), a busca `q` é aplicada no
 * servidor ANTES do `count` e da paginação, a cidade vem do endereço/contato
 * e o endereço efetivo da entrega é resolvido pelo mesmo helper usado na rota.
 * Nenhuma rota nova de BFF: a tela usa as rotas existentes na main para criar,
 * incluir, remover e separar.
 */
import { completarComEnderecoLegado } from "@/lib/contacts/endereco-legado-mercos";
import { documentoNormalizado, vincularPorDocumento } from "@/lib/expedicao/buscar-embarcavel";
import {
  enderecoDaEntrega,
  type ContatoDaEntrega,
  type ContatosDaEntrega,
} from "@/lib/expedicao/endereco-da-entrega";
import { COLUNAS_DO_PEDIDO, type PedidoComercial } from "@/lib/schemas/pedidos";
import { STATUS_EMBARCAVEIS } from "@/lib/schemas/expedicao";
import type { createClient } from "@/lib/supabase/server";
import { logger } from "@/lib/logger";

type ClienteSupabase = Awaited<ReturnType<typeof createClient>>;

export interface FilaDeMontagem {
  erro: boolean;
  pedidos: PedidoComercial[];
  totalNaFila: number;
  pagina: number;
  limite: number;
  q: string;
  enderecoResolvido: Record<string, string | null>;
  cidadePorContato: Record<string, string>;
}

export async function carregarFilaDeMontagem({
  supabase,
  orgId,
  pagina,
  limite = 50,
  q,
}: {
  supabase: ClienteSupabase;
  orgId: string;
  pagina: number;
  limite?: number;
  q: string;
}): Promise<FilaDeMontagem> {
  const paginaSegura = Math.max(1, Math.trunc(pagina) || 1);
  const inicio = (paginaSegura - 1) * limite;
  const termo = q.trim().slice(0, 80);
  const seguro = termo.replace(/[(),%]/g, " ").trim();
  const numeroBuscado = /^\d+$/.test(seguro) ? Number(seguro) : null;

  let consulta = supabase
    .from("commercial_orders")
    .select(COLUNAS_DO_PEDIDO, { count: "exact" })
    .eq("organization_id", orgId)
    .in("status", [...STATUS_EMBARCAVEIS]);

  if (seguro !== "") {
    const campos = [`cliente_nome.ilike.%${seguro}%`, `cliente_documento.ilike.%${seguro}%`];
    if (numeroBuscado !== null) campos.push(`numero.eq.${numeroBuscado}`);
    consulta = consulta.or(campos.join(","));
  }

  const { data: embarcaveis, count: totalNaFila, error: erroFila } = await consulta
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(inicio, inicio + limite - 1);

  if (erroFila) {
    logger.error("expedicao-f2: falha ao carregar fila de montagem", {
      organization_id: orgId,
      codigo: erroFila.code ?? null,
      erro: (erroFila.message ?? "").slice(0, 300),
    });
    return {
      erro: true,
      pedidos: [],
      totalNaFila: 0,
      pagina: paginaSegura,
      limite,
      q: seguro,
      enderecoResolvido: {},
      cidadePorContato: {},
    };
  }

  const pedidos = (embarcaveis ?? []) as unknown as PedidoComercial[];
  const idsDeContato = [
    ...new Set(pedidos.map((p) => p.contact_id).filter((v): v is string => Boolean(v))),
  ];
  const documentosSemContato = [
    ...new Set(
      pedidos
        .filter((p) => !p.contact_id)
        .map((p) => documentoNormalizado(p.cliente_documento))
        .filter((doc) => doc.length === 14),
    ),
  ];

  const [{ data: contatosPorIdBrutos }, { data: contatosPorDocumentoBrutos }] = await Promise.all([
    idsDeContato.length
      ? supabase
          .from("contacts")
          .select(
            "id, cnpj, name, display_name, logradouro, numero_end, complemento, bairro, cidade, uf, cep, source_metadata",
          )
          .eq("organization_id", orgId)
          .in("id", idsDeContato)
      : Promise.resolve({ data: [] as ContatoDaEntrega[] }),
    documentosSemContato.length
      ? supabase
          .from("contacts")
          .select(
            "id, cnpj, name, display_name, logradouro, numero_end, complemento, bairro, cidade, uf, cep, source_metadata",
          )
          .eq("organization_id", orgId)
          .in("cnpj", documentosSemContato)
      : Promise.resolve({ data: [] as ContatoDaEntrega[] }),
  ]);

  const contatosPorId = ((contatosPorIdBrutos ?? []) as ContatoDaEntrega[]).map(
    completarComEnderecoLegado,
  );
  const contatosPorDocumento = ((contatosPorDocumentoBrutos ?? []) as ContatoDaEntrega[]).map(
    completarComEnderecoLegado,
  );

  const cidadePorContato: Record<string, string> = {};
  const idPorDocumento: Record<string, string> = {};

  for (const c of contatosPorId as Array<{ id: string; cidade: string | null; uf: string | null }>) {
    const texto = [c.cidade, c.uf].filter(Boolean).join("/");
    if (texto) cidadePorContato[c.id] = texto;
  }
  for (const c of contatosPorDocumento as Array<{
    id: string;
    cnpj: string | null;
    cidade: string | null;
    uf: string | null;
  }>) {
    const texto = [c.cidade, c.uf].filter(Boolean).join("/");
    if (texto) cidadePorContato[c.id] = texto;
    const doc = documentoNormalizado(c.cnpj);
    if (doc && (cidadePorContato[c.id] || !idPorDocumento[doc])) idPorDocumento[doc] = c.id;
  }

  const pedidosComContato = vincularPorDocumento(pedidos, idPorDocumento);

  const contatosDaEntrega: ContatosDaEntrega = { porId: new Map(), porDocumento: new Map() };
  for (const c of contatosPorId as ContatoDaEntrega[]) {
    if (c.id) contatosDaEntrega.porId.set(c.id, c);
  }
  for (const c of contatosPorDocumento as ContatoDaEntrega[]) {
    const doc = documentoNormalizado(c.cnpj);
    if (doc && !contatosDaEntrega.porDocumento.has(doc)) {
      contatosDaEntrega.porDocumento.set(doc, c);
    }
  }

  const enderecoResolvido: Record<string, string | null> = {};
  for (const p of pedidosComContato) {
    enderecoResolvido[p.id] = enderecoDaEntrega(p, contatosDaEntrega);
  }

  return {
    erro: false,
    pedidos: pedidosComContato,
    totalNaFila: totalNaFila ?? 0,
    pagina: paginaSegura,
    limite,
    q: seguro,
    enderecoResolvido,
    cidadePorContato,
  };
}

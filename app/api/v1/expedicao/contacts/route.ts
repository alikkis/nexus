/**
 * contacts — cadastros de Frota pelo BFF do console (P4.2-01 / migration 0407).
 * GET lista (escopo expedicao:read; query allowlist busca, limit 1..100);
 * POST cria com find_or_create por alias (expedicao:write). Tenant só da
 * sessão; corpo estrito; 409 em alias de outro cadastro; 503 fail-closed.
 */
import {
  criarCadastroRota,
  listarCadastrosRota,
} from "../../../../../lib/expedicao-bff/frota-cadastros-rotas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = listarCadastrosRota("contacts");
export const POST = criarCadastroRota("contacts");

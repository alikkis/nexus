/**
 * vehicles/:id — leitura/edição/remoção de um cadastro de Frota pelo BFF
 * (P4.2-01 / migration 0407). GET expedicao:read; PATCH expedicao:write;
 * DELETE expedicao:manage. Id de outra org/tipo/inexistente → 404 uniforme.
 */
import {
  atualizarCadastroRota,
  obterCadastroRota,
  removerCadastroRota,
} from "../../../../../../lib/expedicao-bff/frota-cadastros-rotas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = obterCadastroRota("vehicles");
export const PATCH = atualizarCadastroRota("vehicles");
export const DELETE = removerCadastroRota("vehicles");

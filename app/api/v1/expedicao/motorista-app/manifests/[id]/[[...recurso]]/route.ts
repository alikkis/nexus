/**
 * BFF do motorista (D-24/P5) — fachada fina de `/api/v1/motorista-app/manifests/[id]/[[...recurso]]`.
 * Reexporta o handler N1 existente (mesmo guard `ndm_`, envelope, idempotência
 * e audit) para o app falar somente `/api/v1/expedicao-bff/**`. Sem lógica
 * duplicada: qualquer correção mora no handler original.
 */
export const dynamic = "force-dynamic";

export { GET, POST, PATCH, PUT, DELETE } from "../../../../../motorista-app/manifests/[id]/[[...recurso]]/route";

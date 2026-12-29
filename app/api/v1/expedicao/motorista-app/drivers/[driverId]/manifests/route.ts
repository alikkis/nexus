/**
 * BFF do motorista (D-24/P5) — fachada fina de `/api/v1/motorista-app/drivers/[driverId]/manifests`.
 * Reexporta o handler N1 existente (mesmo guard `ndm_`, envelope, idempotência
 * e audit) para o app falar somente `/api/v1/expedicao-bff/**`. Sem lógica
 * duplicada: qualquer correção mora no handler original.
 */
export const dynamic = "force-dynamic";

export { GET } from "../../../../../motorista-app/drivers/[driverId]/manifests/route";

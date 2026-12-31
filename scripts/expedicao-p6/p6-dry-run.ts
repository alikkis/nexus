#!/usr/bin/env node
/* eslint-disable no-console -- CLI: imprime apenas o resumo JSON do dry-run sintetico */
/**
 * P6 (caminho minimo) — CLI de dry-run da migracao Nexus -> Fleetbase.
 *
 * Uso:
 *   pnpm exec tsx scripts/expedicao-p6/p6-dry-run.ts
 *   pnpm exec tsx scripts/expedicao-p6/p6-dry-run.ts --mapa <mapa.json> --fixture <fixture.json>
 *
 * Escopo: SOMENTE copia sintetica descartavel em diretorio temporario. Nao
 * conecta em banco, nao chama HTTP, nao escreve no repo/staging/producao.
 * Qualquer tentativa de aplicar de verdade (--aplicar/--real/...) falha
 * fechado com codigo 2. Migracao real/dado real bloqueados ate G2 PASS no
 * head exato + L1-L11.
 */
import { ErroP6, executarDryRunSintetico, FIXTURE_PADRAO, MAPA_PADRAO } from "./p6-dry-run-core";

const args = process.argv.slice(2);
const proibidos = ["--aplicar", "--real", "--executar", "--commit", "--producao"];
if (args.some((arg) => proibidos.includes(arg))) {
  console.error(
    "fail-closed: P6 dry-run aceita somente copia sintetica descartavel; migracao real bloqueada ate G2 PASS no head exato + L1-L11",
  );
  process.exit(2);
}

function valorDoArg(nome: string, padrao: string): string {
  const i = args.indexOf(nome);
  if (i >= 0 && args[i + 1]) return args[i + 1];
  return padrao;
}

try {
  const resultado = executarDryRunSintetico({
    mapaPath: valorDoArg("--mapa", MAPA_PADRAO),
    fixturePath: valorDoArg("--fixture", FIXTURE_PADRAO),
  });
  console.log(JSON.stringify(resultado));
  if (
    !resultado.idempotente ||
    resultado.divergencias.length > 0 ||
    !resultado.reconciliacao.ok ||
    !resultado.rollback.ok
  ) {
    console.error("fail-closed: dry-run com divergencias de reconciliacao");
    process.exit(2);
  }
} catch (erro) {
  const mensagem = erro instanceof ErroP6 ? erro.message : "erro_interno_no_dry_run";
  console.error(`fail-closed: ${mensagem}`);
  process.exit(2);
}

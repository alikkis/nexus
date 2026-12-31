import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export async function generateMetadata(): Promise<Metadata> {
  const user = await requireAuth();
  return { title: traduzir(marcar("Catálogo de relatórios"), normalizarIdioma(user.locale ?? null)) };
}
import { Badge } from "@/components/ui/badge";
import { marcar, traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { requireAuth } from "@/lib/auth/server";

/**
 * CATÁLOGO DE RELATÓRIOS — o mapa nominal do Mercos para o Nexus.
 *
 * O Mercos lista 22 relatórios por nome; o Nexus tem funções equivalentes
 * espalhadas em rotas. Esta página é o índice que faltava: cada nome aponta
 * para a rota que resolve, ou diz honestamente que ainda não existe.
 * Nothing here computes: é um mapa, para o time não procurar no escuro.
 */

type Estado = "ok" | "parcial" | "falta";

interface LinhaDoCatalogo {
  nome: string;
  grupo: string;
  nexus: string | null;
  estado: Estado;
  nota?: string;
}

const CATALOGO: LinhaDoCatalogo[] = [
  { nome: marcar("Resumo de vendas"), grupo: "Vendas", nexus: "/app/relatorios", estado: "ok" },
  { nome: "Vendas detalhadas", grupo: "Vendas", nexus: "/app/relatorios", estado: "ok" },
  { nome: marcar("Ranking de vendedor / Meta"), grupo: "Vendas", nexus: "/app/indicadores", estado: "parcial", nota: marcar("metas por vendedor") },
  { nome: marcar("Relatório gerencial para representada"), grupo: "Vendas", nexus: "/app/relatorios", estado: "ok" },
  { nome: "Pedidos faturados", grupo: "Faturamento", nexus: "/app/pedidos", estado: "parcial", nota: marcar("filtro por status; falta coluna faturado x não faturado") },
  { nome: "Faturamento", grupo: "Faturamento", nexus: "/app/faturamento", estado: "ok" },
  { nome: marcar("Títulos"), grupo: "Faturamento", nexus: "/app/financeiro", estado: "ok" },
  { nome: "Clientes", grupo: "Clientes", nexus: "/app/clientes", estado: "ok" },
  { nome: marcar("Situação da carteira de clientes"), grupo: "Clientes", nexus: "/app/carteira", estado: "ok" },
  { nome: marcar("Situação da carteira por vendedor"), grupo: "Clientes", nexus: "/app/carteira", estado: "parcial", nota: marcar("visão por vendedor") },
  { nome: marcar("Positivação de clientes"), grupo: "Clientes", nexus: null, estado: "falta" },
  { nome: marcar("Curva ABC de clientes"), grupo: "Clientes", nexus: "/app/relatorios", estado: "ok" },
  { nome: "Acessos e atividades do Portal", grupo: "Clientes", nexus: null, estado: "falta", nota: marcar("portal B2B fora de escopo") },
  { nome: marcar("Relatório de tarefas realizadas"), grupo: "Clientes", nexus: "/app/tarefas", estado: "parcial", nota: marcar("sem contagem por período") },
  { nome: marcar("Relatório de comissões"), grupo: marcar("Comissões"), nexus: "/app/comissoes", estado: "ok" },
  { nome: marcar("Comissões por pedido"), grupo: marcar("Comissões"), nexus: "/app/comissoes", estado: "parcial" },
  { nome: marcar("Produtos mais vendidos"), grupo: marcar("Produtos"), nexus: "/app/relatorios", estado: "ok" },
  { nome: marcar("Positivação de produtos por cliente"), grupo: "Produtos", nexus: null, estado: "falta" },
  { nome: marcar("Produtos por pedido"), grupo: marcar("Produtos"), nexus: "/app/relatorios", estado: "ok" },
  { nome: "Estoque", grupo: "Produtos", nexus: "/app/estoque", estado: "ok" },
  { nome: "E-mails enviados", grupo: "Outros", nexus: null, estado: "falta" },
  { nome: "Vendas (ANTIGO)", grupo: "Outros", nexus: "/app/relatorios", estado: "ok" },
];

const ROTULO: Record<Estado, string> = {
  ok: "Coberto",
  parcial: "Parcial",
  falta: marcar("Não existe"),
};

export default async function CatalogoDeRelatoriosPage() {
  const user = await requireAuth();
  const idioma = normalizarIdioma(user.locale ?? null);
  const cobertos = CATALOGO.filter((r) => r.estado === "ok").length;
  const parciais = CATALOGO.filter((r) => r.estado === "parcial").length;
  const faltam = CATALOGO.filter((r) => r.estado === "falta").length;

  return (
    <div className="space-y-4 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-medium text-text">{traduzir("Catálogo de relatórios", idioma)}</h1>
        <p className="text-sm text-muted-foreground">
          {traduzir("O mapa dos 22 relatórios do Mercos para as rotas equivalentes do Nexus.", idioma)}
        </p>
      </header>

      <div className="flex flex-wrap gap-2 text-sm">
        <Badge variant="success">{cobertos} {traduzir("cobertos", idioma)}</Badge>
        <Badge variant="warning">{parciais} {traduzir("parciais", idioma)}</Badge>
        <Badge variant="destructive">{faltam} {traduzir("sem equivalente", idioma)}</Badge>
      </div>

      <Card className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{traduzir("Relatório do Mercos", idioma)}</TableHead>
              <TableHead>{traduzir("Grupo", idioma)}</TableHead>
              <TableHead>{traduzir("No Nexus", idioma)}</TableHead>
              <TableHead>Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {CATALOGO.map((r) => (
              <TableRow key={r.nome}>
                <TableCell>
                  <p className="font-medium text-text">{traduzir(r.nome, idioma)}</p>
                  {r.nota && <p className="text-xs text-muted-foreground">{traduzir(r.nota, idioma)}</p>}
                </TableCell>
                <TableCell className="text-muted-foreground">{traduzir(r.grupo, idioma)}</TableCell>
                <TableCell>
                  {r.nexus ? (
                    <a className="text-accent-ink underline" href={r.nexus}>
                      {r.nexus}
                    </a>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      r.estado === "ok" ? "success" : r.estado === "parcial" ? "warning" : "destructive"
                    }
                  >
                    {traduzir(ROTULO[r.estado], idioma)}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

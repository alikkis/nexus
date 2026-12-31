"""Gera lib/pdf/fontes/liberation-sans.gerado.ts a partir dos TTF da Liberation Sans.

Uso: python3 scripts/gerar-fonte-pdf.py [pasta-com-LiberationSans-Regular.ttf-e-Bold.ttf]

Liberation Sans (Red Hat) sob SIL Open Font License 1.1: ver
lib/pdf/fontes/LICENSE-liberation-sans.txt. O arquivo é embutido inteiro e sem
modificação (o nome "Liberation" é reservado para a fonte não modificada).
"""
import base64
import glob
import io
import os
import sys

from fontTools.ttLib import TTFont

ARQUIVOS = {
    "LIBERATION_REGULAR_TTF": "LiberationSans-Regular.ttf",
    "LIBERATION_BOLD_TTF": "LiberationSans-Bold.ttf",
}
# Faixas de código medidas: ASCII + Latin-1 + Latin Extended-A + cirílico, e
# pontuação geral (aspas, travessão, reticências), moedas (₴, €) e o "№". O resto não é medido.
FAIXAS = [(0x20, 0x7E), (0xA0, 0x24F), (0x400, 0x4FF), (0x2000, 0x206F), (0x20A0, 0x20BF), (0x2116, 0x2116)]
PASTA_FONTES = os.path.join(os.path.dirname(__file__), "..", "lib", "pdf", "fontes")
SAIDA = os.path.join(PASTA_FONTES, "liberation-sans.gerado.ts")
SAIDA_LARGURAS = os.path.join(PASTA_FONTES, "larguras-liberation-sans.gerado.ts")


def main() -> None:
    raiz = sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/truetype/liberation"
    linhas = [
        "/**",
        " * GERADO por scripts/gerar-fonte-pdf.py a partir da Liberation Sans",
        " * (SIL Open Font License 1.1 — ver LICENSE-liberation-sans.txt).",
        " * Não editar à mão.",
        " *",
        " * TTF inteiro em data URL: o @react-pdf lê a fonte da própria string, sem",
        " * ler arquivo do disco (ler no caminho de render daria ENOENT em produção).",
        " */",
    ]
    for nome, arquivo in ARQUIVOS.items():
        achados = glob.glob(os.path.join(raiz, "**", arquivo), recursive=True)
        if len(achados) != 1:
            sys.exit(f"esperava um {arquivo} em {raiz}, achei {len(achados)}")
        with open(achados[0], "rb") as f:
            b64 = base64.b64encode(f.read()).decode()
        linhas.append(f'export const {nome} =\n  "data:font/ttf;base64,{b64}";')
    # Larguras medidas no próprio arquivo (hmtx), em milésimos do tamanho, como
    # a Helvetica.afm: usadas para quebrar linha como o navegador quebra.
    larguras = [
        "/**",
        " * GERADO por scripts/gerar-fonte-pdf.py a partir da Liberation Sans (hmtx).",
        " * Larguras em milésimos do tamanho, por código Unicode. Não editar à mão.",
        " */",
    ]
    for nome_tab, arquivo in [("LARGURAS_REGULAR", "LiberationSans-Regular.ttf"), ("LARGURAS_NEGRITO", "LiberationSans-Bold.ttf")]:
        caminho = glob.glob(os.path.join(raiz, "**", arquivo), recursive=True)[0]
        fonte = TTFont(caminho)
        upm = fonte["head"].unitsPerEm
        mapa = fonte.getBestCmap()
        pares = []
        for inicio, fim in FAIXAS:
            for cp in range(inicio, fim + 1):
                if cp in mapa:
                    pares.append(f"{cp}: {round(fonte['hmtx'][mapa[cp]][0] * 1000 / upm)}")
        larguras.append(f"export const {nome_tab}: Record<number, number> = {{ {', '.join(pares)} }};")
    with open(SAIDA, "w", encoding="utf-8") as f:
        f.write("\n".join(linhas) + "\n")
    with open(SAIDA_LARGURAS, "w", encoding="utf-8") as f:
        f.write("\n".join(larguras) + "\n")
    print("escrito:", os.path.normpath(SAIDA), os.path.normpath(SAIDA_LARGURAS))


if __name__ == "__main__":
    main()

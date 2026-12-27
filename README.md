# Grande Roubo na Baixada (GRB)

Jogo independente de mundo aberto ambientado na Baixada Santista, com uma recriação digital de Santos a partir de dados geográficos reais. Projeto em desenvolvimento.

[Explorar no navegador](https://hericmr.github.io/gta-santos/)

![Tela inicial](dados/capa-grb.png)

## Características

- Exploração da cidade e condução de veículos.
- Cenário construído com dados geográficos de ruas, edifícios, terreno e vegetação.
- Modo individual, multiplayer e editor de mapa.

## Tecnologias

C++ compilado para WebAssembly (Emscripten), JavaScript, HTML e CSS. Física com Jolt Physics e animações com ozz-animation.

## Executar a versão publicada localmente

```bash
git clone https://github.com/hericmr/gta-santos.git
cd gta-santos
python3 -m http.server 8080
```

Acesse http://localhost:8080. Este repositório contém o build web e os dados do cenário; as instruções para reconstruir o motor C++ a partir do código-fonte ainda precisam ser documentadas.

## Dados e créditos

Os dados de origem e seus termos estão em [osm/LEIA-ME.txt](osm/LEIA-ME.txt). Os créditos completos de personagens, modelos, texturas e bibliotecas estão no menu do jogo e nos arquivos de licenças do repositório. Alguns recursos têm licença não comercial; os termos de cada fonte continuam aplicáveis. Não há vínculo oficial com a série Grand Theft Auto.

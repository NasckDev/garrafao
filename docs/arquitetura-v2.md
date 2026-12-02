# Garrafão v2: arquitetura

Base: o plano de produto "Garrafão: plano de produto e roteiro técnico" (01/12/2026), o protótipo de design "Garrafão, NBA na cor do seu time" e o app que está no ar (`main` em `56a8079`).

Este documento é a fase 0, tarefa 1, do plano ("listar o que já existe"). Ele também fecha as decisões que faltavam para começar.

## 1. Decisões

| Tema | Decisão | Origem |
| --- | --- | --- |
| Front | Next.js com App Router, React, TypeScript estrito e Tailwind | Plano |
| API de dados | FastAPI, Pydantic, `httpx` assíncrono, `uv`, Ruff e pytest | Plano |
| Contrato | OpenAPI do FastAPI gerando tipos com `openapi-typescript`, conferido no CI | Plano |
| Banco | Um Postgres da Marketplace da Vercel, compartilhado com o painel de visitas do portfólio. Esquema `garrafao` para o "último dado bom" e, na fase 3, para os palpites. Sem Redis | Usuário, 01/12 |
| Cache | CDN da Vercel (`Cache-Control`, como no v1) + "último dado bom" no Postgres | Usuário, 01/12 |
| Métricas de uso | Script `nasck-analytics` mandando eventos para o painel do portfólio (`nasck.vercel.app/painel`). Sem PostHog | Usuário, 01/12 |
| Erros | Logs estruturados nas Functions da Vercel. Sem Sentry | Usuário, 01/12 |
| Velocidade real | Speed Insights da Vercel. Conferir na fase 0 se o plano da conta inclui | Plano, ajustado |
| Endereço | `garrafao.vercel.app`. Se estiver ocupado, `garrafao-app.vercel.app` | Usuário, 01/12 |
| Portfólio | `/projetos/garrafao` redireciona para o endereço novo. O estudo de caso continua no portfólio | Plano |
| Repositório | O mesmo `NasckDev/garrafao`, reorganizado em `web/` e `api/`. O app atual fica na tag `v1` | Proposta |
| Desenvolvedor | Tela "Quem fez" em Mais, com link para o portfólio, mais o crédito no rodapé e no "Sobre" | Usuário, 01/12 |

Não é preciso criar conta em serviço fora da Vercel. O Postgres é criado no painel da Vercel e serve também ao painel de visitas: ver `docs/painel-de-visitas.md` no repositório do portfólio.

## 2. O que já existe e onde entra

O v1 já resolve uma parte grande do plano. O trabalho da v2 é **migrar e reaproveitar**, não refazer do zero.

| Peça do v1 | Situação | Destino na v2 |
| --- | --- | --- |
| Proxy da ESPN em TypeScript (`server/`): 16 operações, lista fechada, validação, sem SSRF, timeout, limite de tamanho | Pronto e testado | Portado para Python em `api/`, com a mesma lista de operações e as mesmas regras |
| Normalizadores (`server/normalize/*`) | Prontos e testados contra respostas reais | Portados como modelos Pydantic e funções de normalização |
| 111 respostas reais gravadas (`tests/fixtures/espn`) | Prontas | Reaproveitadas sem mudança pelos testes em pytest |
| Política de cache por tipo de dado (`CACHE` em `server/ops.ts`) | Pronta | Mantida no `Cache-Control` da CDN |
| Instantâneo offline (`src/data/snapshot.json`) | Pronto | Vira o dado de reserva do service worker e da API |
| Cores e contraste dos 30 times (`src/lib/color.ts`, `src/lib/teams.ts`, testados em AA) | Prontos | Levados para `web/src/lib` sem mudança de regra |
| Formatação, dia da liga, horário a definir (`src/lib/format.ts`) | Pronta | Levada para `web/src/lib`. Fuso de Brasília fixo passa a ser o fuso do aparelho |
| Persistência com versão de esquema (`src/lib/storage.ts`) | Pronta | Versão 2 do esquema, com migração do v1 (ver seção 6) |
| Polling só com jogo ao vivo e aba visível (`src/lib/polling.ts`) | Pronto | Mantido com TanStack Query no placar |
| Telas: Jogadores, Favoritos, Ao vivo, Classificação, Eventos, Prêmios, Notícias | Prontas | Redistribuídas nas 4 abas do protótipo (seção 4) |
| Abertura animada, só na primeira visita | Pronta | Mantida, no desenho do protótipo |
| 146 testes unitários e 18 E2E com axe, de 320 a 1920 px | Prontos | Testes de servidor viram pytest. Testes de libs seguem em Vitest. E2E reescritos para a navegação nova |

O que o protótipo traz de novo e o v1 não tem: home "Hoje" com o time da casa, barra inferior, vários times do coração, enquete por jogo, "Quem é o cara?", card de compartilhar, gesto de arrastar e tema em todas as telas.

## 3. Visão geral

```
celular / navegador
   │
   ▼
garrafao.vercel.app  (um projeto na Vercel, dois serviços)
   ├─ web/   Next.js
   │    ├─ páginas renderizadas no servidor, com revalidate por rota
   │    ├─ imagens de preview e cards (next/og)
   │    ├─ PWA: manifest e service worker
   │    └─ TanStack Query só no que muda com a tela aberta (placar, enquete)
   │
   │  /api/v1/*  (o front nunca fala com a ESPN)
   ▼
   └─ api/   FastAPI
        ├─ operações fechadas, parâmetros validados pelo Pydantic
        ├─ cliente httpx com timeout e limite de tamanho, só para 3 hosts da ESPN
        ├─ normalização para modelos próprios
        ├─ Postgres (esquema garrafao): "último dado bom" quando a ESPN falha
        └─ fase 3: palpites, grupos e enquete no mesmo Postgres, apuração por cron

eventos de uso → nasck.vercel.app/api/a/collect (painel de visitas do portfólio)
   │
   ▼
site.api.espn.com · site.web.api.espn.com · sports.core.api.espn.com
```

**Dois serviços no mesmo projeto.** A documentação da Vercel mostra `services` no `vercel.json`, com `rewrites` mandando `/api/(.*)` para o serviço da API e o resto para o front. O exemplo da doc usa containers. Por isso, a primeira tarefa técnica da fase 0 é subir um preview com Next.js e FastAPI juntos.
- **Plano A:** `services` com os presets de Next.js e FastAPI.
- **Plano B:** dois projetos (`garrafao` e `garrafao-api`) e um `rewrite` de `/api/v1/*` no front. O comportamento para o usuário é o mesmo.

## 4. Telas: do protótipo ao que existe

A barra inferior do protótipo tem 4 abas: Hoje, Jogadores, Tabela e Mais. As 7 abas do v1 cabem nelas assim:

| Aba nova | Conteúdo | Vem de |
| --- | --- | --- |
| **Hoje** | Hero do time da casa com o próximo jogo dele | Novo (protótipo) |
| | Jogos de hoje com dados reais, selo "ao vivo" e horário no fuso do aparelho | Ao vivo do v1 (`scoreboard`) |
| | Enquete "Quem leva?" nos jogos que ainda não começaram | Novo (protótipo) |
| | Card do desafio "Quem é o cara?" | Novo (protótipo) |
| | Destaques da noite (melhores atuações da rodada anterior) | Novo (plano, fase 2) |
| | Atalho "Brasileiros na NBA" | Novo (plano, fase 2) |
| **Jogadores** | Palco, ficha, médias, raio-x (radar, arremesso, frente a frente) | Jogadores do v1 |
| | Busca na liga, filtro por posição e seta ou arrasto para trocar de jogador | v1 + gesto do protótipo |
| | Estrela de favorito no jogador e botão Compartilhar | v1 + card do protótipo |
| **Tabela** | Seletor com Líderes, Classificação e Prêmios | Ranking do v1, Classificação e Prêmios do v1 |
| **Mais** | Seus times | Favoritos do v1 + "seus times" do protótipo |
| | Seus jogadores | Favoritos do v1 |
| | Agenda da temporada | Eventos do v1 |
| | Notícias | Notícias do v1 |
| | Tema: claro, escuro ou automático | v1 |
| | Instalar o app | Novo (fase 1) |
| | Dados: estado da fonte e "tentar de novo" | v1 + protótipo |
| | Rever a abertura | Protótipo |
| | **Quem fez** | Novo (pedido de 01/12) |
| | Sobre: aviso de projeto independente e de medição anônima | Plano |

### Rotas

Cada tela tem link direto, condição do plano para compartilhar.

| Rota | Tela |
| --- | --- |
| `/` | Hoje |
| `/jogadores` | Jogadores, no primeiro destaque |
| `/jogador/[slug]` | Jogador. O slug é nome e id da ESPN: `shai-gilgeous-alexander-4278073` |
| `/comparar/[a]-vs-[b]` | Jogador com frente a frente aberto |
| `/jogos/[data]` | Todos os jogos do dia, com navegação por data (o "Ao vivo" do v1) |
| `/jogo/[id]` | Página do jogo: placar por quarto, líderes e box score |
| `/time/[sigla]` | Página do time: elenco, próximos jogos e posição |
| `/tabela/lideres`, `/tabela/classificacao`, `/tabela/premios/[ano]` | Tabela |
| `/mais`, `/mais/agenda`, `/mais/noticias`, `/mais/quem-fez`, `/mais/sobre` | Mais |
| `/desafio` | "Quem é o cara?" em tela cheia, que é o link do resultado colado no grupo |

Links antigos (`#/premios/2026`, `#/ao-vivo/20261124`): o hash não chega ao servidor, então um script pequeno na página inicial converte o hash para a rota nova.

### Tela "Quem fez"

Pedido do usuário: quem usa o app precisa saber quem o desenvolveu. A tela e o crédito ficam em três lugares:

1. **Mais → Quem fez** (`/mais/quem-fez`):
   - nome, uma frase sobre o projeto e um texto curto sobre a stack (o caso técnico do post);
   - botão principal "Ver meu portfólio", para `https://nasck.vercel.app`;
   - links secundários para o LinkedIn (`https://www.linkedin.com/in/alexandre-diogo-nascimento`), o GitHub (`https://github.com/NasckDev`) e o estudo de caso do Garrafão no portfólio.

   Os links são os mesmos de `src/data/site.ts` do portfólio. Os cliques entram como evento `abriu_portfolio`, para o post mostrar quantas pessoas chegaram ao portfólio pelo app.
2. **Rodapé de Mais:** "Feito por Alexandre Diogo Nascimento", com link para a mesma tela.
3. **Card de compartilhar:** a assinatura continua sendo o nome e o endereço do app, como o plano pede. O crédito fica no app, não na imagem.

Fica dentro de Mais, não como quinta aba na barra, porque a barra é a navegação diária do polegar e o plano fixa 4 abas. Se preferir um botão próprio na barra, a mudança é pequena.

## 5. API de dados (FastAPI)

### Organização

```
api/
  pyproject.toml          uv, Ruff, pytest
  app/
    main.py               FastAPI, rotas /api/v1, tratamento de erro
    espn/
      origin.py           URLs montadas no servidor (porta de server/origin.ts)
      client.py           httpx assíncrono: timeout 6 s, limite de tamanho, hosts permitidos
    models/               Pydantic: Player, Team, Game, Standings, Award, Event, News, Highlight
    normalize/            porta de server/normalize/*
    store.py              Postgres: "último dado bom" por operação e parâmetros
    ops/                  uma função por operação, com a política de cache
  tests/                  pytest contra ../tests/fixtures/espn (as mesmas 111 respostas)
```

### Operações

São as 16 do v1, com o mesmo contrato de cache, mais as novas do plano:

| Rota | Origem | Fase |
| --- | --- | --- |
| `GET /api/v1/scoreboard?date=`, `/games/{id}`, `/standings`, `/news`, `/teams`, `/teams/{id}/roster` | Mesmas do v1 | 0 |
| `GET /api/v1/players/{id}`, `/players?ids=`, `/search?q=` | Mesmas do v1 | 0 |
| `GET /api/v1/seasons/{ano}`, `/draft/{ano}`, `/events/{temporada}`, `/awards/{ano}`, `/leaders/{temporada}` | Mesmas do v1 | 0 |
| `GET /api/v1/highlights?date=` | Box scores do dia anterior, ordenados por atuação | 2 |
| `GET/POST /api/v1/polls/{gameId}` | Contagem da enquete "Quem leva?", no Postgres | 3 |
| `/api/v1/groups/*`, `/api/v1/picks/*` | Palpites entre amigos, no Postgres | 3 |

### Erros

Os erros seguem as regras do v1, que já estão testadas:
- **400** para parâmetro inválido.
- **404** quando o id não existe na origem.
- **502** genérico para qualquer falha da ESPN. O motivo vai só para o log.

### Cache e "último dado bom"

1. **CDN:** `Cache-Control` com `s-maxage` e `stale-while-revalidate`, igual ao v1. Exemplos: ao vivo 15 s / 30 s, classificação 5 min / 15 min, perfil 1 h / 1 dia. É o que segura a carga: um acesso à ESPN atende muitos visitantes.
2. **Postgres:** cada resposta boa da ESPN, já normalizada, é gravada na tabela `garrafao.last_good` (operação, parâmetros, corpo `jsonb` e data). A gravação acontece no máximo uma vez a cada 10 minutos por chave, para não escrever a cada requisição. Quando a ESPN falha, a API devolve essa cópia com o cabeçalho `X-Garrafao-Stale: <data>`, e o front mostra "dados de <data>". Esse é o critério de pronto da fase 0.

Os TTLs do plano para o Redis (ao vivo 15 a 30 s, classificação 10 min, perfil 24 h) ficam cobertos pela CDN, que já usa esses tempos ou menores.

## 6. Front (Next.js)

### Estrutura

```
web/
  app/                    rotas da seção 4 (Server Components por padrão)
    opengraph-image.tsx   preview por rota (fase 2)
  src/
    api/schema.ts         gerado do OpenAPI (não editar)
    api/client.ts         fetch tipado para o servidor e o cliente
    lib/                  color, teams, format, storage, polling (vindos do v1)
    features/             hoje, jogadores, tabela, mais, desafio, compartilhar
    components/           dock, sheet, stage, chip, card, estados (carregando, vazio, erro)
  public/                 manifest, ícones, página offline
```

### Tema

- A página veste a cor do time:
  - em Jogadores, a do time do jogador;
  - nas outras telas, a do primeiro time do coração;
  - sem time escolhido, o laranja da bola (`HOUSE` do protótipo).
- A regra de contraste do v1 continua: texto em 4,5:1 e gráficos em 3:1 nos 30 times, nos temas claro e escuro.
- As cores são variáveis CSS calculadas em tempo de execução. O Tailwind cuida do layout e usa essas variáveis.

### Dados no servidor

As páginas buscam na API pelo servidor, com `revalidate` alinhado ao cache. Só o placar ao vivo e a enquete usam TanStack Query no cliente.

### Estado local (esquema v2)

```ts
{
  version: 2,
  teams: string[],        // siglas, a primeira pinta a casa
  players: string[],      // ids da ESPN
  theme: "system" | "light" | "dark",
  votes: Record<gameId, sigla>,
  game: { day, ids, hints },
  device: string,          // id anônimo, crypto.randomUUID()
  optOut?: true            // seus próprios acessos e os de teste
}
```

A migração do v1 converte os ids de time favoritos em siglas e mantém os jogadores e o tema.

### PWA (fase 1)

- `manifest.webmanifest` com os ícones 192, 512 e maskable, mais o `apple-touch-icon`.
- Service worker com Serwist:
  - casca do app em cache-first;
  - dados em stale-while-revalidate;
  - página offline com o instantâneo.
- Botão Instalar com `beforeinstallprompt` no Android e passo a passo no iPhone.

### Compartilhar (fase 2)

- Um único gerador `next/og` faz o preview do link e os cards em 1080×1920 e 1080×1080. O desenho é o do protótipo (jogador ou duelo).
- `navigator.share({ files })`. Onde não houver suporte, o app baixa a imagem e copia o link.
- As imagens ficam em cache na CDN.

### "Quem é o cara?"

- Continua sem backend, como no plano.
- O jogador do dia sai do hash da data sobre uma lista fixa de jogadores em `config`, igual para todo mundo.
- A lista começa nos 25 destaques do v1 e pode crescer.
- As pistas usam altura, idade, número e conferência, todos vindos da API.

## 7. Métricas: painel de visitas do portfólio

O Garrafão não tem sistema de métricas próprio. Ele carrega o mesmo script `nasck-analytics` do portfólio e manda as visitas e os eventos para o painel em `nasck.vercel.app/painel`, com login só pelo seu GitHub. O desenho completo está em `docs/painel-de-visitas.md`, no repositório do portfólio.

Eventos do Garrafão:
- os 5 do plano: `abriu`, `escolheu_time`, `comparou`, `compartilhou`, `instalou`;
- **`jogou_desafio`:** é preciso para a métrica "Desafio diário" da própria tabela do plano;
- **`abriu_portfolio`:** vem da tela Quem fez.

O painel tem uma seção "Garrafão" com as 7 métricas do plano, cada uma com o período e a definição, pronta para o print do post. Ela traz também o que o plano não previa: cidade, país, origem e tempo de uso.

LCP e INP de quem usa vêm do Speed Insights. O Lighthouse de antes e depois é anotado à mão na fase 0.

## 8. Qualidade e CI (GitHub Actions)

O CI roda em todo pull request:
- **API:** Ruff, pytest e geração do OpenAPI.
- **Front:**
  - `openapi-typescript` com `git diff --exit-code` no `schema.ts`: um campo renomeado na API quebra o build do front, que é o critério da fase 0;
  - `tsc`, ESLint, Vitest e build.
- **E2E:** Playwright com axe, contra a API respondendo pelas fixtures. Roda em 390 e 1440 px, claro e escuro, com a varredura de 320 a 1920 px do v1.

O repositório do Garrafão ainda não tem CI. Ele nasce nesta fase.

## 9. Fases

| Fase | Entrega | Já resolvido pelo v1 | Pronto quando (do plano) |
| --- | --- | --- | --- |
| **0. Base** (5 a 7 dias) | Monorepo `web/` + `api/`, porte do proxy para FastAPI com as fixtures, "último dado bom" no Postgres, tipos gerados, CI, script de métricas do painel, projeto e endereço na Vercel, Lighthouse inicial | Regras do proxy, normalizadores, fixtures, cache por tipo | Dado em cache com a ESPN fora, eventos chegando no painel, campo renomeado quebra o build, números de partida anotados |
| **1. Virar app** (4 a 6 dias) | As 4 abas no desenho do protótipo, telas do v1 redistribuídas, times do coração, rotas diretas, PWA, gesto, Quem fez e Sobre | Telas, estados de carregando, vazio e erro, contraste, polling | Instalável, abre offline, LCP abaixo de 2,5 s em 4G simulado, link de jogador abre direto nele |
| **2. Compartilhar** (3 a 5 dias) | Previews, cards, destaques da noite, página do jogo completa, Brasileiros na NBA | Painel do jogo com líderes e parciais | Link no WhatsApp com a cor do time e comparação compartilhada em dois toques |
| **3. Voltar todo dia** (1 a 2 semanas) | Desafio diário, enquete com contagem, palpites em grupo no Postgres, cron de apuração, Web Push | — | Cinco amigos completam uma rodada sem ajuda |

A fase 0 cresce um dia em relação ao plano, por causa do porte do proxy testado para Python. A fase 1 cresce um dia, por redistribuir 7 telas prontas no desenho novo.

### Corte para o portfólio

O corte acontece quando a fase 1 estiver no ar:
1. `/projetos/garrafao` redireciona para `garrafao.vercel.app` no `vercel.json` do portfólio.
2. O estudo de caso `/projeto/garrafao` ganha o link novo, prints novos e a contagem de testes atualizada (`src/data/testCounts.ts`).
3. `api/nba.ts` e `api/_garrafao` saem do portfólio só depois de uma semana com o app novo estável.

## 10. Riscos

| Risco | Resposta |
| --- | --- |
| A Vercel não aceita Next.js e FastAPI no mesmo projeto pelos presets | Plano B da seção 3, decidido no primeiro preview da fase 0 |
| Porte para Python introduzir diferença de comportamento | Os testes em pytest rodam contra as mesmas 111 respostas gravadas que validaram o v1 |
| Limite do plano gratuito do Postgres, dividido com o painel | Carga principal na CDN, "último dado bom" gravado no máximo a cada 10 min por chave, dados brutos do painel guardados por 13 meses. Consumo acompanhado na primeira semana |
| Speed Insights fora do plano da conta | Usar só o Lighthouse de antes e depois no post |
| ESPN mudar ou bloquear | "Último dado bom" no Postgres, instantâneo offline e tradução isolada na API |
| Marcas e fotos de terceiros | Aviso de projeto independente em Sobre e no rodapé, sem monetização e sem loja |

## 11. Próximo passo

1. Painel de visitas primeiro (no portfólio): Postgres, coleta e login. Assim os dados de uso já existem quando o Garrafão for lançado.
2. Fase 0 do Garrafão, começando pela prova de deploy: um Next.js mínimo e um FastAPI mínimo no mesmo projeto, em `garrafao.vercel.app`. Com o plano A ou o B confirmado, seguir com o porte do proxy.

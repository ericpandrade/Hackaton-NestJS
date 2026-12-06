# hackaton-nestjs

[English](README.md) | **Português (BR)**

> **Projeto de estudo.** Uma API pequena, de propósito, para praticar e mostrar na prática os conceitos de um backend moderno em NestJS: autenticação, autorização por papel, validação, cache, CORS, rate limit, ORM, migrations e testes, tudo construído com apoio de um LLM (Claude Code).
> Não é um produto: veja [Limitações](#limitações-e-próximos-passos).

O domínio é simples. **Administradores** criam hackatons. **Participantes** se inscrevem nos hackatons ativos. O sistema guarda **quem entrou em qual hackaton e quando**.

---

## Sumário

1. [O que este projeto demonstra](#o-que-este-projeto-demonstra)
2. [Stack](#stack)
3. [Arquitetura](#arquitetura)
4. [ACID e transações](#acid-e-transações)
5. [API](#api)
6. [Segurança](#segurança)
7. [Como rodar](#como-rodar)
8. [Testes](#testes)
9. [Como o LLM foi usado](#como-o-llm-foi-usado)
10. [Limitações e próximos passos](#limitações-e-próximos-passos)
11. [Problemas comuns](#problemas-comuns)

---

## O que este projeto demonstra

| Conceito | Onde está |
|---|---|
| Módulos de infraestrutura globais × módulos de feature | `src/lib/*` (infra) e `src/module/*` (features) |
| Injeção de dependência | Services recebem repositórios e cache por construtor, nunca por `new` |
| Autenticação com sessão em cookie | Better Auth + `@thallesp/nestjs-better-auth` |
| Autorização por papel (RBAC) | `@Roles(['ADMIN'])`, `@AllowAnonymous()`, guard global do pacote |
| Guards globais | `AuthGuard` (sessão e papel) e `ArcjetGuard` (WAF e rate limit) |
| Validação na borda com schemas | Zod 4 + `StandardSchemaValidationPipe` (sem classes nem decorators de DTO) |
| Decorator, interceptor e exception filter customizados | `@ResponseMessage()`, `ResponseInterceptor` e `AllExceptionsFilter`: um único envelope `{ statusCode, message, data }` para sucessos **e** erros |
| Transações e lock de linha (ACID) | O `join` roda em uma transação com `SELECT … FOR SHARE`; veja [ACID e transações](#acid-e-transações) |
| ORM com entidades e relações | TypeORM: `User`, `Hackaton`, `HackatonParticipant` |
| Migrations versionadas em SQL | `node-pg-migrate`, com `synchronize: false` no TypeORM |
| Integridade no banco | `UNIQUE`, `CHECK`, FKs com `CASCADE` e `RESTRICT`, enum nativo do Postgres |
| Cache-aside com invalidação | `cache-manager`: leituras públicas em cache, escritas invalidam |
| CORS e proteção CSRF | `CORS_ALLOWED_ORIGIN` alimenta o CORS e o `trustedOrigins` do Better Auth |
| Configuração por ambiente | `@nestjs/config`, `.env.example`, falha rápida em valor inválido |
| Testes unitários | Vitest, ao lado do código, com mocks e cache real em memória |
| Testes end-to-end | Vitest + supertest sobem o app real contra um Postgres real, inclusive com requisições concorrentes; rodam no CI |

---

## Stack

| Camada | Tecnologia | Para quê |
|---|---|---|
| Runtime | Node.js 24 (testado em 24.22.3; mínimo 22.22.3) | ESM nativo |
| Linguagem | TypeScript 6 | Tipagem estrita, ESM (`import` com `.js`) |
| Framework | NestJS 12 (Express) | Módulos, DI, guards, pipes, interceptors |
| Banco | PostgreSQL via Docker Compose | Dados relacionais |
| ORM | TypeORM 1.x + `@nestjs/typeorm` | Entidades e repositórios |
| Migrations | `node-pg-migrate` | Schema versionado em SQL |
| Autenticação | Better Auth 1.7 + `@thallesp/nestjs-better-auth` | E-mail e senha, sessão em cookie |
| Validação | Zod 4 + `StandardSchemaValidationPipe` | Schemas de entrada |
| Cache | `cache-manager` 7 + `@nestjs/cache-manager` | Cache em memória com TTL |
| Segurança | Arcjet (`@arcjet/nest`) | Shield (WAF) e rate limit por IP |
| Configuração | `@nestjs/config` | Variáveis de ambiente |
| Testes | Vitest 4 + `@nestjs/testing` | Testes unitários |
| Qualidade | oxlint (com checagem de tipos) + Prettier | Lint e formatação |
| LLM | Claude Code | Pair programming com agente |

---

## Arquitetura

### Estrutura de pastas

```
src/
├── main.ts                      # bootstrap: body parser off, depois setupApp() e listen
├── app.setup.ts                 # setupApp(): interceptor global e CORS (compartilhado com os testes e2e)
├── app.module.ts                # módulo raiz: importa infra e features, registra o pipe Zod e o filter
├── common/                      # peças compartilhadas
│   ├── decorators/              #   @ResponseMessage()
│   ├── filters/                 #   AllExceptionsFilter (envelope de erro)
│   └── interceptors/            #   ResponseInterceptor (envelope de sucesso)
├── lib/                         # infraestrutura (módulos @Global)
│   ├── arcjet/                  #   Shield + rate limit como guard global
│   ├── auth/                    #   instância do Better Auth e papéis (roles)
│   ├── cache/                   #   CacheModule + parser do TTL
│   ├── cors/                    #   parser de CORS_ALLOWED_ORIGIN
│   └── database/                #   conexão TypeORM
└── module/                      # features
    ├── user/                    #   entidade, service, controller
    └── hackaton/                #   entidades, schemas Zod, service, controller
migrations/                      # SQL versionado (Better Auth, role, hackaton)
test/                            # suíte end-to-end (*.e2e-spec.ts) e seus helpers
.husky/pre-push                  # git hook: lint, testes unitários e build antes de todo push
.github/workflows/ci.yml         # CI: lint, testes unitários, build e e2e em pull requests para a main
```

Regra de organização: **infra em `lib/`, feature em `module/<nome>/`, o que é transversal em `common/`**. Cada integração de infra tem o seu módulo.

### Ciclo de vida de uma requisição

```mermaid
flowchart LR
  C["Cliente"] --> CORS["CORS"]
  CORS --> G["Guards globais<br/>Arcjet · AuthGuard + @Roles"]
  G --> P["Pipe Zod<br/>valida body e params"]
  P --> H["Controller"]
  H --> S["Service"]
  S --> K[("Cache")]
  S --> R["Repository TypeORM"]
  R --> DB[("PostgreSQL")]
  H --> I["ResponseInterceptor<br/>{ statusCode, message, data }"]
  I --> C
  G & P & H & S -. "erro" .-> F["AllExceptionsFilter<br/>{ statusCode, message, data }"]
  F --> C
```

Um sucesso sai pelo `ResponseInterceptor`; um erro lançado por um guard, pelo pipe, pelo controller ou pelo service sai pelo `AllExceptionsFilter`. Os dois produzem o mesmo envelope.

As rotas `/api/auth/*` (cadastro, login, sessão) são atendidas pelo próprio Better Auth e mantêm o formato de resposta dele.

### Modelo de dados

```mermaid
erDiagram
  USER ||--o{ HACKATON : "é autor de"
  USER ||--o{ HACKATON_PARTICIPANT : "entra em"
  HACKATON ||--o{ HACKATON_PARTICIPANT : "tem"

  USER {
    text id PK
    text email UK
    user_role role "PARTICIPANT ou ADMIN"
  }
  HACKATON {
    uuid id PK
    text name
    text description "opcional"
    timestamptz startDate
    timestamptz endDate "CHECK endDate maior que startDate"
    boolean isActive
    text authorId FK
  }
  HACKATON_PARTICIPANT {
    uuid id PK
    uuid hackatonId FK
    text userId FK
    timestamptz joinedAt "quando entrou"
  }
```

`UNIQUE (hackatonId, userId)` impede entrar duas vezes. Apagar um hackaton ou um usuário remove as participações em cascata. Já o autor de um hackaton não pode ser apagado (`RESTRICT`).

### Decisões de arquitetura

| Decisão | Por quê | Trade-off |
|---|---|---|
| **Migrations em SQL**, TypeORM com `synchronize: false` | O schema (inclusive as tabelas do Better Auth) tem um dono só e é versionado. O ORM nunca altera o banco. | Entidade e migration precisam ser mantidas em sincronia à mão. |
| **Entidades TypeORM**, sem SQL cru nos services | Services curtos, tipados e fáceis de testar com repositórios mockados. | Menos controle fino sobre o SQL gerado. |
| **Zod com `StandardSchemaValidationPipe`** | Schema é a fonte da verdade e do tipo (`z.output`). Sem classes de DTO. | Padrão ainda novo no Nest. |
| **Cache no service**, não no `CacheInterceptor` | O interceptor usa a URL como chave e não invalida nas escritas. | Mais código, mas com invalidação explícita. |
| **Leituras de decisão vão direto ao banco** (`join`, `update`) | Cache velho nunca decide uma regra: um hackaton recém-desativado não aceita inscrição. | Uma leitura a mais nessas rotas. |
| **`join` em uma transação com lock de linha** (`FOR SHARE`) | A checagem "está ativo?" e o insert não podem ser separados por uma mudança concorrente. Veja [ACID e transações](#acid-e-transações). | Uma pequena espera quando um admin edita o mesmo hackaton naquele instante. |
| **Um envelope só para sucessos e erros** | O cliente interpreta um único formato. Erros inesperados nunca vazam SQL nem stack trace: o cliente recebe `Internal server error` e os detalhes vão para o log. | `/api/auth/*` mantém o formato do Better Auth. |
| **Checagem de origem do Better Auth definida explicitamente** (`disableOriginCheck: false`) | Sem definir, o Better Auth desliga a checagem quando `NODE_ENV=test`, e teste e produção se comportariam de formas diferentes. Descoberto ao escrever a suíte e2e. | Nenhum: é o padrão de produção. |
| **Uma lista de origens para CORS e CSRF** | `CORS_ALLOWED_ORIGIN` alimenta o `main.ts` e o `trustedOrigins`, então os dois não divergem. | O CORS embutido do pacote foi desligado (ele não inclui `PATCH`). |
| **Regra de datas só na aplicação**, não em `CHECK` | "Data futura" depende do relógio e ficaria incoerente no banco. | Só vale na hora da escrita. |
| **Papéis como enum do Postgres** | O banco recusa um papel inválido. | Novo papel exige migration. |

---

## ACID e transações

Um banco relacional como o Postgres dá quatro garantias a uma **transação**: um grupo de comandos que tem sucesso ou falha como uma unidade só. Este projeto se apoia nessas garantias em vez de reimplementá-las no código da aplicação.

| Propriedade | Em uma frase | Como aparece neste projeto |
|---|---|---|
| **A**tomicidade | Tudo ou nada. | O `join` é uma transação (checagem + insert): se algo falha, nada é salvo. Apagar um hackaton remove as participações no mesmo comando (`ON DELETE CASCADE`). Um `join` duplicado recusado não deixa linha nenhuma. |
| **C**onsistência | Os dados sempre obedecem às regras. | O próprio banco as impõe: chaves primárias, `UNIQUE` (e-mail; `hackatonId` + `userId`), `CHECK (endDate > startDate)`, chaves estrangeiras (`RESTRICT` / `CASCADE`), `NOT NULL` e o enum `user_role`. Uma query com bug ou um `UPDATE` manual não consegue quebrá-las. Regras que dependem do relógio ou do estado ("datas futuras", "só hackaton ativo") ficam na aplicação. |
| **I**solamento | Transações concorrentes não enxergam o trabalho pela metade uma da outra. | O nível padrão do Postgres (`READ COMMITTED`) mais um lock explícito de linha onde importa. Veja o estudo de caso abaixo. |
| **D**urabilidade | Depois do commit, sobrevive a uma queda. | O Postgres grava o write-ahead log antes de o commit retornar, e o diretório de dados é montado como `db-data/`, então recriar o container mantém os dados. |

### Estudo de caso: o join atômico

**O problema.** Um "checa e depois insere" em dois passos separados tem uma corrida:

```
Participante:  lê o hackaton                → isActive = true
Admin:         desativa e faz commit        → isActive = false
Participante:  insere a participação        ← entrou em um hackaton que já estava fechado
```

O `READ COMMITTED` não impede isso: cada comando só enxerga o que já tinha sido confirmado quando ele começou.

**A solução.** A checagem e o insert rodam em uma transação, e a linha do hackaton fica travada no meio:

```ts
await this.dataSource.transaction(async (manager) => {
  const hackaton = await manager.findOne(Hackaton, {
    where: { id: hackatonId },
    lock: { mode: 'pessimistic_read' }, // SELECT ... FOR SHARE
  });
  if (!hackaton) throw new NotFoundException(`Hackaton ${hackatonId} not found`);
  if (!hackaton.isActive) throw new BadRequestException('This hackaton is not active');

  return manager.save(manager.create(HackatonParticipant, { hackatonId, userId }));
});
```

O `FOR SHARE` é um lock de leitura que faz quem escreve (`UPDATE` e `DELETE` naquela linha) esperar até a transação terminar, enquanto os outros leitores seguem. Assim só há duas ordens possíveis, e nenhuma "no meio":

- a mudança do admin é confirmada primeiro: o `join` espera, depois enxerga `isActive = false` e é recusado com `400`;
- o `join` é confirmado primeiro: a mudança do admin espera um instante e então é aplicada.

Dois outros casos concorrentes também ficam cobertos:

- **O mesmo usuário entrando várias vezes ao mesmo tempo** (um clique duplo): a constraint `UNIQUE (hackatonId, userId)` deixa um insert vencer e os demais recebem `409`. O Postgres aborta as transações perdedoras, então elas não salvam nada.
- **Usuários diferentes entrando ao mesmo tempo**: locks `FOR SHARE` não conflitam entre si, então ninguém espera ninguém.

**Como é testado.** A suíte e2e mantém aberta, em uma segunda conexão, uma transação que faz `isActive = false`, dispara o `join` e verifica que ele **não** responde até essa transação ser confirmada, e então responde `400`. Outro teste dispara 10 `join` simultâneos do mesmo usuário e espera exatamente um `201`. Remover a linha do `lock` faz o primeiro teste falhar, e é assim que sabemos que ele testa de verdade.

### O que o ACID não cobre aqui

- **O cache.** Ele vive em memória, fora da transação do banco. As escritas o invalidam *depois* do commit, então uma mudança feita por fora da API (ou uma queda entre o commit e a invalidação) pode ser servida desatualizada por até o TTL. É por isso que `join` e `update` leem o banco, nunca o cache.
- **O Better Auth.** Ele usa o próprio pool de conexões do Postgres, então o cadastro não faz parte da mesma transação das escritas da aplicação.
- **O `PATCH` é "a última escrita vence".** Ele lê, valida e escreve em comandos separados, então dois admins editando o mesmo hackaton ao mesmo tempo podem se sobrescrever. Um lock otimista (uma coluna de versão) resolveria; veja os [próximos passos](#limitações-e-próximos-passos).

---

## API

Base: `http://localhost:3000`

### Autenticação (Better Auth)

| Método e rota | Descrição |
|---|---|
| `POST /api/auth/sign-up/email` | Cadastro (`name`, `email`, `password`). O campo `role` é **ignorado**: todo usuário nasce `PARTICIPANT`. |
| `POST /api/auth/sign-in/email` | Login. Devolve o cookie de sessão. |
| `GET /api/auth/get-session` | Sessão atual. |
| `POST /api/auth/sign-out` | Encerra a sessão. |

### Hackatons

| Método e rota | Quem acessa | Descrição |
|---|---|---|
| `GET /hackaton` | Qualquer um | Lista (em cache) |
| `GET /hackaton/:id` | Qualquer um | Detalhe (em cache); 404 se não existir |
| `POST /hackaton` | `ADMIN` | Cria; o autor vem da sessão |
| `PATCH /hackaton/:id` | `ADMIN` | Atualização parcial; `description: null` limpa o campo |
| `DELETE /hackaton/:id` | `ADMIN` | Apaga (participações vão em cascata) |
| `POST /hackaton/:id/join` | `PARTICIPANT` | Entra em um hackaton **ativo**; 409 se já entrou |
| `GET /hackaton/:id/participants` | `ADMIN` | Quem entrou, com nome, e-mail e `joinedAt` |

### Usuários

| Método e rota | Quem acessa | Descrição |
|---|---|---|
| `GET /user/all` | `ADMIN` | Lista todos os usuários |
| `GET /user/:id` | Logado | Um usuário; 404 se não existir |

### Formato de resposta

Toda resposta das rotas do Nest, **de sucesso ou de erro**, tem os mesmos três campos: `{ statusCode, message, data }`.

Um sucesso (a mensagem pode ser trocada por rota com `@ResponseMessage('...')`, e o padrão é `Success`):

```json
{
  "statusCode": 201,
  "message": "Hackaton created",
  "data": { "id": "…", "name": "Hackaton de IA", "isActive": true }
}
```

Um erro tem `data: null`:

```json
{ "statusCode": 404, "message": "Hackaton 7f3c… not found", "data": null }
```

Um erro de validação (`400`) vem como `Validation failed`, com cada problema listado em `data`:

```json
{
  "statusCode": 400,
  "message": "Validation failed",
  "data": ["name: Invalid input: expected string, received undefined", "endDate: endDate must be a future date"]
}
```

Erros inesperados (`500`) sempre respondem `Internal server error`: a causa real vai para o log, nunca para o cliente. As rotas `/api/auth/*` mantêm o formato do próprio Better Auth.

### Regras de negócio

- `startDate` e `endDate` precisam ser **datas futuras**, em ISO 8601 com fuso (ex.: `2026-12-10T09:00:00Z`).
- `endDate` precisa ser posterior a `startDate`. No `PATCH`, a checagem usa também o valor já salvo.
- No `PATCH`, as datas só são validadas quando enviadas: um hackaton em andamento ainda pode ser renomeado ou desativado.
- Só `PARTICIPANT` entra em hackaton, e só em hackaton com `isActive = true`.
- Cada usuário entra uma única vez em cada hackaton (garantido por `UNIQUE` no banco).
- A inscrição é **atômica**: a checagem "existe e está ativo" e o insert acontecem em uma transação que trava a linha do hackaton. Veja [ACID e transações](#acid-e-transações).
- O papel de um usuário **não pode ser definido pelo cliente**. Para criar um admin, promova direto no banco:

  ```sql
  UPDATE "user" SET role = 'ADMIN' WHERE email = 'voce@exemplo.com';
  ```

### Cache

Leituras públicas de hackaton (`GET /hackaton` e `GET /hackaton/:id`) ficam em cache (`hackaton:all` e `hackaton:<id>`), com TTL padrão de 1 minuto (`CACHE_TTL_MS`). `create`, `update` e `remove` invalidam as chaves afetadas na hora. O store é em memória, então vale para **uma instância** só.

---

## Segurança

- **Sessão em cookie** (Better Auth). O cookie é enviado pelo navegador (`credentials: true`), então `*` nunca é aceito em CORS.
- **RBAC**: `AuthGuard` global do pacote exige sessão em tudo. Rotas públicas são marcadas com `@AllowAnonymous()` e restritas por papel com `@Roles([...])`.
- **Papel fora do alcance do cliente**: o campo `role` usa `input: false` no Better Auth.
- **Arcjet**: Shield (WAF) e janela deslizante de **10 requisições por minuto por IP**, aplicados a todas as rotas. `ARCJET_MODE=DRY_RUN` só registra; `LIVE` bloqueia.
- **CORS e CSRF**: as origens permitidas vêm de `CORS_ALLOWED_ORIGIN`. Uma origem fora da lista não recebe `Access-Control-Allow-Origin`, e o Better Auth recusa com `INVALID_ORIGIN`.
- **Validação**: todo body e todo `:id` passam por schema Zod (o `id` precisa ser UUID).
- **SQL parametrizado**: nenhum SQL é montado com texto de entrada.
- **Segredos fora do repositório**: `.env`, `db-data/`, chaves e estado local de ferramentas estão no `.gitignore`. Só o `.env.example` é versionado.

---

## Como rodar

### Pré-requisitos

- Node.js 24 (ou 22.22.3 ou mais novo)
- Docker (para o Postgres)

### Passo a passo

```bash
# 1. dependências
npm install --legacy-peer-deps
#    --legacy-peer-deps: o @arcjet/nest declara Nest ^10 || ^11, e este projeto usa Nest 12

# 2. variáveis de ambiente
cp .env.example .env
#    edite .env: gere o segredo com `openssl rand -base64 32` e preencha ARCJET_KEY

# 3. banco
docker compose up -d database

# 4. migrations
npm run db:migrate

# 5. rodar
npm run start:dev          # http://localhost:3000
```

### Variáveis de ambiente

| Variável | Descrição | Exemplo |
|---|---|---|
| `PORT` | Porta da API | `3000` |
| `BETTER_AUTH_URL` | URL pública da API | `http://localhost:3000` |
| `BETTER_AUTH_SECRET` | Segredo das sessões | `openssl rand -base64 32` |
| `CORS_ALLOWED_ORIGIN` | Origens do front-end, separadas por vírgula. Vazio desliga o CORS. | `http://localhost:5173` |
| `DATABASE_URL` | Conexão do app e das migrations | `postgresql://username:password@localhost:5432/jsm-hackaton` |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Lidas pelo Docker Compose | |
| `ARCJET_KEY`, `ARCJET_ENV`, `ARCJET_MODE` | Chave do Arcjet, ambiente e modo (`DRY_RUN` ou `LIVE`) | `DRY_RUN` |
| `CACHE_TTL_MS` | TTL do cache em milissegundos (padrão `60000` = 1 minuto) | `60000` |

O app **falha na partida** com mensagem clara se `CORS_ALLOWED_ORIGIN` ou `CACHE_TTL_MS` forem inválidos.

### Scripts

| Comando | O que faz |
|---|---|
| `npm run start:dev` | Sobe com hot reload |
| `npm run build` e `npm run start:prod` | Compila e roda o build |
| `npm test` | Testes unitários (Vitest) |
| `npm run test:e2e` | Testes end-to-end (precisam de um banco dedicado; veja [Testes](#testes)) |
| `npm run lint` | oxlint com checagem de tipos |
| `npm run db:migrate` | Aplica as migrations |
| `npm run db:migrate:down` | Desfaz a última migration |
| `npm run db:migrate:create -- <nome>` | Cria uma migration em SQL |

---

## Testes

Há duas camadas: **testes unitários** rápidos, que não precisam de nada rodando, e uma **suíte end-to-end** que conversa com um Postgres real.

### Testes unitários

Ficam **ao lado do código** (`*.spec.ts`) e rodam com `npm test`.

| O que se testa | Como |
|---|---|
| Regras dos services | Repositórios mockados (`vi.fn()`) |
| Cache | Cache **real** em memória, para provar hit, miss e invalidação |
| Proteção das rotas | Lê os metadados de `@Roles` e `@AllowAnonymous` no controller |
| Schemas Zod | Caso válido e inválidos, com datas **relativas a "agora"** para não apodrecerem |
| Parsers de env | `CORS_ALLOWED_ORIGIN` e `CACHE_TTL_MS`, inclusive valores inválidos |
| Exception filter | Todo tipo de exceção vira o envelope; um erro inesperado nunca vaza a mensagem |
| Transação no `join` | A checagem e o insert usam o manager da transação, com o lock `FOR SHARE` |
| Controllers | Delegação (o autor vem da sessão; o `join` usa o usuário da sessão, nunca o do body) e a mensagem do envelope de cada rota |
| `setupApp` | Registra o interceptor; o CORS fica desligado quando não configurado, e usa as origens exatas com credenciais e `PATCH` quando configurado; uma lista inválida falha na partida |
| Arcjet | As regras (Shield + 10 requisições por minuto), o modo em cada regra, e a leitura do `ARCJET_MODE` (padrão `DRY_RUN`, valores inválidos falham) |
| Opções de segurança do auth | A checagem de origem (CSRF) está explicitamente ligada; as origens confiáveis são uma lista, nunca `*` |

### Testes end-to-end

Ficam em `test/*.e2e-spec.ts`. Sobem a **aplicação real** (todos os módulos, guards, pipes, filter e interceptor, pelo mesmo `setupApp()` que o `main.ts` usa) e a chamam por HTTP com o supertest, contra um **Postgres real**. Só o guard do Arcjet é substituído, porque ele precisa de um serviço externo e limita por IP.

| Spec | O que cobre |
|---|---|
| `auth` | O cadastro nasce `PARTICIPANT`; um papel enviado pelo cliente é ignorado; login; o Better Auth mantém o formato dele; a checagem de origem (CSRF); acesso por papel em `/user` |
| `hackaton` | Criar, ler, atualizar e apagar; quem pode o quê; cada regra de validação e de data; o envelope de erro; hit e invalidação do cache |
| `hackaton-join` | Regras do join, lista de participantes, delete em cascata e **concorrência**: joins duplicados simultâneos, vários usuários ao mesmo tempo, e um join que espera a transação aberta de um admin |
| `cors` | Preflight de uma origem permitida (`PATCH` incluído), uma origem recusada, headers em uma resposta normal |

Para rodar localmente é preciso um **banco dedicado e já migrado**:

```bash
docker compose up -d database
docker compose exec database psql -U username -d postgres -c 'CREATE DATABASE "jsm-hackaton-e2e"'

export DATABASE_URL=postgresql://username:password@localhost:5432/jsm-hackaton-e2e
npm run db:migrate     # um DATABASE_URL exportado vale mais que o .env
npm run test:e2e
```

Travas de segurança: a suíte **exige** o `DATABASE_URL` (ele nunca é lido do `.env`) e **recusa** qualquer banco cujo nome não contenha `e2e` ou `test`, então ela não consegue tocar nos seus dados de desenvolvimento. Cada arquivo remove o que criou (usuários com e-mails `e2e-…@test.dev` e os hackatons deles). Os arquivos rodam um depois do outro, porque compartilham o banco.

### CI

Um workflow do GitHub Actions (`.github/workflows/ci.yml`) roda em **todo pull request para a `main`**, com dois jobs em paralelo:

| Job (nome do check) | Etapas |
|---|---|
| **Lint, test and build** | `npm ci` → lint → testes unitários → build |
| **End-to-end tests** | Um service container `postgres:18` descartável (banco `hackaton_e2e`) → `npm ci` → `npm run db:migrate` → `npm run test:e2e` |

Um novo push no mesmo PR cancela a execução em andamento. Para virar um bloqueio de verdade, exija **os dois** checks na proteção de branch (ou ruleset) da `main`, para que um PR com falha não possa ser mesclado.

### Git hook (Husky)

Um hook `pre-push` (`.husky/pre-push`) roda as mesmas checagens do primeiro job do CI **antes de todo `git push`** e cancela o push se alguma falhar: `npm run lint` → `npm test` (testes unitários) → `npm run build`. A suíte e2e fica só no CI, porque precisa de um banco. Uma branch quebrada é pega na sua máquina em segundos, e o CI continua como rede de segurança.

- Ele é ativado pelo `npm install` (o script `prepare` roda o `husky`). Para ativar à mão: `npm run prepare`.
- O Git roda hooks sem a configuração do seu shell, então o hook carrega o nvm e usa a versão do Node do `.nvmrc` (Node 24).
- Para pular uma vez: `git push --no-verify`. O CI ainda verifica o pull request.
- O CI define `HUSKY=0`, então não instala o hook.

---

## Como o LLM foi usado

Este projeto foi construído em **pair programming com o Claude Code** (agente de linha de comando da Anthropic). A divisão de papéis foi sempre a mesma: **a pessoa decide e revisa; o agente lê, implementa e verifica.**

### O fluxo de cada funcionalidade

1. **Pedido curto, em linguagem natural**, como "adicione um cors com uma env" ou "mude para TypeORM e limpe esses selects".
2. O agente **lê o código existente e a documentação oficial** antes de escrever (a versão do Nest usada é mais nova que o conhecimento do modelo).
3. **Implementa** seguindo as convenções do projeto.
4. **Verifica**: `tsc`, `oxlint` e `vitest`, e depois sobe o app e testa os endpoints de verdade.
5. **Limpa** os dados de teste que criou e **relata**: o que fez, as decisões que tomou e os limites.
6. A pessoa revisa, discorda ou aceita, e o ciclo recomeça.

### Guard-rails (o que manteve o agente no trilho)

| Mecanismo | Função |
|---|---|
| `AGENTS.md` (raiz) | Avisa que o Nest é mais novo que o modelo e aponta a documentação oficial (`llms.txt`) e os pacotes oficiais |
| `src/CLAUDE.md` e `src/AGENTS.md` | Convenções de código: DI sempre, um módulo por integração, features em `src/module/`, o que é compartilhado em `src/common/` |
| Skills (`.claude/skills`, `skills-lock.json`) | `architect`, `better-auth-best-practices` e `create-auth`: roteiros reutilizáveis para decisões e integrações |
| **Git somente leitura para o agente** | O agente nunca faz `commit`, `push` ou `checkout`. Só redige a mensagem. A pessoa escreve no git. |
| Subagentes de leitura | Páginas de documentação são lidas por um subagente que devolve só o resumo, mantendo o contexto principal enxuto |
| Verificação obrigatória | Nada é dado como pronto sem `tsc`, lint, testes unitários e a suíte e2e (uma chamada real à API) |
| Permissões | O sistema de permissões barrou, por exemplo, o apagamento de arquivos em um repositório sem commits (irreversível) |

### Onde a pessoa corrigiu o rumo

- **"Siga o guia de integração exatamente."** O agente tinha montado um módulo de autenticação próprio. A pessoa mandou seguir o guia oficial do Better Auth, e o agente trocou pelo pacote `@thallesp/nestjs-better-auth`.
- **"Use o guard e o decorator de roles do pacote."** Em vez de escrever um guard próprio, o `@Roles` e o `AuthGuard` do pacote fazem o trabalho.
- **"Limpe esses selects."** O acesso a dados passou de SQL cru para entidades TypeORM. A camada de dados mudou três vezes (Prisma, depois `pg` com `node-pg-migrate`, depois TypeORM com migrations em SQL), e todo vestígio do Prisma foi removido.

### Bugs que a verificação pegou (e que um texto "plausível" teria deixado passar)

| Problema | Como apareceu |
|---|---|
| `CACHE_TTL_MS` vinha como **texto**, e o cache somaria `Date.now() + "60000"` como string | Revisão do código ao transformar o TTL em variável de ambiente |
| Parser de CORS aceitava `localhost:5173` e produzia a origem `"null"` | Um teste unitário escrito para o caso falhou |
| O CORS embutido do pacote não inclui `PATCH`, quebrando o preflight do `PATCH /hackaton/:id` | Leitura do código do pacote antes de integrar |
| Testes de datas apodreceriam com o tempo | Revisão: os specs passaram a usar datas relativas |
| A checagem de origem (CSRF) do Better Auth fica **desligada em silêncio com `NODE_ENV=test`**, então teste e produção se comportariam de forma diferente | Ao escrever o teste e2e dela: esperava `403`, veio `401`. A opção agora é definida explicitamente. |
| Rate limit de 10 por minuto devolvendo `403 Forbidden resource` nos testes | Teste real contra o app; os testes passaram a rodar com `DRY_RUN` |

### Lições

- **Contexto vale mais que prompt.** `AGENTS.md`, convenções e skills fizeram mais diferença do que reescrever pedidos.
- **LLM erra em detalhes pequenos** (versão de API, tipo de uma env, um caminho de arquivo). O que segura isso é **verificar de verdade**, e não confiar no texto.
- **Pedidos curtos e decisões explícitas** funcionam melhor: quando há escolha de design, o agente recomenda e registra o trade-off, e a pessoa confirma.
- **Um teste só vale se puder falhar.** Depois de escrever o teste de concorrência do `join`, o agente removeu o lock de propósito, viu o teste falhar e o recolocou.
- **O humano continua responsável**: decidir o que construir, revisar o diff e fazer o commit.

> Este README também foi redigido com apoio do LLM a partir do código do repositório. Revise antes de publicar.

---

## Limitações e próximos passos

É um projeto de estudo. Para ir além:

- [ ] **Cache compartilhado** (Redis) para rodar em mais de uma instância; o store atual é por processo
- [ ] **Migrations pelo TypeORM** (ou gerar as migrations a partir das entidades), para unificar o fluxo
- [ ] **Lock otimista** (uma coluna de versão) para que dois `PATCH` concorrentes não se sobrescrevam
- [ ] **Paginação** em `GET /hackaton` e `GET /user/all`
- [ ] **Verificação de e-mail** e recuperação de senha no Better Auth
- [ ] **Gestão de papéis por API** (hoje, promover um admin é um `UPDATE` no banco)
- [ ] **Dockerfile** da API e uma etapa de deploy no CI (hoje ele faz lint, testes, build e roda a suíte e2e)
- [ ] **Observabilidade**: logs estruturados, métricas e tracing
- [ ] **Rate limit** mais folgado em desenvolvimento (hoje são 10 por minuto por IP)

---

## Problemas comuns

| Sintoma | Causa e solução |
|---|---|
| `403 MISSING_OR_NULL_ORIGIN` no Postman | O Better Auth exige o header `Origin` em `POST`. Adicione `Origin: http://localhost:3000`. |
| `403 Forbidden resource` em tudo, de repente | É o rate limit do Arcjet (10 por minuto por IP). Espere um minuto ou use `ARCJET_MODE=DRY_RUN`. |
| `403 Insufficient permissions` | A rota exige `ADMIN` (ou `PARTICIPANT`) e o seu usuário tem outro papel. |
| `select * from user` devolve `username` | `user` sem aspas é palavra reservada do Postgres. Use `select * from "user"`. |
| `npm run test:e2e` diz que precisa do `DATABASE_URL`, ou recusa um banco | Aponte o `DATABASE_URL` para um banco dedicado e já migrado, cujo nome contenha `e2e` ou `test` (veja [Testes](#testes)). Ele nunca é lido do `.env`. |
| `service "database" is not running` ou `ECONNREFUSED` na porta 5432 | O container do Postgres está parado. Rode `docker compose up -d database`: os dados ficam em `db-data/`. |
| O hook `pre-push` falha com `npm: command not found` ou usa o Node errado | O Git roda hooks sem a configuração do seu shell. O hook carrega o nvm de `$NVM_DIR` (padrão `~/.nvm`); confirme que a versão do `.nvmrc` está instalada (`nvm install`). |
| `npm install` falha com `ERESOLVE` | Use `npm install --legacy-peer-deps` (ver o passo 1 acima). |
| O front-end recebe erro de CORS | Confira `CORS_ALLOWED_ORIGIN` (origem exata, com esquema e porta) e reinicie o app. |
| A API devolve um hackaton antigo logo depois de eu mudar o banco à mão | É o cache (TTL de 1 min). Edite pela API, que invalida na hora, ou espere o TTL. |

---

## Referências

- [NestJS](https://docs.nestjs.com) · [TypeORM](https://typeorm.io) · [Better Auth](https://better-auth.com/docs/integrations/nestjs) · [Zod](https://zod.dev)
- [cache-manager](https://github.com/jaredwray/cacheable) · [Arcjet](https://docs.arcjet.com) · [node-pg-migrate](https://salsita.github.io/node-pg-migrate)

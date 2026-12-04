# Inventário técnico inicial — Ecossistema Zetta

**Data do levantamento:** 2026-11-30  
**Branch:** `feature/zetta-integration-core`  
**Escopo:** leitura do repositório; nenhum banco remoto foi consultado ou alterado.

## Evidências encontradas

| Área | Evidência no repositório | Leitura inicial |
|---|---|---|
| Aplicação web | React 19, TypeScript, Vite e TanStack Start em `package.json` | Base existente a preservar |
| Banco e identidade | Cliente Supabase em `src/integrations/supabase/client.ts` | Supabase/Lovable Cloud é a integração central do cliente |
| Tipos do banco | `src/integrations/supabase/types.ts` | Tipagem atual inclui `firestore_docs` e `user_settings`; não é inventário completo do banco remoto |
| Autenticação de API | `src/server/auth.ts` | `requireUserId` valida token Bearer via Supabase Auth |
| API | `src/routes/api` | Já existem rotas de health, garagem, fiscal, Pluggy, cotações, SGS e clima |
| Agenda | `src/routes/_authenticated/agenda.tsx` e `src/pages/AgendaPage` | Módulo Agenda existe no sistema web; ainda precisa mapear persistência e operações |
| Garagem | `src/modules/garagem`, rota de veículos e rotas API | Domínio já possui componentes, contexto, páginas, schemas, tipos e testes |
| Testes/build | scripts `test`, `build` e `lint` em `package.json` | Comandos oficiais identificados |
| CI | `.github/workflows/garage-ci.yml` | Workflow existente roda testes e build para PRs direcionados a main e push na branch antiga da Garagem |
| Configuração Supabase versionada | `supabase/config.toml` | A pasta versionada não apresenta migrations no inventário consultado |

## Restrições confirmadas

1. `AGENTS.md` proíbe editar migrations e schema gerenciados pelo Lovable, arquivos gerados e segredos.
2. `src/integrations/supabase/client.ts` tem cabeçalho de arquivo gerado; não editar.
3. O arquivo `src/lib/firebase.ts` deve ser tratado como adaptador legado até prova em contrário; não presumir dependência do serviço Firebase.
4. O inventário Git não revela necessariamente todo o schema, políticas RLS, triggers ou funções existentes no projeto Supabase remoto.
5. Acesso ao projeto Lovable/Supabase é necessário, em modo leitura, para completar a descoberta do schema e das políticas antes de desenhar alterações de banco.

## Lacunas a fechar antes de implementar o núcleo

- Mapear a persistência real da Agenda: coleções/caminhos, tipos de eventos, tarefas, recorrência, lembretes, anexos, identificadores e regras de exclusão.
- Mapear o domínio Garagem e o vínculo atual com lançamentos financeiros, incluindo idempotência já existente.
- Levantar as tabelas remotas, índices, constraints, triggers, funções, políticas RLS e buckets privados.
- Mapear o fluxo de login atual, provedores habilitados, callback URLs e recuperação de sessão.
- Verificar endpoints internos existentes e distinguir rotas públicas de operações que exigem sessão.
- Verificar status dos workflows e estabelecer uma linha de base real de testes/build.
- Validar a prova de conceito Android: Capacitor, PKCE/deep links, armazenamento seguro, SQLite, notificações e anexos.

## Próxima tarefa técnica

Realizar o mapeamento detalhado da Agenda como primeiro domínio piloto. A implementação deve reutilizar os identificadores e regras atuais e expor operações de domínio seguras para o Zetta Web e para o futuro cliente Android. Nenhuma tabela nova deve ser criada antes de concluir o inventário remoto e a revisão das RLS.


## Descoberta aprofundada da Agenda

A inspeção de `AgendaPage`, `AgendaEventFormModal`, `orionContext`, `orionStore` e `lib/domain/agenda` mostrou que Agenda já é um domínio funcional, mas hoje está acoplado ao store geral:

- A tela usa `useOrion()` e `buildUnifiedAgendaEvents()`; portanto, a agenda exibe tanto registros próprios quanto projeções de outros domínios.
- Registros pessoais são persistidos pelo método `savePersonalAgenda` no caminho lógico `users/{ownerId}/personalAgenda/{id}`.
- Ações de checklist usam `agendaChecks`.
- Exceções de ocorrências recorrentes usam `agendaOverrides`.
- Outros dados do domínio incluem `contactCategories`, `contactSubcategories`, `agendaContacts`, `agendaAlarms`, `agendaNotes`, `calculatorHistory`, `agendaSettings` e `shoppingList`.
- A agenda unificada também projeta itens financeiros e eventos de veículos/viagens. Essas projeções são somente leitura quando a origem pertence a outro domínio; a própria regra de domínio indica que a Agenda não deve quitar obrigações nem alterar saldos bancários.
- A identidade de registro atual é baseada em IDs de documentos compatíveis com o adaptador Firestore. Esses IDs devem ser preservados na nova API.

### Consequência arquitetural

O primeiro aplicativo Agenda não deve copiar o store inteiro nem gravar diretamente em `firestore_docs`. Deve consumir uma API de domínio da Agenda que preserve os identificadores e regras atuais. As projeções financeiras e de Garagem devem ser obtidas por consultas de leitura autorizadas aos respectivos domínios, sem permitir que Agenda assuma a propriedade desses registros.

### Modelo inicial de recursos da API (a confirmar com testes e schema remoto)

- `GET/POST /api/agenda/events`
- `PATCH/DELETE /api/agenda/events/{id}`
- `PUT /api/agenda/events/{id}/checks/{date}/{itemKey}`
- `PUT/DELETE /api/agenda/overrides/{id}`
- `GET/POST/PATCH/DELETE /api/agenda/contacts`
- `GET/POST/PATCH/DELETE /api/agenda/notes`
- `GET/POST/PATCH/DELETE /api/agenda/alarms`
- `GET/PATCH /api/agenda/settings`
- `GET /api/agenda/overview?from=YYYY-MM-DD&to=YYYY-MM-DD` para a visão unificada, com projeções autorizadas.

Essas rotas são contratos propostos, não endpoints já existentes. Antes de implementá-las, precisamos confirmar o formato persistido e as regras de acesso no projeto Supabase remoto, além de mapear recorrências, ocorrências individuais, alarmes e exclusões.


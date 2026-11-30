# Arquitetura do Ecossistema Zetta

**Status:** proposta técnica aprovada para implementação incremental  
**Branch de trabalho:** `feature/zetta-integration-core`  
**Base:** aplicação Zetta existente, Supabase/Lovable Cloud e repositório atual

## 1. Decisões de produto

- Distribuição: Google Play Store e instalação direta por APK.
- Identidade: uma única conta Zetta para todos os aplicativos.
- Integração: bidirecional, automática e governada por permissões.
- Central: o Zetta Web permanece como visão consolidada e administração.
- Aplicativos: experiências móveis especializadas, instaláveis individualmente.
- Compatibilidade: preservar dados, identificadores, regras e funcionalidades atuais.

## 2. Princípios arquiteturais

1. **Backend central, clientes independentes.** Os aplicativos não mantêm bancos de negócio isolados. Todos acessam os serviços centrais autenticados.
2. **Domínio proprietário.** Cada módulo é a autoridade sobre seus próprios registros. Garagem é autoridade sobre abastecimentos; Financeiro sobre lançamentos; Agenda sobre eventos.
3. **Integração por contratos.** Um módulo não escreve diretamente nas tabelas internas de outro módulo. Usa APIs/serviços de domínio e eventos versionados.
4. **Segurança por padrão.** Toda leitura e escrita é vinculada ao usuário autenticado, validada no servidor e protegida por RLS.
5. **Offline explícito.** Operações locais são pendências até confirmação do servidor. A interface deve distinguir local, pendente, sincronizado e conflito.
6. **Idempotência ponta a ponta.** Repetir uma requisição não pode criar registros ou efeitos financeiros duplicados.
7. **Evolução sem big bang.** Entregas pequenas, retrocompatíveis, testadas e revisáveis por Pull Request.

## 3. Visão lógica

```text
 Zetta Web ───────┐
 Zetta Agenda ────┤
 Zetta Garagem ───┤     API / serviços de domínio
 Zetta Financeiro ┼──── autenticação + autorização + validação
 Zetta Documentos ┤     integração + sincronização + auditoria
 Futuros apps ────┘                 │
                                   ▼
                    Supabase / Lovable Cloud
                    PostgreSQL + RLS + Storage
                    Auth + Realtime + Edge/Server Functions
```

O Supabase existente é a infraestrutura de dados e identidade. Não criar um projeto Firebase nem bancos independentes por aplicativo. Não presumir que Realtime substitui a API: Realtime notifica clientes; a API valida e efetiva operações.

## 4. Aplicativos e limites de domínio

| Aplicativo | Dados sob sua autoridade | Integrações consumidoras |
|---|---|---|
| Zetta Central | Preferências globais, administração e visão consolidada | Todos os domínios |
| Zetta Agenda | Eventos, tarefas, lembretes | Notificações e relatórios |
| Zetta Garagem | Veículos, abastecimentos, manutenções, documentos do veículo | Financeiro, Documentos e Agenda |
| Zetta Financeiro | Contas, cartões, lançamentos e conciliação | Garagem, Documentos e relatórios |
| Zetta Documentos | Arquivos, metadados, classificação e vínculos | Agenda, Garagem e Financeiro |

Uma integração cria referências e relações entre registros; não replica o registro de origem como se fosse um segundo registro de negócio. Exemplo: um abastecimento gera ou atualiza um lançamento financeiro vinculado por uma chave de origem estável.

## 5. Autenticação e sessões

- Supabase Auth continua sendo o provedor de identidade único.
- Aplicativos nativos devem usar Authorization Code + PKCE, redirect/deep link registrado e armazenamento seguro de credenciais no dispositivo.
- Não compartilhar tokens entre aplicativos por armazenamento comum, URL, logs ou clipboard.
- Cada cliente mantém sua sessão protegida e solicita tokens para a mesma identidade Zetta.
- APIs verificam token e autorização no servidor; o identificador do usuário nunca é aceito de um campo livre enviado pelo cliente.
- Logout e revogação devem ter comportamento documentado para sessões/dispositivos.
- Não armazenar chaves administrativas ou segredos de provedores nos aplicativos.

## 6. Contrato de integração

Toda operação de escrita deverá incluir:
- `operation_id`: UUID gerado pelo cliente e mantido em todas as tentativas.
- `schema_version`: versão do contrato.
- `source_app`: aplicativo que originou a operação.
- `entity_type` e `entity_id`: identidade do registro de domínio.
- `occurred_at`: instante em que a ação ocorreu no cliente.
- `base_version`: versão conhecida pelo cliente, quando aplicável.
- payload validado por schema.

O servidor registra a chave idempotente por usuário e operação. Repetições retornam o resultado original, sem reaplicar efeitos. A retenção e unicidade serão definidas após a inspeção do schema existente.

## 7. Eventos e sincronização

Envelope de evento conceitual:

```json
{
  "event_id": "uuid",
  "event_type": "garage.refueling.created",
  "schema_version": 1,
  "owner_id": "authenticated-user-id",
  "aggregate_id": "domain-record-id",
  "aggregate_version": 1,
  "operation_id": "client-operation-uuid",
  "source_app": "zetta-garagem",
  "occurred_at": "2026-11-30T12:00:00.000Z",
  "payload": {}
}
```

- Eventos de domínio são produzidos somente após a gravação confirmada.
- Preferir padrão transactional outbox para não perder eventos entre gravação e publicação.
- Consumidores mantêm inbox/deduplicação por `event_id`.
- Realtime pode avisar que há mudanças; clientes recuperam eventos usando cursor/checkpoint persistente.
- Eventos são versionados e consumidores ignoram ou tratam versões incompatíveis com segurança.
- Falhas temporárias usam retry com backoff; falhas permanentes vão para fila de revisão, sem descarte silencioso.

## 8. Modo offline e conflitos

- SQLite no Android para cache e fila local; dados sensíveis minimizados e protegidos pelo sistema operacional.
- Cada mutação offline é uma operação imutável com UUID, ordem local e estado.
- Na reconexão, enviar operações em ordem por agregado quando a ordem for relevante.
- Servidor valida permissões, versão-base, regras de negócio e idempotência.
- Atualizações de campos independentes podem ser mescladas conforme regra explícita.
- Conflitos financeiros, exclusões concorrentes e alterações de documentos oficiais exigem regra específica ou resolução pelo usuário; nunca aplicar simplesmente “última gravação vence”.
- Exclusões sincronizadas usam tombstones/soft delete quando necessário para propagar a remoção a dispositivos offline.
- Interface expõe estado de sincronização, horário da última confirmação e conflitos.

## 9. Segurança e privacidade

- RLS por proprietário em todas as tabelas acessíveis por clientes.
- API aplica autorização por domínio e ação, além da autenticação.
- Storage usa buckets privados, caminhos por proprietário e URLs assinadas de curta duração.
- Segredos Pluggy e demais credenciais permanecem no backend/vault atual.
- Auditoria registra ator, aplicativo, operação, entidade, resultado e timestamps, sem registrar tokens, senhas ou payloads sensíveis desnecessários.
- Aplicativos podem ter permissões revogadas individualmente.
- Testes negativos devem provar que um usuário/dispositivo não acessa dados de outro.

## 10. Estratégia de clientes e distribuição

- Reaproveitar React/TypeScript e componentes de domínio existentes quando adequado.
- Avaliar Capacitor como primeiro caminho Android, condicionado a uma prova técnica de autenticação PKCE/deep links, armazenamento seguro, SQLite, câmera/arquivos e notificações.
- Não assumir que um wrapper web atende requisitos nativos/offline sem prova.
- Cada aplicativo terá applicationId, assinatura, versão, pipeline e release independentes.
- Play Store: publicar AAB. Distribuição direta: APK assinado, checksum e canal explícito de atualização.
- Manter Zetta Web como cliente de primeira classe da mesma API.

## 11. Estratégia de repositório

Começar com o repositório atual como fonte da verdade e um núcleo de contratos compartilhados. A estrutura de monorepo/apps independentes só será criada após inventário de build, rotas, dependências e estratégia de publicação. Não mover módulos existentes nem alterar package manager nesta fase.

Estrutura-alvo conceitual, não uma instrução de migração imediata:

```text
apps/
  central-web/
  agenda-android/
  garagem-android/
  financeiro-android/
  documentos-android/
packages/
  integration-contracts/
  zetta-sdk/
  auth-client/
  design-system/
```

## 12. Sequência de implementação

### Fase 0 — Descoberta e linha de base
- Inventariar tabelas, RLS, funções, rotas, módulos, autenticação, testes e workflows.
- Identificar os modelos reais de Agenda e Garagem e seus identificadores.
- Registrar comandos de build/test e estado atual de CI.
- Não alterar schema nesta fase.

### Fase 1 — Contratos e núcleo de integração
- Definir schemas versionados e validação runtime.
- Definir autenticação/autorização comum.
- Implementar idempotência e auditoria em serviços de servidor.
- Definir outbox/inbox e cursor de sincronização após revisão do schema.
- Testar cliente web contra API antes de criar o app Android.

### Fase 2 — Piloto Zetta Agenda
- Prova Android de login, sessão, armazenamento seguro, SQLite e deep links.
- CRUD de agenda usando APIs centrais.
- Sincronização bidirecional com Zetta Web.
- Testes offline, repetição, conflito e revogação.

### Fase 3 — Padrão replicável e Garagem
- Reutilizar SDK e contratos.
- Integrar abastecimentos com Financeiro sem duplicidade.
- Preservar documentos, anexos e histórico.

### Fase 4 — Financeiro, Documentos e demais aplicativos
- Implementar por domínio, com autorização e testes independentes.

### Fase 5 — Distribuição e operação
- Pipelines AAB/APK, assinatura, atualização, observabilidade, suporte e documentação de publicação.

## 13. Critérios de aceite de cada fase

- Build e lint aprovados.
- Testes unitários e integração aprovados.
- RLS e testes de isolamento entre usuários aprovados.
- Testes de idempotência e concorrência aprovados.
- Testes de reconexão e conflito aprovados quando offline estiver no escopo.
- Sem regressão dos fluxos existentes.
- Evidências de teste documentadas no PR.
- Nenhuma publicação ou implantação em produção sem aprovação explícita.

## 14. Restrições específicas deste repositório

- Respeitar `AGENTS.md`: não editar migrations, schema gerenciado pelo Lovable, arquivos gerados ou segredos.
- O adaptador legado em `src/lib/firebase.ts` não deve ser interpretado como uso do serviço Firebase; confirmar cada fluxo contra Supabase/Lovable Cloud.
- Preservar tabelas e identificadores existentes; mudanças de banco dependem do fluxo autorizado do Lovable.
- Toda alteração deve ocorrer em branch e PR, sem merge automático.

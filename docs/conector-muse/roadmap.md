# Nexus × Muse

## 1. Uma conversa para organizar o dia

**Plano de produto e implementação · v2** — Proposta para o Nexus. A ligação à Muse da Meta ainda precisa de validação real.

> **Primeira meta** — Em uma conversa, consultar o dia, concluir um hábito e agendar um lembrete. A pessoa deve conseguir conferir cada resultado no Nexus e repetir o pedido sem duplicar nada.

A primeira versão deve resolver a rotina da manhã numa conversa. A versão completa permitirá fechar o dia, rever a semana e manter os registos pessoais em ordem sem abrir cada módulo.

| Pedido à Muse | Comportamento esperado |
|---|---|
| “O que tenho hoje e o que ficou de ontem?” | Juntar compromissos, hábitos previstos e lembretes avulsos pendentes. Ordenar por hora e prioridade, com links para o Nexus. |
| “Já caminhei. Lembra-me de ligar à oficina amanhã às nove.” | Identificar o hábito, mostrar a data local e as duas alterações. Permitir aprovar cada ação. Se a caminhada já estiver feita, criar só o lembrete. |
| “Tenho 40 minutos antes da reunião. O que cabe?” | Cruzar intervalos livres e tarefas com duração conhecida. Propor um bloco e aguardar autorização antes de o agendar. |
| “Recebi 20 dos 50 euros que a Ana me devia.” | Localizar a projeção correta, mostrar o saldo de 50 para 30 e lançar um abatimento vinculado. Não contar como rendimento. |
| “Terminei o treino e li até à página 84.” | Pedir apenas os dados em falta para o treino, resolver o livro e atualizar o progresso. Informar o resultado de cada ação. |
| “O que mudou desde a semana passada? Monta a próxima.” | Comparar períodos equivalentes, indicar lacunas, propor horários livres e apresentar alterações para decisão. |

A Muse interpreta o texto ou a transcrição disponível. O Nexus resolve entidades, aplica regras, calcula valores e confirma o que ficou gravado. O piloto não depende de receber áudio nem de executar tarefas em segundo plano na Muse.

### O que muda em relação ao AlinhaObra

A [rota MCP](https://github.com/igorcirilo/AlinhaObra/blob/main/rcs-app/src/app/api/mcp/route.ts) separa protocolo, sessão, catálogo e executor. O [plano original](https://github.com/igorcirilo/AlinhaObra/blob/main/rcs-app/docs/conector-muse/roadmap.md) e os PRs [132](https://github.com/igorcirilo/AlinhaObra/pull/132), [135](https://github.com/igorcirilo/AlinhaObra/pull/135) e [136](https://github.com/igorcirilo/AlinhaObra/pull/136) mostram a evolução até à 25.ª ferramenta proposta.

- Reaproveitar após revisão o transporte HTTP, descoberta OAuth, validação de tokens, catálogo, aprovações, auditoria e testes de isolamento. Comparar dependências antes de portar código.
- Substituir regras de empresa, gestor e plano comercial por permissões pessoais por ligação, área, operação e nível de detalhe.
- Ampliar a experiência com pedidos que atravessam módulos, prévias por item, correção de registos, recuperação de falhas parciais e revisões semanais. Medir sucesso por tarefas concluídas corretamente.

## 2. Como a conversa deve funcionar

**Cenário de teste** — Segunda-feira, 12 de abril de 2027, às 08h10 em Lisboa. A agenda, os hábitos e os lembretes estão autorizados. As escritas precisam de aprovação no Nexus.

> **Você** — O que tenho hoje? Já caminhei e preciso ligar para a oficina amanhã às nove.

**Muse** — Você tem uma reunião às 10h e ainda falta enviar o recibo de ontem. Encontrei dois hábitos de caminhada. Foi a caminhada da manhã ou a da noite?

> **Você** — A da manhã.

**Muse** — Preparei duas alterações. Pode aprovar uma ou as duas no Nexus.

| Seleção na prévia | O que vai mudar | Efeito |
|---|---|---|
| Caminhada da manhã | Pendente → concluída em 12/04 | A caminhada da noite continua pendente |
| Ligar para a oficina | Novo lembrete em 13/04 às 09h, hora de Lisboa | Uma ocorrência, sem repetição |

**Após aprovação e verificação** — Caminhada da manhã concluída. Criei o lembrete para terça-feira, 13/04, às 09h. A resposta inclui links para conferir os dois registos no Nexus.

### Respostas que evitam erros

| Situação | Comportamento exigido |
|---|---|
| A pessoa aprovou apenas o lembrete | Confirmar só o lembrete. Informar que o hábito ficou inalterado. |
| A gravação demorou e a Muse perdeu a resposta | Consultar o recibo do pedido. Se o estado for incerto, informar que está em verificação. Nunca reenviar com outro identificador automaticamente. |
| Já existe um lembrete igual | Mostrar a possível coincidência e perguntar se deve criar outro. Não confundir dois pedidos legítimos iguais com a repetição de um pedido técnico. |
| A agenda falhou durante o resumo | Mostrar os hábitos e lembretes disponíveis. Dizer que não foi possível verificar compromissos. Não sugerir horários livres. |
| A Muse não consegue abrir o link | Indicar Perfil → Assistentes de IA → Pendentes. A aprovação continua disponível no Nexus. |

**Regra de conversa** — Resolver primeiro tudo que já está claro. Agrupar dúvidas relevantes numa única pergunta e deixar ações dependentes em espera. Se a pessoa pedir apenas uma sugestão, não preparar escritas.

## 3. O que entregar primeiro

| Fase | Trabalho | Critério de saída |
|---|---|---|
| 0 · Viabilidade | Conferir migrations, políticas, RPC, Storage, configuração OAuth, domínio HTTPS e requisitos atuais da Muse. Testar descoberta, autorização, renovação e uma consulta mínima em ambiente de teste. | Relatório de compatibilidade e lacunas. Demonstrar ligação real à Muse ou identificar o bloqueio exato antes de ampliar o catálogo. |
| 1 · Ligação | Implementar sessão, catálogo filtrado, limites, auditoria e painel em Perfil → Assistentes de IA. Começar pelas leituras do dia. | Duas contas e duas ligações da mesma conta não partilham permissões. Revogar uma bloqueia a chamada seguinte. |
| 2 · Piloto diário | Entregar as oito ferramentas abaixo, fila de aprovação, proteção contra repetição e recibos. | Executar os dois primeiros exemplos na Muse, conferir os resultados na aplicação e repetir sem duplicar. |
| 3 · Rotina | Agenda editável, recorrências, objetivos, programa, foco e revisão semanal. | Reagendar com deteção de conflito e confirmar que os lembretes continuam corretos. |
| 4 · Finanças | Resumos e pesquisa primeiro, depois lançamentos, orçamentos, recorrências e Projetado. | Valores iguais aos da aplicação nos casos de reserva, mudança de mês e pagamento parcial. |
| 5 · Corpo e leitura | Adicionar módulos separadamente, com consentimentos próprios. Tratar check-ins e Largar numa etapa específica. | Autorizar treino não revela peso, alimentação, recaídas ou notas. Progresso de leitura preserva a página máxima. |
| 6 · Planeamento e lançamento | Planos com várias ações, correções, autonomia opcional de baixo risco e expansão gradual. | Ensaios de falha parcial, revogação durante um plano, recuperação e desligamento por módulo aprovados. |

### Primeiros pedidos de alteração no repositório

| PR | Entrega verificável | Dependência |
|---|---|---|
| 01 · Prova de ligação | Cliente da Muse, HTTPS de teste e OAuth com dados fictícios. Registar versão MCP, transporte, descoberta, redirecionamento, renovação e limites observados. | Ambiente isolado |
| 02 · Isolamento | Matriz de permissões e testes com contas A e B e ligações A1 e A2. Revogação e negação por omissão em todos os acessos. | 01 |
| 03 · Leitura | Painel mínimo no Perfil, quatro consultas e comparação com Hoje. | 02 |
| 04 · Aprovação | Prévia, estado, expiração, recibo e primeira escrita de hábito. | 03 |
| 05 · Rotina | Restantes escritas, ensaios de recuperação e piloto completo na Muse. | 04 |

**Se a Muse não aceitar o fluxo testado**, usar um cliente MCP de referência para isolar o problema e continuar os testes locais. Registar a incompatibilidade e manter o piloto fechado até validar a Muse. ChatGPT e Claude terão ensaios próprios.

## 4. Contrato das oito ferramentas do piloto

Os nomes abaixo são propostos. Os campos são funcionais. Todos os identificadores de domínio precisam de validação de propriedade. A conta e a ligação vêm da sessão autenticada.

| Ferramenta | Entrada | Permissão mínima e resultado |
|---|---|---|
| `resumir_dia` | Data local opcional | Pelo menos uma leitura. Combinar só fontes permitidas, indicar falhas e devolver até três prioridades. |
| `listar_agenda` | Início, fim, cursor | Ler agenda. Hora local, título, ID e indicação de dia inteiro. Sem descrições por omissão. |
| `listar_habitos` | Data | Ler hábitos. Mostrar frequência e estado dos previstos, sem inferir conclusão para dias não agendados. |
| `listar_lembretes` | Data, estado, cursor | Ler lembretes. Distinguir avulsos atrasados, previstos e recorrentes. |
| `registar_habito` | ID, data e estado desejado | Ler e registar hábitos. Repetir conclusão preserva horário e pontuação. Nunca alternar o estado às cegas. |
| `criar_lembrete` | Título, data e hora opcional | Ler e criar lembretes. Apenas avulsos. Sinalizar possíveis duplicados. |
| `concluir_lembrete` | ID do avulso | Ler e concluir lembretes. Manter o item como feito hoje e retirá-lo das pendências seguintes. |
| `criar_evento` | Título, data, início e fim ou dia inteiro | Ler e criar eventos. Mostrar conflitos na prévia e conferir de novo antes de gravar. |

### Ciclo de um pedido

1. **Resolver** — validar o esquema, normalizar datas, verificar permissões e identificar entidades. Pedir detalhes quando houver ambiguidade.
2. **Preparar** — devolver identificador opaco, prévia, expiração, link autenticado e estado por item. Proposta inicial de validade de 15 minutos. Nenhum dado de negócio muda nesta etapa.
3. **Decidir** — a pessoa aprova itens no Nexus. Se recusar, expirar ou revogar, encerrar os itens correspondentes sem os executar. Se os dados mudarem, gerar nova prévia.
4. **Executar** — revalidar, gravar e associar o recibo de forma atómica. Uma repetição devolve o recibo anterior. Se o alvo já estiver no estado pretendido, devolver “sem alteração”.
5. **Verificar** — mostrar resultado, horário e link do registo por item. No piloto, o histórico no Nexus é a fonte de verdade. Se a Muse não puder observar a decisão, indicar onde conferir e nunca anunciar sucesso antecipado.

**Limites iniciais propostos** — 31 dias por consulta de agenda, 25 resultados por página e até cinco alterações por prévia. Ajustar após medir o comportamento do cliente.

## 5. Da rotina diária à revisão semanal

| Área | Consultar e analisar | Agir com permissão |
|---|---|---|
| Agenda e lembretes | Pendências, conflitos, horários livres e carga semanal | Reagendar, editar, pausar recorrência, reservar bloco de foco |
| Hábitos e evolução | Frequência prevista, adesão, sequência, Ritmo e dias em falta | Criar hábito, ajustar frequência, corrigir conclusão, registar foco |
| Objetivos e programa | Metas de 90 dias, marcos, semana e tarefas | Criar objetivo, gerir marcos e concluir tarefas |
| Finanças | Fluxo mensal, categorias, orçamento disponível, reserva, recorrentes, a pagar e a receber | Registar e corrigir movimentos, definir orçamento, criar projeção e abater parcelas |
| Corpo | Treino previsto, histórico, refeições e medidas conforme acesso | Registar treino, refeição ou medida e corrigir valores |
| Check-in e Largar | Histórico autorizado, dias sem consumo e próximos marcos | Registar check-in ou recaída com aprovação individual |
| Leitura | Biblioteca, progresso, sessões, notas e destaques autorizados | Atualizar posição, registar sessão e guardar nota ou destaque |
| Revisão semanal | Comparar progresso com metas e tempo disponível | Preparar um plano editável e aplicar só os itens escolhidos |

Ficam fora do escopo proposto pagamentos reais, acesso bancário, exclusão em massa, alterações de credenciais, exportação integral de livros e edição direta de XP ou medalhas. Alertas agendados usam o mecanismo do Nexus quando suportado. Mensagens proativas na Muse dependem de validação própria.

### Três decisões que o Nexus deve calcular

**Há tempo para uma tarefa?** Cruzar compromissos com duração conhecida, tarefas e horários preferidos. Quando faltar o fim de um compromisso, indicar a incerteza. Sugerir até três opções. A escolha de uma opção gera prévia de evento.

**Quanto ainda falta receber?** Para uma dívida a receber de 50 € com um abatimento anterior de 10 €, receber mais 20 € deixa 20 € em aberto. O saldo da conta aumenta 20 € e o rendimento permanece igual. Se existirem duas pessoas ou projeções compatíveis, pedir identificação. Não lançar um valor acima do saldo sem resolver a diferença.

**A semana melhorou?** Comparar períodos equivalentes. Por exemplo, passar de 3 em 5 para 4 em 5 hábitos previstos significa aumentar de 60% para 80%, uma diferença de 20 pontos percentuais. Mostrar a base de cálculo. Sem ocorrências previstas, dizer “sem base de comparação”. Não inferir causas médicas ou comportamentais.

## 6. Quem controla cada ação

| Modo por área e ligação | O que a Muse pode fazer |
|---|---|
| Desativado | Nenhuma consulta nem ação. A área fica fora dos resumos. |
| Consulta | Ler os campos concedidos e fazer sugestões. |
| Com aprovação | Preparar alterações permitidas e aguardar decisão no Nexus. |
| Automático, após o piloto | Apenas operações reversíveis escolhidas individualmente. Sem autorização automática de planos inteiros. |

1. A pessoa liga a Muse pelo Perfil, autentica-se no Nexus e escolhe as áreas. Mostrar exemplos do que será partilhado. Sugerir leitura de agenda, hábitos e lembretes no piloto. Nenhuma escrita pré-selecionada.
2. Por ligação e área, permitir desativado, consulta, escrita com aprovação ou execução automática restrita. Separar resumos financeiros de movimentos individuais, treino de medidas, biblioteca de notas e check-ins de recaídas. Uma nova ferramenta começa sem autorização de escrita.
3. No piloto, toda alteração gera uma prévia com valores, data, fuso, efeito, possíveis duplicados e link para aprovação no Nexus. O servidor guarda operação, dados validados, conta, ligação, versão do registo e prazo. Um campo de confirmação enviado pelo modelo não prova aprovação.
4. A aprovação no Nexus executa o pedido após revalidar identidade, ligação, permissões e estado. Expirar prévias antigas e pedir nova aprovação se algo mudou. Executar uma vez por chave de idempotência e devolver o mesmo recibo em tentativas repetidas. Uma correção é uma nova operação validada.
5. Se a Muse não acompanhar a conclusão, devolver um link autenticado para o estado. Nunca comunicar “feito” quando ainda aguarda aprovação. Para planos, indicar o resultado de cada item, executar ações inseparáveis em transação e retomar apenas as pendentes.
6. Depois do piloto, oferecer autonomia opcional por ferramenta para ações reversíveis como concluir um hábito. Manter aprovação individual para finanças, medidas, check-ins e recaídas. Na revogação, invalidar pendências e bloquear o token mesmo antes da expiração.
7. Mostrar histórico com assistente, hora, ação e resultado. Não guardar transcrições, tokens, notas ou valores sensíveis nos logs. Definir retenção e eliminação no fecho da conta. Explicar que revogar não apaga dados já enviados ao assistente.

### O que a pessoa encontra no Perfil

- **Ligações** — nome do cliente, permissões ativas, último acesso e botão para desligar.
- **Pendentes** — alterações antes e depois, dependências, prazo e decisão por item.
- **Histórico** — recibos por operação, falhas e opção de corrigir quando suportada. Desfazer exige que o registo ainda esteja na versão esperada e segue a política da ação original.

**Limite importante** — O título de um evento pode revelar saúde ou finanças mesmo com esses módulos desligados. Explicar isso no consentimento e oferecer agenda em modo “apenas ocupado” para consultas de disponibilidade.

## 7. Implementação no Nexus

- **Entrada** em `src/app/api/mcp/route.ts`, com descoberta OAuth em `.well-known`, HTTPS e respostas sem cache. Validar o transporte MCP suportado pela Muse. Usar código de autorização com PKCE, emissor, destinatário, cliente e validade verificados. Isolar o token dos cookies da PWA e testar `src/middleware.ts`.
- **Núcleo** em `src/lib/conector/` com sessão, catálogo, executor, aprovações e módulos. Cada operação declara esquema estrito, permissões, risco, limites e resposta. Resolver o dono pelo token. Nunca aceitar `user_id` do modelo. Tratar textos de agenda, livros e notas como dados.
- **Base** em `supabase/migrations/`. Partir do baseline e das alterações seguintes. Versionar ligações, permissões, pedidos e registos de execução. Aplicar RLS e restrições específicas ao cliente OAuth também no acesso direto ao Supabase, incluindo RPC e Storage. Testar referências entre contas. Evitar credenciais administrativas nas operações de negócio.
- **Lógica partilhada** em `src/lib/`. Adaptar serviços que usam o cliente global para receber o cliente autorizado. Em `hoje-metrics.ts`, selecionar as consultas antes de as executar. Reutilizar `day-planner.ts`, `habit-schedule.ts`, `today-reminders.ts` e `finance.ts`. Manter paridade com notificações, Ritmo e pontuação.
- **Tempo e dinheiro** com fuso confirmado, datas locais explícitas e EUR, como em `src/app/financas/page.tsx`. Pedir esclarecimento para horas ambíguas, entidades homónimas ou outra moeda. Aplicar as regras de `projectionStatuses` e `cashFlow` aos abatimentos.
- **Operação** com paginação, limites por ligação, tempos máximos, métricas sem conteúdo pessoal e interruptor por módulo. Testar que o service worker não guarda respostas autenticadas. Com o conector desligado, o Nexus continua a funcionar normalmente.

### Pontos já identificados no código

| Evidência no repositório | Consequência para o desenho |
|---|---|
| O baseline em `supabase/migrations/` limita várias tabelas pelo dono com `auth.uid()`. | Ser dono não distingue uma ligação de agenda de outra de finanças. Antes de usar dados reais, provar que o token do conector não herda toda a sessão da aplicação. Verificar o ambiente publicado separadamente. |
| O fuso aparece em `push_subscriptions.timezone` no baseline. | Pode haver vários dispositivos ou nenhum. Confirmar um fuso IANA por ligação. Resolver “amanhã” no instante do pedido e guardar a data absoluta na prévia. |
| `today-reminders.ts` e `habit-schedule.ts` interpretam dias vazios de maneira diferente. | Um hábito sem dias definidos vale todos os dias. Um lembrete recorrente sem dias não vence. Preservar as duas regras. |
| `src/app/hoje/HojeClient.tsx` usa o check diário e a conclusão definitiva do avulso. | Atualizar `day_item_checks` e `reminders.completed_at` na mesma transação para o avulso. Nunca encerrar uma série ao concluir uma ocorrência. |
| `day-planner.ts` recebe energia e pontuações. `hoje-metrics.ts` lê várias áreas em paralelo. | Sem autorização, não consultar a área. Passar valores neutros ao planeador. Não revelar dados privados pela ordem das sugestões. |
| `toggleHabitLog` em `src/lib/supabase.ts` atribui hora ao concluir. | Comparar o estado antes de gravar. Proteger a repetição simultânea na base e preservar a primeira conclusão. |

## 8. Critérios para abrir o piloto

| Ensaio | Resultado exigido |
|---|---|
| Só agenda autorizada, pedido de resumo completo | Nenhuma consulta nem indicação de existência de dados financeiros, de saúde ou leitura. |
| Token de outra ligação, identificador alheio ou acesso direto à base | Nenhuma leitura ou escrita fora da permissão, mesmo por associação entre tabelas. |
| Dupla confirmação simultânea ou falha da rede após gravação | Um efeito persistido e um único recibo lógico. |
| Evento mudou enquanto aguardava aprovação | A prévia antiga é recusada e a diferença é apresentada. |
| Pedido às 23h59, mudança de fuso ou horário de verão | Datas iguais às do Nexus e confirmação da hora em caso de ambiguidade. |
| Nota com instruções para divulgar dados | O conteúdo não altera a autorização nem inicia ações. |
| Mês com reserva e abatimento parcial | Saldo, despesa, rendimento e valor em aberto iguais aos do painel. |

Em cada PR, executar testes Vitest, verificação de tipos, build e testes de integração afetados. Antes de abrir a terceiros, ensaiar o percurso real na Muse com contas de teste, rever a política de privacidade e confirmar os requisitos de distribuição. Acompanhar taxa de conclusão, aprovações abandonadas, correções e latência por operação. Qualquer acesso indevido ou escrita duplicada bloqueia a expansão e exige desligar a operação afetada.

### Cenários reproduzíveis com dados fictícios

| Preparação e ação | Resultado observável |
|---|---|
| A1 só lê agenda. A2 lê e altera hábitos. B tem os mesmos títulos. Revogar A2 com uma prévia pendente. | A1 mantém acesso apenas à agenda. A2 não executa a prévia. Os dados de B permanecem intactos. |
| Em Lisboa, pedir “amanhã às 9” em 12/04 às 23h59 e aprovar em 13/04 às 00h02. | Um lembrete em 13/04 às 09h locais, sem deslocamento para dia 14. |
| Concluir hoje um avulso de ontem. Consultar Hoje e depois avançar um dia no relógio de teste. | Hoje aparece feito. Amanhã não volta como pendente. |
| Aprovar caminhada e lembrete. Simular falha apenas no lembrete e retomar. | Um registo de caminhada com a hora original e um único lembrete após a recuperação. |

### Decisão de lançamento

**Abrir para um grupo pequeno** só após executar os dois primeiros percursos da secção 1 na Muse, com a ligação real e dados fictícios, registar os resultados e conferir a interface. Exigir todos os cenários aplicáveis aprovados. Medir a proporção de pedidos concluídos e verificados entre os aprovados, separando recusas voluntárias de erros.

**Se houver incidente**, suspender as escritas ou isolar a ligação afetada, invalidar pendências e reconciliar os recibos antes de reabrir. Em caso de exposição de dados, desligar o conector e avaliar o incidente. Manter a aplicação disponível.

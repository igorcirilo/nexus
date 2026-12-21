# Conector Nexus · Operação e validação

## Ligar o primeiro cliente

1. Na aplicação de destino, adicionar um servidor MCP remoto com OAuth. No domínio principal, o endereço é `https://nexus301.vercel.app/api/mcp`. O cliente deve suportar HTTPS, POST com respostas JSON, descoberta, registo de cliente com retorno HTTPS e autorização com PKCE S256.
2. Entrar no Nexus, conferir o domínio apresentado e recusar se o pedido não tiver sido iniciado por si. Durante o piloto, a primeira autorização exige um convite individual. Um convite não dá acesso à conta nem substitui o login.
3. Confirmar o fuso e ativar as áreas necessárias. Começar com a consulta da agenda, de hábitos e de lembretes. Testar “O que tenho hoje?” e comparar com Hoje. Ativar escrita com aprovação apenas quando a leitura estiver correta.
4. Pedir “Concluí a caminhada e amanhã às nove quero ligar para a oficina”. Abrir Perfil → Assistentes de IA → Pedidos. Aprovar cada item pretendido. A aprovação grava a alteração. Conferir os recibos e a aplicação. Usar Atualizar para obter pedidos que chegaram com o painel aberto.
5. Revogar a ligação. A chamada seguinte deve pedir nova autorização. A revogação não apaga o histórico no assistente externo.

## Configuração OAuth

Abrir `/api/mcp` no navegador mostra um guia em `/oauth/configurar`. Um pedido de autorização com os parâmetros OAuth é encaminhado para `/oauth/authorize`. Clientes MCP sem token continuam a receber o desafio HTTP 401 com a localização dos metadados para iniciar a descoberta.

| Campo | Valor no domínio principal |
|---|---|
| Servidor MCP | `https://nexus301.vercel.app/api/mcp` |
| Autorização | `https://nexus301.vercel.app/oauth/authorize` |
| Token | `https://nexus301.vercel.app/oauth/token` |
| Registo | `https://nexus301.vercel.app/oauth/register` |
| Âmbito | `nexus` |
| PKCE | `S256` |

Preferir o registo dinâmico. Se o assistente exigir um ID e um segredo manuais, abrir “A Muse pede credenciais manuais?” no guia, indicar o URL de retorno exato fornecido pelo cliente e escolher o método adequado. São suportados `none`, `client_secret_basic` e `client_secret_post`. O convite é usado apenas no consentimento do Nexus. As credenciais de registo não dão acesso aos dados sem o OAuth e as permissões por ligação.

## O que o servidor garante

O catálogo fica em `src/lib/conector/catalogo.ts`. Uma área começa desativada. Apenas registar o estado de um hábito ou concluir um avulso admite automatização individual. Os restantes pedidos precisam de decisão no Nexus. Para uma conversa com várias ações, o cliente envia chamadas separadas com uma chave `pedido` por ação. Aguardar o recibo da primeira antes de iniciar uma ação dependente. Não há transação distribuída entre chamadas. Não há processamento de áudio no servidor, pagamento bancário nem envio proativo pela Muse.

Para planear a semana, pedir primeiro a comparação de hábitos com `rever_semana` e, se autorizado, os objetivos com `listar_objetivos`. Usar `horarios_livres` com `semana=true`, data de início, janela, duração e título. O servidor sugere no máximo um bloco por dia e identifica os dias incompletos. Ajustar as opções na conversa antes de enviar os pedidos de criação de eventos.

Cada decisão revalida o estado do alvo no banco. Um pedido pendente expira em 15 minutos. Uma ligação aceita até cinco pedidos pendentes e 60 chamadas MCP por minuto. Repetir uma chave com os mesmos argumentos recupera o estado original. Trocar os argumentos exige uma chave nova. Um pedido desatualizado exige uma nova prévia. Em caso de dúvida, usar `consultar_pedido` antes de repetir. Os recibos apontam para o módulo correspondente. A correção de uma alteração é uma nova operação ou uma edição no Nexus.

A autorização usa o login Supabase da pessoa no painel e tokens opacos próprios do conector para MCP. Os tokens externos não funcionam como JWT do Supabase. O código de autorização é de utilização única e dura três minutos. O token de acesso dura 30 minutos, a renovação é rotativa e a ligação expira após 30 dias. A troca de token invalida o anterior. O endereço de retorno é associado ao identificador do cliente com HMAC e comparado de forma exata. Registo aberto não comprova a identidade do operador. A pessoa deve reconhecer o domínio antes de autorizar.

A função de entrada `public.nexus_connector` exige o segredo do servidor, mesmo para utilizadores autenticados. Nunca o incluir em código público, `NEXT_PUBLIC_*`, logs, mensagens ou no cliente MCP. A função usa SQL estático e só deriva o titular da sessão autenticada ou da ligação verificada. As tabelas privadas não têm políticas para clientes diretos. A migração é aditiva. As operações financeiras de Projetado reutilizam as funções da aplicação.

## Configuração noutro ambiente

- Aplicar as migrations do Nexus em ordem. A migração `conector_muse` requer as tabelas da aplicação e as funções de Projetado. O serviço começa fechado sem configuração.
- Usar um segredo aleatório de 32 bytes ou mais em `NEXUS_MCP_KEY` no servidor. Preencher `nexus_mcp.config` com o SHA-256 hexadecimal do texto do segredo em `key_hash`, `enabled=true` e `pilot=true`. Para cada participante inserir apenas o SHA-256 hexadecimal do convite em `nexus_mcp.invites.hash`. Convites não usados expiram em 14 dias.
- Configurar `NEXUS_MCP_ORIGIN` sem barra final se o domínio for diferente do principal. Não partilhar chave nem banco de produção com ambientes de teste. Usar as duas variáveis públicas Supabase já usadas pelo Nexus.
- Com pg_cron, `nexus-mcp-retencao` chama `nexus_mcp.cleanup()` de cinco em cinco minutos. Na sua ausência programar a mesma chamada. Os argumentos e a prévia são limpos na decisão ou após expiração. Os metadados de acesso duram até 30 dias. Os recibos ficam associados à ligação até 30 dias após revogação ou expiração.
- Testar localmente com `npm test -- src/lib/conector`, `npm run typecheck`, `npm run lint` e `npm run build`. Os testes com PGlite criam contas fictícias e usam as migrations reais, substituindo apenas infraestrutura do Supabase.

## Suspender e recuperar

Para suspender de imediato, executar `update nexus_mcp.config set enabled=false;` com uma conta administrativa. Isto desliga o conector e preserva o restante Nexus. Para retirar só módulos, definir `NEXUS_MCP_DISABLED` com as chaves do catálogo separadas por vírgula e publicar de novo. Em caso de incidente, invalidar as ligações afetadas, cancelar pendências, rodar a chave se necessário e reconciliar os recibos antes da reativação.

Manter o piloto restrito até validar o cliente Muse, as permissões e os resultados na aplicação. A compatibilidade com outros clientes depende das capacidades OAuth e MCP de cada um.

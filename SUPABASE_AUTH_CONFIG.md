# Configurar Supabase para Email + Password

## Passo 1 — Activar Email Provider

1. Vai a **Supabase Dashboard → Authentication → Providers**
2. Clica em **Email**
3. Garante:
   - ✅ "Enable Email provider" = ON
   - O Nexus aceita confirmação por e-mail e entrada imediata. Mantenha a política do projeto.

## Passo 2 — Conferir URLs de retorno

Em Authentication → URL Configuration, para o Nexus em produção, confirme o domínio `https://nexus301.vercel.app`. Se o projeto for partilhado, preserve a Site URL e as entradas dos restantes serviços. Autorize os dois destinos do Nexus em Redirect URLs caso ainda não estejam cobertos.

```
https://nexus301.vercel.app/auth/confirmar
https://nexus301.vercel.app/auth/recuperar
```

O modelo de e-mail deve utilizar `{{ .ConfirmationURL }}`. Abra o link no mesmo navegador que iniciou o pedido para concluir a troca PKCE. Use um projeto de teste para desenvolvimento local.

## Passo 3 — Desactivar magic link (opcional)

O código já não usa magic link. Se quiseres desactivar completamente:
1. **Authentication → Settings**
2. "Allow passwordless sign-in via email" → OFF

## Passo 4 — Permitir novos registos

1. **Authentication → Settings**
2. "Enable signups" → ON (aberto) ou OFF (só convites)

## Para convidar utilizadores manualmente

1. **Authentication → Users → Invite user**
2. Introduz o email → o utilizador recebe email para criar password

## Política de passwords

Por defeito o Supabase exige mínimo 6 caracteres.
Para alterar: **Authentication → Settings → Password minimum length**

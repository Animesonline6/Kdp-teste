# Agente gerador de livro infantil (capa + 24 páginas/dia, A4)

## Como funciona (versão em fila, cabe no plano gratuito da Vercel)

Cada função da Vercel Hobby tem só 10s de execução, e gerar 25 imagens de uma vez estoura isso.
A solução é uma fila: cada chamada gera **1 imagem só** e dispara a próxima via **Upstash QStash**
(fila serverless gratuita — 500 mensagens/dia no free tier, mais que suficiente).

```
Cron diário (9h)
  → /api/cron/iniciar-livro          (gera história + 24 prompts, grava no Supabase)
    → QStash dispara /api/worker/gerar-item (capa)
      → QStash dispara /api/worker/gerar-item (página 1)
        → ... página 2, 3, ..., 24 ...
          → QStash dispara /api/worker/montar-pdf
            → baixa capa + 24 imagens, monta PDF A4 exato, sobe pro Storage
```

Cada etapa demora só o tempo de 1 chamada ao Gemini (poucos segundos) — bem dentro do limite gratuito.

## Setup

### 1. Instalar dependências
```bash
npm install @google/genai @supabase/supabase-js pdf-lib @upstash/qstash
```

### 2. Copiar os ficheiros
- `api/cron/iniciar-livro.ts` → `api/cron/`
- `api/worker/gerar-item.ts` e `api/worker/montar-pdf.ts` → `api/worker/`
- `lib/temas.ts` e `lib/qstash.ts` → `lib/`
- `vercel.json` → raiz (junta com o teu se já existir um)

### 3. Correr o `schema.sql` no SQL Editor do Supabase
Cria as tabelas e o bucket `livros-infantis` (público).

### 4. Criar conta grátis no Upstash e uma fila QStash
1. https://console.upstash.com/qstash (login grátis)
2. Copia o `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY` e `QSTASH_NEXT_SIGNING_KEY`

### 5. Variáveis de ambiente na Vercel
| Nome | Onde obter |
|---|---|
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey |
| `SUPABASE_URL` | Painel do Supabase → Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Painel do Supabase → Settings → API (service_role) |
| `CRON_SECRET` | String aleatória (ex: `openssl rand -hex 32`) |
| `QSTASH_TOKEN` | Console do Upstash QStash |
| `QSTASH_CURRENT_SIGNING_KEY` | Console do Upstash QStash |
| `QSTASH_NEXT_SIGNING_KEY` | Console do Upstash QStash |
| `SITE_URL` | URL pública do teu site na Vercel (ex: `https://teusite.vercel.app`) |

### 6. Testar manualmente
```bash
curl -X POST https://teusite.vercel.app/api/cron/iniciar-livro \
  -H "Authorization: Bearer TEU_CRON_SECRET"
```
Depois acompanha a tabela `livros_infantis` e `livro_paginas` no Supabase — as imagens vão
aparecendo uma a uma ao longo de ~1-2 minutos, e o `pdf_url` fica preenchido no final.

## Notas
- **Custo**: 25 imagens/dia (`gemini-2.5-flash-image`) + 1 chamada de texto (`gemini-2.5-flash`). Confere o preço atual em ai.google.dev.
- **A4 exato**: imagens em retrato (3:4, proporção suportada mais próxima) esticadas para 595×842pt no PDF final.
- **Consistência visual**: se quiseres mais controlo sobre a aparência dos personagens entre páginas, dá pra passar a imagem da capa como referência nos prompts seguintes (o modelo suporta edição de imagem com imagem de entrada).
- **Falha numa página**: o QStash tem retry automático (configurado para 3 tentativas) — se uma etapa falhar, ele tenta de novo sozinho antes de desistir.

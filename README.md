# Client Prospect

Prospecção de clientes com IA + CRM. Um produto Veiga Softwares.

- **Página de vendas** (`/`): apresentação, recursos e planos.
- **App** (`/app`): login, cadastro, esqueci minha senha e nova senha.
- **Prospectar**: 282 nichos em 14 grupos, busca por cidade/UF, até 60 empresas por busca, com telefone, WhatsApp (detecta celular), e-mail, site, endereço e nota do Google. O botão "Buscar e-mails e WhatsApp nos sites" visita o site de cada empresa.
- **Excel**: baixa a lista da busca, o CRM ou os clientes.
- **CRM**: funil (Novo, Contatado, Negociando, Proposta, Ganho, Perdido) com arrastar e soltar, ficha da empresa, histórico de contatos, valor, próxima ação, abordagem com IA (nota de 0 a 100, resumo e mensagem de WhatsApp ou e-mail) e o botão **"Adicionar aos meus clientes"**. Registrar uma venda também transforma a empresa em cliente.
- **Clientes**: lista com total vendido para cada cliente.
- **Painel**: empresas, contatadas, em negociação, clientes, conversão, vendas, funil, nichos campeões, próximas ações e atividade recente.

Stack: HTML/CSS/JS sem build + funções da Vercel (`/api`) + Supabase (login e banco).

## Configuração (uma vez)

### 1. Supabase (login e banco, grátis)
1. Crie um projeto em https://supabase.com.
2. Em **SQL Editor → New query**, cole o conteúdo de `supabase/schema.sql` e clique em **Run**.
3. Em **Authentication → URL Configuration**, coloque em *Site URL* o endereço do app na Vercel (ex.: `https://client-prospect.vercel.app`) e adicione `https://SEU-DOMINIO/app` em *Redirect URLs*. É isso que faz o link de "esqueci minha senha" voltar para o app.
4. Em **Project Settings → API**, copie a *Project URL* e a chave *anon public*.

### 2. Vercel — variáveis de ambiente (Settings → Environment Variables)
| Nome | Obrigatória | Para quê |
|---|---|---|
| `SUPABASE_URL` | sim | URL do projeto Supabase |
| `SUPABASE_ANON_KEY` | sim | chave *anon public* do Supabase |
| `GOOGLE_PLACES_API_KEY` | recomendada | busca no Google (mais empresas e telefones). Sem ela, usa o OpenStreetMap, que é grátis e tem menos dados. |
| `ANTHROPIC_API_KEY` ou `OPENAI_API_KEY` | opcional | IA para nota e mensagens. Sem ela, usa uma nota por regras e uma mensagem modelo. |
| `AI_MODEL` | opcional | troca o modelo de IA |

Depois de salvar as variáveis: **Deployments → ⋯ → Redeploy**.

### 3. Google Places (opcional)
No Google Cloud, ative a **Places API (New)**, crie uma chave e restrinja-a a essa API. O Google cobra por busca acima do crédito mensal gratuito: acompanhe em *Billing*.

## Ainda não implementado
- Cobrança dos planos (ex.: Mercado Pago/Stripe) e limite de buscas por plano.
- Envio automático em massa (de propósito: abordagem um a um, respeitando a LGPD e as regras do WhatsApp).

## Uso responsável
Os dados vêm de fontes públicas de empresas. Respeite a LGPD: aborde com mensagens individuais, identifique-se e remova quem pedir. Os termos do Google Maps Platform limitam o armazenamento de dados do Places. Para listas permanentes, prefira OpenStreetMap ou dados confirmados com a própria empresa.

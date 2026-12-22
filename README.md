# Client Prospect

Prospecção de clientes B2B por nicho, com CRM. Um produto Veiga Softwares. **Tudo em serviços gratuitos.**

## O que tem
- **Página de vendas** (`/`) com SEO: títulos, descrição, dados estruturados (SoftwareApplication e FAQ), perguntas frequentes e imagem de compartilhamento.
- **282 páginas de nicho** (`/prospeccao/clinica-odontologica`...) para aparecer no Google em buscas como "lista de clínicas odontológicas", com índice em `/prospeccao`, `sitemap.xml` e `robots.txt` automáticos.
- **Login próprio**: cadastro, entrar, esqueci minha senha (link por e-mail) e nova senha. Senhas criptografadas (scrypt), sem serviço pago.
- **Prospectar**: nicho + cidade/UF, até 60 empresas por busca, com telefone, WhatsApp (celular), e-mail, site e endereço. O botão "Buscar e-mails e WhatsApp nos sites" visita o site de cada empresa.
- **Assistente de abordagem (grátis, no navegador)**: nota de potencial de 0 a 100 e mensagem sugerida de WhatsApp ou e-mail, com várias versões. Não usa IA paga.
- **CRM**: funil com arrastar e soltar, ficha da empresa, histórico, valor, próxima ação e o botão **"Adicionar aos meus clientes"**. Registrar uma venda também transforma a empresa em cliente.
- **Clientes**, **Painel** (conversão, vendas, funil, nichos campeões) e **Excel** (busca, CRM e clientes).
- **Planos com Stripe** (Grátis 50, Pro 2.000 e Empresa 10.000 empresas por mês), com ativação automática por webhook.
- **LGPD**: páginas de Privacidade e Termos, exclusão de conta pelo próprio usuário e **nenhum envio em massa**. O app só mostra as empresas; cada usuário aborda uma por vez, pelo próprio WhatsApp ou e-mail.

## Custos: tudo grátis
| Serviço | Para quê | Plano grátis |
|---|---|---|
| Vercel (Hobby) | site e funções | grátis |
| Neon (pela Vercel) | banco de dados Postgres | grátis (0,5 GB) |
| OpenStreetMap | dados das empresas | grátis |
| Minha Receita (minhareceita.org) | CNPJ público da Receita Federal, por atividade e cidade | grátis |
| Brevo | e-mail de "esqueci minha senha" | grátis (300 e-mails/dia) |
| Stripe | pagamentos | sem mensalidade; taxa só por venda |

## Como colocar no ar

1. **Vercel**: importe o repositório `client_prospect` em vercel.com/new e clique em Deploy.
2. **Banco grátis**: no projeto da Vercel, vá em **Storage → Create Database → Neon** (plano Free) e conecte ao projeto. A variável `DATABASE_URL` é criada sozinha. As tabelas são criadas automaticamente no primeiro acesso.
3. **Variáveis** (Settings → Environment Variables):
   - `JWT_SECRET`: uma frase longa e aleatória (32+ caracteres). Ela protege os logins.
   - `SITE_URL`: o endereço final, ex.: `https://clientprospect.com.br`.
   - `BREVO_API_KEY` e `MAIL_FROM`: crie a conta grátis em brevo.com, valide o e-mail remetente (Senders) e gere a chave em SMTP & API.
4. **Redeploy** (Deployments → ⋯ → Redeploy).

### Pagamentos (Stripe)
1. No Stripe, crie dois produtos com preço mensal (Pro e Empresa) e um **Payment Link** para cada um. Em cada link, adicione o metadado `plan` = `pro` ou `empresa`.
2. Na Vercel: `STRIPE_LINK_PRO` e `STRIPE_LINK_EMPRESA` (URLs dos links). Opcional: `STRIPE_PORTAL_URL` (portal do cliente, para cancelar).
3. Em Stripe → Developers → Webhooks, crie o endpoint `https://SEU-SITE/api/stripe` com os eventos `checkout.session.completed`, `invoice.paid` e `customer.subscription.deleted`, e copie o segredo para `STRIPE_WEBHOOK_SECRET`.

### Opcional
- `GOOGLE_PLACES_API_KEY`: mais empresas e telefones. Tem cota grátis mensal, mas cobra acima dela. Sem a chave, o app usa só o OpenStreetMap.

## SEO: próximos passos fora do código
- Use um domínio próprio (`.com.br`) e cadastre-o no **Google Search Console**, enviando `https://SEU-SITE/sitemap.xml`.
- Consiga links de outros sites (Veiga Softwares, Ainulon, diretórios, artigos).
- Publique conteúdo útil com frequência, como guias de prospecção por nicho.
Ninguém garante o primeiro lugar no Google. O código entrega a base técnica; o resto vem com tempo, conteúdo e links.

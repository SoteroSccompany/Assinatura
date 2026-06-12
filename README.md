# Sistema de Assinatura de Contratos

Sistema completo para envio e assinatura eletrônica de contratos com **trilha de auditoria completa**. O remetente envia um PDF para um ou mais signatários, que assinam por um link único e seguro — **sem necessidade de cadastro**.

## Arquitetura

| Componente | Tecnologia |
|---|---|
| API | Node.js + TypeScript (Express) |
| Frontend | React (JavaScript puro, sem TypeScript) + Vite, servido por nginx |
| Banco de dados | MySQL 8 |
| Sessões e cache | Redis |
| Fila de e-mails | BullMQ (Redis) |
| E-mail (dev) | MailHog |
| Orquestração | Docker Compose |

## Como executar

```bash
docker compose up --build -d
```

Serviços disponíveis:

- **Frontend**: http://localhost:8080
- **MailHog** (caixa de e-mails de desenvolvimento): http://localhost:8025

O primeiro usuário cadastrado recebe o papel de **admin** (enxerga todos os documentos).

## Fluxo de uso

1. Cadastre-se e faça login.
2. Crie um documento: envie o PDF, defina título e adicione os signatários (nome + e-mail).
3. Cada signatário recebe um e-mail com link único (visível no MailHog em dev). O dono também pode copiar o link no painel.
4. O signatário abre o link, revisa o PDF, assina (desenhando ou digitando o nome) e aceita a declaração de assinatura eletrônica — sem precisar de conta.
5. Quando todos assinam, o documento é concluído e o dono é notificado.
6. A autenticidade pode ser conferida publicamente em `/verify` com o código de verificação do documento.

## Trilha de auditoria

Todos os eventos são registrados com **data/hora, IP, navegador (user-agent) e metadados**:

criação do documento, adição de signatários, enfileiramento/envio de e-mails, visualização da página de assinatura, visualização do PDF, assinatura, recusa, conclusão, cancelamento, lembretes e verificações de autenticidade.

Cada assinatura armazena também o **hash SHA-256 do PDF no momento da assinatura**, vinculando a assinatura ao conteúdo exato do documento.

## Segurança

- Autenticação por **sessão + cookie** (`httpOnly`, `SameSite=strict`), sessões armazenadas no Redis.
- Senhas com **bcrypt** (custo 12).
- O frontend é tratado como não confiável: **toda validação e autorização acontece na API** (zod + verificação de permissão por dono/admin em todas as rotas).
- Links de assinatura com **token aleatório de 256 bits** e expiração (30 dias).
- Proteção CSRF (SameSite strict + verificação de Origin), rate limiting nas rotas de autenticação e assinatura, headers de segurança via helmet.
- Upload restrito a PDF (verificação de mimetype **e** dos bytes mágicos do arquivo), limite de 10 MB.
- Arquivos servidos apenas para o dono autenticado ou para o portador do token de assinatura.

## Variáveis de ambiente relevantes (compose)

| Variável | Descrição |
|---|---|
| `SESSION_SECRET` | Segredo das sessões — **troque em produção** |
| `COOKIE_SECURE` | `true` quando servir via HTTPS |
| `APP_URL` | URL pública do frontend (usada nos links de e-mail) |
| `SMTP_HOST` / `SMTP_PORT` | Servidor SMTP (MailHog em dev) |

## Desenvolvimento local (sem Docker)

```bash
# API (requer MySQL e Redis acessíveis)
cd api && npm install && npm run dev

# Frontend (proxy /api -> localhost:3000)
cd frontend && npm install && npm run dev
```

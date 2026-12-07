# NOVA PLAY 0.8 — Revenda por créditos e extrato financeiro

Sistema de licenciamento com:
- Um administrador principal.
- Revendedores com login separado.
- Créditos pré-carregados pelo administrador.
- Cada código de cliente criado pelo revendedor consome exatamente 1 crédito.
- Regras limitadas: validade e número de dispositivos são definidos pelo administrador no cadastro do revendedor.
- O revendedor só vê os próprios clientes e não pode adicionar créditos, alterar regras, bloquear licenças nem administrar outros revendedores.
- O administrador pode cadastrar, bloquear/liberar revendedores, adicionar créditos e consultar todas as licenças.

## Acesso
- Painel do administrador: `/`
- Portal do revendedor: `/revenda.html`

## Configuração
Requisitos: Node.js 20+.

1. Copie `.env.example` para `.env`.
2. Gere hash da senha administrativa:
   `node -e "const b=require('bcryptjs'); console.log(b.hashSync('SENHA_FORTE',12))"`
3. Coloque em `ADMIN_PASSWORD_HASH`.
4. Gere `JWT_SECRET`:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
5. Execute `npm install` e `npm start`.
6. Abra o painel e cadastre os revendedores.

## Fluxo de créditos
1. Administrador cria revendedor e define saldo inicial, validade dos códigos e limite de dispositivos.
2. Administrador pode adicionar créditos depois.
3. Revendedor entra em `/revenda.html`.
4. Ao criar um código de cliente, o servidor consome 1 crédito em transação atômica.
5. Se não houver créditos, a emissão é recusada.
6. O saldo e o histórico ficam registrados no banco.

## Rotas principais
Admin:
- `POST /api/v1/admin/login`
- `GET /api/v1/admin/summary`
- `GET /api/v1/admin/resellers`
- `POST /api/v1/admin/resellers`
- `POST /api/v1/admin/resellers/:id/credits`
- `PATCH /api/v1/admin/resellers/:id`
- `GET /api/v1/admin/resellers/:id/credits`
- `GET /api/v1/admin/licenses`
- `PATCH /api/v1/admin/licenses/:id`
- `GET /api/v1/admin/audit`

Revendedor:
- `POST /api/v1/reseller/login`
- `GET /api/v1/reseller/me`
- `GET /api/v1/reseller/summary`
- `GET /api/v1/reseller/licenses`
- `POST /api/v1/reseller/licenses` (consome 1 crédito)

Aplicativo:
- `POST /api/v1/activate`
- `POST /api/v1/device/validate`

## Migração
O backend adiciona `reseller_id` na tabela de licenças existente, se ainda não existir. As novas tabelas de revendedores e extrato de créditos são criadas automaticamente. Faça backup do banco antes de atualizar uma instalação existente.

## Segurança e produção
Este pacote é um starter para desenvolvimento e requer revisão antes de uso comercial:
- Publicar apenas atrás de HTTPS.
- Trocar todas as senhas e segredos de exemplo.
- Configurar backups, monitoramento e política de privacidade.
- O token do app ainda precisa de ciclo completo de renovação/revogação e validação periódica no cliente.
- O painel web usa token em `sessionStorage`; considere cookies Secure/HttpOnly/SameSite e proteção CSRF para produção.
- Adicionar paginação e testes automatizados antes de escalar.
- O código de ativação é exibido apenas no momento da criação; o banco guarda somente hash do código.

## Conteúdo
NOVA PLAY é apenas um reprodutor/licenciador de aplicativo. Não fornece canais, filmes, séries, listas M3U ou credenciais de provedores.

## Extrato financeiro de créditos (0.8)
O painel administrativo agora oferece o botão **Extrato** em cada revendedor. A tela apresenta saldo atual, total recarregado, total consumido e até 250 movimentações, com data/hora, tipo, quantidade, saldo após a operação, descrição e responsável.

Endpoint administrativo: `GET /api/v1/admin/resellers/:id/credits` (requer token de administrador). O endpoint retorna `{ reseller, totals, entries }`. Recargas e consumo já são registrados na tabela `credit_ledger`; esta atualização passa a exibir esses registros no painel.

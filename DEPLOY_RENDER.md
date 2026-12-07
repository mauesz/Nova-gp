# Publicar o painel NOVA PLAY na Render

Este pacote contém o backend/painel NOVA PLAY 0.8 preparado para implantação via Render Blueprint.

## O que será criado

- Serviço web Docker chamado `nova-play-painel`.
- URL pública `https://...onrender.com` após o primeiro deploy.
- Verificação de saúde em `/api/v1/health`.
- SQLite em `/var/data/nova-play.sqlite`, dentro de disco persistente.
- Usuário administrador `admin` (pode ser alterado no `render.yaml`).
- `JWT_SECRET` gerado pela Render.
- `ADMIN_PASSWORD_HASH` solicitado durante a criação, sem senha em texto no repositório.

**Importante sobre custos:** o disco persistente da Render exige um serviço web pago. O Blueprint usa o plano `starter` para permitir o disco. Confira o preço atual e confirme o custo na sua conta antes de concluir a criação. O disco mantém o SQLite entre reinicializações e deploys. Com SQLite e disco anexado, mantenha uma única instância; não habilite escalonamento horizontal.

## Passos de publicação

1. Crie um repositório privado no GitHub, por exemplo `nova-play-painel`.
2. Envie para a raiz do repositório todos os arquivos deste pacote, incluindo `render.yaml` e `Dockerfile`. Não envie um arquivo `.env` real.
3. Entre na Render e escolha **New + → Blueprint**.
4. Conecte o GitHub, selecione o repositório e confirme o Blueprint.
5. A Render solicitará `ADMIN_PASSWORD_HASH`. Gere o hash localmente, sem compartilhar sua senha comigo:

   ```bash
   npm install
   node -e "const b=require('bcryptjs'); process.stdout.write(b.hashSync(process.env.NOVA_ADMIN_PASSWORD,12)+'\\n')"
   ```

   Defina temporariamente `NOVA_ADMIN_PASSWORD` no terminal com a sua senha forte antes de executar o comando. Cole somente o hash no campo `ADMIN_PASSWORD_HASH` da Render. Não coloque a senha em arquivos do repositório.

6. Confirme o plano e o disco persistente no resumo de custos e conclua a implantação.
7. Quando o serviço estiver `Live`, abra `https://SEU-SERVICO.onrender.com/` para o painel administrativo e `https://SEU-SERVICO.onrender.com/revenda.html` para o portal de revendedores.
8. Teste `https://SEU-SERVICO.onrender.com/api/v1/health`; deve retornar `status: ok`.

## Segurança antes de usar com clientes

- Mantenha o repositório privado.
- Use uma senha administrativa exclusiva e forte.
- Não compartilhe `JWT_SECRET`, hash, senhas nem tokens.
- Configure backup regular do SQLite e teste restauração.
- O backend atual é uma base inicial: revise autenticação, política de privacidade, logs, recuperação de acesso e testes antes de uso comercial.
- Não habilite múltiplas instâncias com o SQLite local.

## Integração com o aplicativo

Depois que a URL pública estiver ativa, o aplicativo Android precisará apontar para o endereço HTTPS do serviço. O deploy do painel, sozinho, não altera automaticamente o endereço de API gravado no APK. Faça essa configuração no projeto Android e gere/teste uma nova versão antes de distribuir.

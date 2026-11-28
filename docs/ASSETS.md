# Assets públicos e privados

## Público

Somente estes diretórios de imagem são públicos:

- `images/logos`
- `images/pagescovers`
- `images/pageslogos`
- `images/institute_covers`
- `images/card-assets`
- `tenant-assets` (logos de branding versionados)

## Privado por escola

`/images`, `/assets` e `/videos` exigem sessão e passam por
`middleware/AuthorizeLegacyAsset.js`. O middleware confirma na BD que o
caminho pertence a um registo da escola da sessão.

Mapeamentos iniciais:

- alunos: `eduall_students.ed_student_picture`;
- funcionários: `eduall_employees.ed_employee_picture`;
- encarregados: `eduall_parents.ed_parent_picture`;
- produtos, veículos, motoristas e livros: respetivas tabelas e colunas de
  imagem;
- utilizadores: `eduall_user_accounts.ed_user_account_picture`, com validação
  de membership;
- documentos e vídeos legados: `eduall_files`.

Para tokens de portal, imagens de aluno/funcionário exigem uma relação de
propriedade; para admin, basta pertencer à escola. Caminhos desconhecidos,
ambíguos ou sem registo devolvem 404.

## Migração

O comando:

```bash
TENANT_ENV_FILE=.env.test npm run assets:audit
```

faz dry-run e escreve `docs/legacy-assets-audit.json`.

Para aplicar numa BD local confirmada:

```bash
ALLOW_ASSET_MIGRATE=eduall_dev TENANT_ENV_FILE=.env.test npm run assets:audit -- --apply
```

O script copia, não apaga. Só copia ficheiros associados de forma inequívoca a
uma escola. Ficheiros ambíguos ou sem metadados ficam no relatório e não são
migrados.

## Situação local

Dry-run executado em `127.0.0.1/eduall_dev`:

- 47 públicos;
- 835 sem atribuição segura;
- 10 em diretórios ainda não classificados.

Os não atribuídos continuam privados e inacessíveis sem um registo de escola
válido; não são servidos apenas por se conhecer o caminho.

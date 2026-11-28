# Lacunas do schema de desenvolvimento

- Foram geradas 227 tabelas a partir de `Controllers/schema.json`.
- O ficheiro não contém definições completas de índices, unique keys, foreign keys, triggers ou views.
- Os defaults foram inferidos conservadoramente; defaults textuais não suportados foram omitidos.
- As migrations 028–052 devem ser aplicadas depois e continuam a ser a fonte para as estruturas recentes.
- A versão exata do MariaDB/MySQL de produção não pôde ser confirmada porque o host configurado está inacessível.

# Colab
Mensageiro privado, grupos e comunidades. Node.js, Neon Postgres e Neon Auth.
```
npm ci
npm run build
npm start
```
Variáveis no servidor: DATABASE_URL, NEON_AUTH_BASE_URL, NEON_AUTH_JWKS_URL. O domínio da aplicação deve ser confiável no Neon Auth. Google compartilhado apenas para testes; em produção configure credenciais OAuth próprias.

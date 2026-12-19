const porDefecto = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  OPENAI_API_KEY: 'sk-prueba',
  MYSQL_PASSWORD: 'prueba',
  API_KEY: 'clave-de-prueba-1234567890',
  META_VERIFY_TOKEN: 'token-verificacion',
  META_APP_SECRET: 'secreto-app',
  META_PAGE_ACCESS_TOKEN: 'token-pagina',
};
for (const [clave, valor] of Object.entries(porDefecto)) process.env[clave] ??= valor;

process.env.REDIS_URL ??= '';

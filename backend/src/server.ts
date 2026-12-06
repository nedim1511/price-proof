import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = createApp({ config });

app.listen(config.port, config.host, () => {
  console.log(
    `[priceproofs-backend] listening on http://${config.host}:${config.port} (trustProxy=${String(config.trustProxy)}, CORS origins: ${config.frontendOrigins.join(', ')})`
  );
});

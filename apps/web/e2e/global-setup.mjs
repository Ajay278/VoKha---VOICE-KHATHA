import { createServer } from 'vite';
import { resolve } from 'node:path';

export default async function globalSetup() {
  const root = resolve(process.cwd(), 'apps/web');
  const server = await createServer({
    root,
    configFile: resolve(root, 'vite.config.ts'),
    server: { host: '127.0.0.1', port: 4173, strictPort: true },
  });

  await server.listen();
  server.printUrls();
  return async () => {
    await server.close();
  };
}

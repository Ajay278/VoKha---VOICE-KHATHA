import app from '../apps/api/src/vercel.js';

type ApiRequest = Parameters<typeof app>[0];
type ApiResponse = Parameters<typeof app>[1];

export function serveVercelPath(path: string) {
  return (request: ApiRequest, response: ApiResponse) => {
    // Vercel invokes each file at a different function path. Give the shared
    // Express router its canonical API path so its existing routes stay intact.
    request.url = path;
    app(request, response);
  };
}

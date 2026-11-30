type InstagramRequest = {
  method: string;
  url: string;
  headers: { cookie: string };
};

type InstagramResponse = {
  setHeader(name: string, value: string): InstagramResponse;
  status(code: number): InstagramResponse;
  send(value: string): InstagramResponse;
  end(): InstagramResponse;
  redirect(status: number, destination: string): InstagramResponse;
};

type InstagramHandler = (
  request: InstagramRequest,
  response: InstagramResponse,
) => Promise<unknown>;

export function createInstagramHandler(
  env?: Record<string, string | undefined>,
  request?: typeof fetch,
): InstagramHandler;

declare const handler: InstagramHandler;
export default handler;

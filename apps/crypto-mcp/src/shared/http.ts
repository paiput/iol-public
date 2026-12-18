export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export async function request(url: string, options: RequestInit = {}) {
  const timeout = AbortSignal.timeout(8_000);
  const response = await fetch(url, {
    ...options,
    redirect: "error",
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  });
  if (!response.ok) {
    throw new ProviderError(
      `El proveedor respondió con un error HTTP ${response.status}.`,
      response.status,
    );
  }
  return response;
}

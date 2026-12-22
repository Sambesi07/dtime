export function serve(
  port?: number,
  prefix?: string,
  patch?: (name: string, body: Buffer) => Buffer,
): Promise<{ port: number; url: string; stop: () => Promise<void> }>;

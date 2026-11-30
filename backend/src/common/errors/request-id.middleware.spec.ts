import { describe, expect, it, vi } from 'vitest';
import { requestIdMiddleware, type RequestWithId } from './request-id.middleware.js';

function run(header?: string) {
  const req = {
    headers: header === undefined ? {} : { 'x-request-id': header },
  } as unknown as RequestWithId;
  const res = { setHeader: vi.fn() };
  const next = vi.fn();

  requestIdMiddleware(req, res as never, next);

  return { req, res, next };
}

describe('requestIdMiddleware (F4)', () => {
  it('conserva un X-Request-Id valido del cliente', () => {
    const { req, res, next } = run('gateway-abc-123');

    expect(req.requestId).toBe('gateway-abc-123');
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', 'gateway-abc-123');
    expect(next).toHaveBeenCalled();
  });

  it('genera uno nuevo si falta o no es valido', () => {
    const missing = run();
    expect(missing.req.requestId).toMatch(/^[0-9a-f-]{36}$/);

    const invalid = run('x');
    expect(invalid.req.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(invalid.res.setHeader).toHaveBeenCalledWith(
      'X-Request-Id',
      invalid.req.requestId,
    );
  });
});

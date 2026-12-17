import {
  createAppQueryClient,
  QUERY_GC_TIME,
  QUERY_RETRY,
  QUERY_STALE_TIME,
  shouldRetryQuery,
} from './client';
import { isPermissionError } from './errors';

describe('isPermissionError', () => {
  it('detects 403 codes and Appwrite permission messages', () => {
    expect(isPermissionError({ code: 403 })).toBe(true);
    expect(isPermissionError({ message: 'Permission denied' })).toBe(true);
    expect(isPermissionError({ message: 'User is not authorized' })).toBe(true);
    expect(isPermissionError({ code: 500, message: 'Server error' })).toBe(false);
    expect(isPermissionError(null)).toBe(false);
  });
});

describe('shouldRetryQuery', () => {
  it('retries transient failures up to QUERY_RETRY times', () => {
    expect(QUERY_RETRY).toBe(2);
    expect(shouldRetryQuery(0, new Error('offline'))).toBe(true);
    expect(shouldRetryQuery(1, new Error('offline'))).toBe(true);
    expect(shouldRetryQuery(2, new Error('offline'))).toBe(false);
  });

  it('does not retry permission or permanent client errors', () => {
    expect(shouldRetryQuery(0, { code: 403 })).toBe(false);
    expect(
      shouldRetryQuery(0, { message: 'permission denied for document' })
    ).toBe(false);
    expect(shouldRetryQuery(0, { code: 400, message: 'Bad request' })).toBe(
      false
    );
    expect(shouldRetryQuery(0, { code: 401, message: 'Unauthorized' })).toBe(
      false
    );
    expect(shouldRetryQuery(0, { code: 404, message: 'Not found' })).toBe(false);
  });
});

describe('createAppQueryClient', () => {
  it('uses read-budget-friendly defaults', () => {
    const client = createAppQueryClient();
    const queries = client.getDefaultOptions().queries;

    expect(queries.staleTime).toBe(QUERY_STALE_TIME);
    expect(queries.staleTime).toBeGreaterThanOrEqual(60 * 1000);
    expect(queries.staleTime).toBeLessThanOrEqual(5 * 60 * 1000);
    expect(queries.gcTime).toBe(QUERY_GC_TIME);
    expect(queries.gcTime).toBe(24 * 60 * 60 * 1000);
    expect(queries.retry).toBe(shouldRetryQuery);
    expect(queries.refetchOnWindowFocus).toBe(false);
    expect(queries.refetchOnReconnect).toBe(true);
    expect(client.getDefaultOptions().mutations.retry).toBe(false);
  });

  it('allows per-client overrides such as disabling retries in tests', () => {
    const client = createAppQueryClient({
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: 1 },
    });
    const defaults = client.getDefaultOptions();

    expect(defaults.queries.retry).toBe(false);
    expect(defaults.queries.staleTime).toBe(0);
    expect(defaults.queries.refetchOnWindowFocus).toBe(false);
    expect(defaults.mutations.retry).toBe(1);
  });

  it('creates independent query caches per client', () => {
    const first = createAppQueryClient();
    const second = createAppQueryClient();

    first.setQueryData(['tasks', 'user-1', 'visible'], [{ $id: 't1' }]);

    expect(first.getQueryData(['tasks', 'user-1', 'visible'])).toHaveLength(1);
    expect(second.getQueryData(['tasks', 'user-1', 'visible'])).toBeUndefined();
  });
});

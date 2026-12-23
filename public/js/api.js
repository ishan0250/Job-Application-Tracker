import { getState } from './state.js';

const API_BASE = '/api';
let onUnauthorized = null;
let loggingOut = false;

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

async function request(method, path, { body, skipAuthHandler = false } = {}) {
  const { token } = getState();
  const headers = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error('Could not connect to server. Check your internet and try again.');
  }

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const err = new Error(data?.message || `Something went wrong (${res.status})`);
    err.status = res.status;

    if (res.status === 401 && !skipAuthHandler && onUnauthorized && !loggingOut) {
      loggingOut = true;
      onUnauthorized(err.message);
      setTimeout(() => { loggingOut = false; }, 500);
    }

    throw err;
  }

  return data;
}

export const api = {
  get: (path, opts) => request('GET', path, opts),
  post: (path, body, opts) => request('POST', path, { ...opts, body }),
  put: (path, body, opts) => request('PUT', path, { ...opts, body }),
  patch: (path, body, opts) => request('PATCH', path, { ...opts, body }),
  delete: (path, opts) => request('DELETE', path, opts)
};
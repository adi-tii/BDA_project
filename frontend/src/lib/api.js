const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request(path, options = {}) {
  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: { Accept: 'application/json', ...(options.headers || {}) },
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new ApiError(`Cannot reach the backend at ${API_BASE}. Start FastAPI and check frontend/.env.`, 0)
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = typeof body.detail === 'string' ? body.detail : `Request failed (${response.status})`
    throw new ApiError(detail, response.status)
  }
  return body
}

const withSearch = (path, top, search) =>
  `${path}?top=${top}${search ? `&search=${encodeURIComponent(search)}` : ''}`

export const api = {
  health: (signal) => request('/api/health', { signal }),
  summary: (signal) => request('/api/summary', { signal }),
  productsRevenue: (top = 10, search = '', signal) => request(withSearch('/api/products/revenue', top, search), { signal }),
  productsQuantity: (top = 10, search = '', signal) => request(withSearch('/api/products/quantity', top, search), { signal }),
  countries: (top = 50, signal) => request(`/api/countries?top=${top}`, { signal }),
  monthly: (signal) => request('/api/monthly', { signal }),
  graphs: (signal) => request('/api/graphs', { signal }),
  dataQuality: (signal) => request('/api/data-quality', { signal }),
  pipelineStatus: (signal) => request('/api/pipeline/status', { signal }),
  runPipeline: (mode) => request(`/api/pipeline/run?mode=${encodeURIComponent(mode)}`, { method: 'POST' }),
  graphUrl: (url) => `${API_BASE}${url}`,
}

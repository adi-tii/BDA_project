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

let activeDataset = null
/** The dataset every result request is scoped to (set by DatasetProvider). null = server default. */
export const setActiveDataset = (id) => { activeDataset = id || null }
const scoped = (path) => (activeDataset ? `${path}${path.includes('?') ? '&' : '?'}dataset=${encodeURIComponent(activeDataset)}` : path)

const withSearch = (path, top, search) =>
  `${path}?top=${top}${search ? `&search=${encodeURIComponent(search)}` : ''}`

export const api = {
  health: (signal) => request(scoped('/api/health'), { signal }),
  summary: (signal) => request(scoped('/api/summary'), { signal }),
  productsRevenue: (top = 10, search = '', signal) => request(scoped(withSearch('/api/products/revenue', top, search)), { signal }),
  productsQuantity: (top = 10, search = '', signal) => request(scoped(withSearch('/api/products/quantity', top, search)), { signal }),
  countries: (top = 50, signal) => request(scoped(`/api/countries?top=${top}`), { signal }),
  monthly: (signal) => request(scoped('/api/monthly'), { signal }),
  graphs: (signal) => request(scoped('/api/graphs'), { signal }),
  dataQuality: (signal) => request(scoped('/api/data-quality'), { signal }),
  pipelineStatus: (signal) => request(scoped('/api/pipeline/status'), { signal }),
  datasets: (signal) => request('/api/datasets', { signal }),
  runPipeline: (mode, dataset) => request(`/api/pipeline/run?mode=${encodeURIComponent(mode)}${dataset ? `&dataset=${encodeURIComponent(dataset)}` : ''}`, { method: 'POST' }),
  graphUrl: (url) => `${API_BASE}${url}`,
}

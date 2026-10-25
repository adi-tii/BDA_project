import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, setActiveDataset } from '@/lib/api'

const STORAGE_KEY = 'retailiq-dataset'
const readSelected = () => { try { return sessionStorage.getItem(STORAGE_KEY) } catch { return null } }
const writeSelected = (id) => { try { sessionStorage.setItem(STORAGE_KEY, id) } catch { /* ignore */ } }

const DatasetContext = createContext({
  id: null, ready: true, info: null, datasets: [], setId: () => {}, partialMonths: {},
  isSynthetic: false, trendReliable: true,
})

/**
 * Knows which dataset (real vs synthetic benchmark) every page is showing. The backend decides what
 * exists and what is trustworthy (GET /api/datasets); the UI only reflects it, so no page hardcodes
 * facts about the data.
 */
export function DatasetProvider({ children }) {
  const list = useQuery({ queryKey: ['datasets'], queryFn: ({ signal }) => api.datasets(signal), staleTime: 15_000, refetchInterval: 30_000 })
  const [selected, setSelected] = useState(readSelected)

  const datasets = list.data?.datasets ?? []
  const available = datasets.map((d) => d.id)
  const id = selected && available.includes(selected) ? selected : list.data?.default ?? null
  setActiveDataset(id) // before children render, so every request in this render pass is scoped

  const setId = useCallback((next) => { writeSelected(next); setSelected(next) }, [])
  const info = datasets.find((d) => d.id === id) ?? null
  const partialMonths = useMemo(
    () => Object.fromEntries((info?.partial_months ?? []).map((m) => [m, 'Partial month'])),
    [info],
  )
  const value = useMemo(() => ({
    id, setId, info, datasets, partialMonths,
    ready: !list.isPending, // an older backend without /api/datasets errors out; pages then use its default
    isSynthetic: Boolean(info?.is_synthetic),
    trendReliable: info ? info.trend_reliable !== false : true,
  }), [id, setId, info, datasets, partialMonths, list.isPending])

  return <DatasetContext.Provider value={value}>{children}</DatasetContext.Provider>
}

export const useDataset = () => useContext(DatasetContext)

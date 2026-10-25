import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useDataset } from '@/lib/dataset'

const RESULT_STALE = 60_000

export const useHealth = () => {
  const { id, ready } = useDataset()
  return useQuery({ queryKey: ['health', id], queryFn: ({ signal }) => api.health(signal), refetchInterval: 20_000, staleTime: 10_000, enabled: ready })
}

export const useSummary = () => {
  const { id, ready } = useDataset()
  return useQuery({ queryKey: ['summary', id], queryFn: ({ signal }) => api.summary(signal), staleTime: RESULT_STALE, enabled: ready })
}

export const useMonthly = () => {
  const { id, ready } = useDataset()
  return useQuery({ queryKey: ['monthly', id], queryFn: ({ signal }) => api.monthly(signal), staleTime: RESULT_STALE, enabled: ready })
}

/** All countries (the dataset has 37), so every view can slice client-side. */
export const useCountries = () => {
  const { id, ready } = useDataset()
  return useQuery({ queryKey: ['countries', id], queryFn: ({ signal }) => api.countries(500, signal), staleTime: RESULT_STALE, enabled: ready })
}

export const useGraphs = () => {
  const { id, ready } = useDataset()
  return useQuery({ queryKey: ['graphs', id], queryFn: ({ signal }) => api.graphs(signal), staleTime: RESULT_STALE, enabled: ready })
}

/** 404 means the running backend predates GET /api/data-quality, so do not retry it. */
export const useDataQuality = () => {
  const { id, ready } = useDataset()
  return useQuery({
    queryKey: ['data-quality', id],
    queryFn: ({ signal }) => api.dataQuality(signal),
    staleTime: RESULT_STALE,
    enabled: ready,
    retry: (count, error) => error?.status !== 404 && count < 1,
  })
}

export const usePipelineStatus = () => {
  const { id, ready } = useDataset()
  return useQuery({
    queryKey: ['pipeline-status', id],
    queryFn: ({ signal }) => api.pipelineStatus(signal),
    enabled: ready,
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 2500 : false),
  })
}

export const useProductsRevenue = (enabled = true) => {
  const { id, ready } = useDataset()
  return useQuery({ queryKey: ['products', 'revenue', id], queryFn: ({ signal }) => api.productsRevenue(5000, '', signal), staleTime: 5 * 60_000, enabled: enabled && ready })
}

export const useProductsQuantity = (enabled = true) => {
  const { id, ready } = useDataset()
  return useQuery({ queryKey: ['products', 'quantity', id], queryFn: ({ signal }) => api.productsQuantity(5000, '', signal), staleTime: 5 * 60_000, enabled: enabled && ready })
}

/**
 * Revenue and quantity results joined on the product key, so every product row carries
 * both metrics and its real (global) rank. Loading everything once makes search instant.
 */
export function joinProducts(revenueRows = [], quantityRows = []) {
  const byKey = new Map()
  for (const r of revenueRows) {
    byKey.set(r.product_raw, {
      product_raw: r.product_raw, product: r.product, stock_code: r.stock_code,
      revenue: r.revenue, revenue_share: r.share_pct, revenue_rank: r.rank,
      units_sold: null, units_share: null, units_rank: null,
    })
  }
  for (const q of quantityRows) {
    const row = byKey.get(q.product_raw) || {
      product_raw: q.product_raw, product: q.product, stock_code: q.stock_code,
      revenue: null, revenue_share: null, revenue_rank: null,
    }
    row.units_sold = q.units_sold
    row.units_share = q.share_pct
    row.units_rank = q.rank
    byKey.set(q.product_raw, row)
  }
  return [...byKey.values()].map((p) => ({
    ...p,
    unit_price: p.revenue != null && p.units_sold > 0 ? p.revenue / p.units_sold : null,
  }))
}

export function useProducts() {
  const rev = useProductsRevenue()
  const qty = useProductsQuantity()
  const data = useMemo(
    () => (rev.data && qty.data ? joinProducts(rev.data, qty.data) : undefined),
    [rev.data, qty.data],
  )
  return {
    data,
    isLoading: rev.isLoading || qty.isLoading,
    error: rev.error || qty.error,
    refetch: () => { rev.refetch(); qty.refetch() },
  }
}

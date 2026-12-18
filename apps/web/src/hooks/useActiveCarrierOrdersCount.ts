import { useQuery } from '@tanstack/react-query';
import type { CarrierOrder } from '@ornate/types';
import api from '../api/client';
import { useAuthStore } from '../store/auth.store';

const EXCLUDED_CARRIER_COUNT_STATUSES = new Set([
  'payment_pending',
  'delivered',
  'cancelled',
  'failed',
]);

/**
 * Counts ongoing (confirmed/paid) E-Shopy Carrier shipments for the signed-in customer.
 * Always stores the raw CarrierOrder[] array under ['my-carrier-orders'] so CarrierPage
 * and StorefrontLayout safely share the same React Query cache entry.
 */
export function useActiveCarrierOrdersCount(): number {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const { data: activeCount = 0 } = useQuery<CarrierOrder[], Error, number>({
    queryKey: ['my-carrier-orders'],
    queryFn: async () => {
      const { data } = await api.get('/carrier/orders');
      return Array.isArray(data?.data?.items) ? (data.data.items as CarrierOrder[]) : [];
    },
    select: (items) => {
      if (!Array.isArray(items)) return 0;
      return items.filter(
        (item) => item && !EXCLUDED_CARRIER_COUNT_STATUSES.has(item.status),
      ).length;
    },
    enabled: isAuthenticated,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  return typeof activeCount === 'number' ? activeCount : 0;
}

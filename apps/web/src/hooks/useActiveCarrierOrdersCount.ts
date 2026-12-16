import { useQuery } from '@tanstack/react-query';
import type { CarrierOrder } from '@ornate/types';
import api from '../api/client';
import { useAuthStore } from '../store/auth.store';

const TERMINAL_CARRIER_STATUSES = new Set(['delivered', 'cancelled', 'failed']);

/**
 * Counts ongoing E-Shopy Carrier shipments for the signed-in customer.
 */
export function useActiveCarrierOrdersCount(): number {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const { data: activeCount = 0 } = useQuery<number>({
    queryKey: ['my-carrier-orders'],
    queryFn: async () => {
      const { data } = await api.get('/carrier/orders');
      const items: CarrierOrder[] = data.data?.items || [];
      return items.filter((item) => !TERMINAL_CARRIER_STATUSES.has(item.status)).length;
    },
    select: (res: unknown) => {
      // Handle shared cache populated by CarrierPage (CarrierOrder[]) or numeric selector
      if (typeof res === 'number') return res;
      if (Array.isArray(res)) {
        return (res as CarrierOrder[]).filter(
          (item) => !TERMINAL_CARRIER_STATUSES.has(item.status),
        ).length;
      }
      return 0;
    },
    enabled: isAuthenticated,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  return activeCount;
}

import { useCallback } from 'react';
import { useTenant } from '@/components/tenant/TenantContext';
import { outletLabel, useOutlets } from '@/lib/outlets';
import { useAppText } from '@/lib/appText';

// Which of the seller's shops a selling chat is about, for an owner whose one Chat has several
// (20 Dec 2026): outlets share the shop's name, so the outlet's own name tells them apart.
// - outletOf(chat): the outlet's name, where the business has more than one outlet; else ''.
// - shopOf(chat): that, or the name of another shop of theirs than the one they're in; else ''.
export function useChatShop() {
  const { t } = useAppText();
  const { tenant, tenantId, isOwner } = useTenant() || {};
  // The same read as the shop card's (OutletSwitch), so it's usually there already.
  const { data: info } = useOutlets(tenantId, !!isOwner && !!tenant && tenant.seller_type !== 'individual');
  const outletOf = useCallback((chat) => {
    const outlets = info?.outlets || [];
    const outlet = outlets.length > 1 ? outlets.find((o) => o.id === chat?.tenant_id) : null;
    return outlet ? outletLabel(outlet, t) : '';
  }, [info, t]);
  const shopOf = useCallback((chat) => {
    if (!chat || chat.box === 'buying') return '';
    return outletOf(chat) || (isOwner && tenantId && chat.tenant_id && chat.tenant_id !== tenantId ? chat.shop_name || '' : '');
  }, [outletOf, isOwner, tenantId]);
  return { outletOf, shopOf };
}

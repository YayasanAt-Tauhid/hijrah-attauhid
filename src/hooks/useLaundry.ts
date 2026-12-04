import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface LaundryPrice {
  category: string;
  label: string;
  price_per_unit: number;
  unit_name: string;
  is_active: boolean;
  sort_order: number;
}

export function useLaundryPrices() {
  return useQuery({
    queryKey: ["laundry_prices"],
    queryFn: async (): Promise<LaundryPrice[]> => {
      const { data, error } = await supabase.from("laundry_prices").select("*").order("sort_order");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useLaundrySettings() {
  return useQuery({
    queryKey: ["laundry_settings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("laundry_settings").select("*").eq("id", 1).single();
      if (error) throw error;
      return data;
    },
  });
}

export function useLaundryPartners() {
  return useQuery({
    queryKey: ["laundry_partners"],
    queryFn: async () => {
      const { data, error } = await supabase.from("laundry_partners").select("*").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function categoryLabel(prices: LaundryPrice[] | undefined, category: string): string {
  return prices?.find((p) => p.category === category)?.label ?? category;
}

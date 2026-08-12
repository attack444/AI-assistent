import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

export type Brand = "neobrain" | "5mb2";

const STORAGE_KEY = "neobrain-ui-brand";

type BrandContextValue = {
  brand: Brand;
  setBrand: (brand: Brand) => void;
};

const BrandContext = createContext<BrandContextValue | null>(null);

/**
 * Управляет атрибутом `data-brand` на <html>, который переключает акцентный
 * цвет: фиолетовый/неоново-синий для Neobrain, игровой драйвовый (оранжевый)
 * для 5mb2.ru. Один и тот же набор компонентов используется на обоих сайтах.
 */
export function BrandProvider({
  defaultBrand = "neobrain",
  children,
}: {
  defaultBrand?: Brand;
  children: ReactNode;
}) {
  const [brand, setBrandState] = useState<Brand>(() => {
    if (typeof window === "undefined") return defaultBrand;
    return (window.localStorage.getItem(STORAGE_KEY) as Brand | null) ?? defaultBrand;
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-brand", brand);
    window.localStorage.setItem(STORAGE_KEY, brand);
  }, [brand]);

  const value = useMemo(
    () => ({ brand, setBrand: setBrandState }),
    [brand],
  );

  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export function useBrand() {
  const ctx = useContext(BrandContext);
  if (!ctx) throw new Error("useBrand must be used within a BrandProvider");
  return ctx;
}
